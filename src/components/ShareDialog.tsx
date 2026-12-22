import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Cloud, ShareStatus } from '../lib/cloud';
import { sealShare, shareable, shareUrl } from '../lib/share';
import type { Entry, ShareRef } from '../lib/types';
import { useToast } from './Toast';

const HOURS: Record<string, number> = { '1 hour': 1, '1 day': 24, '7 days': 168, '30 days': 720 };

interface Props {
  cloud: Cloud;
  entry: Entry;
  onShares: (shares: ShareRef[]) => void;
  onClose: () => void;
}

/** Make a link that opens an encrypted copy of one item, for people without OneVault. */
export function ShareDialog({ cloud, entry, onShares, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const toast = useToast();
  const fields = shareable(entry);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [withNotes, setWithNotes] = useState(entry.type === 'note');
  const [life, setLife] = useState('1 day');
  const [views, setViews] = useState('1');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [active, setActive] = useState<ShareStatus[]>([]);
  const refs = entry.shares ?? [];
  const known = refs.map((r) => r.id).join();

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    let current = true;
    if (known) cloud.listShares(known.split(',')).then((s) => current && setActive(s), (e: Error) => current && setError(e.message));
    return () => { current = false; };
  }, [cloud, known]);

  const chosen = fields.filter((_, i) => !skip.has(i));
  const nothing = !chosen.length && !(withNotes && entry.notes);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const rich = entry.type === 'note' && entry.rich;
      const sealed = await sealShare({ title: entry.title, fields: chosen, notes: withNotes ? entry.notes : '', rich }, password);
      await cloud.addShare(sealed.link.id, sealed.payload, views === 'any' ? null : Number(views), new Date(Date.now() + HOURS[life] * 3_600_000));
      // Forget links that can no longer exist.
      onShares([...refs.filter((r) => r.createdAt > Date.now() - 31 * 86_400_000), { id: sealed.link.id, createdAt: Date.now() }]);
      setLink(shareUrl(location.origin, sealed.link));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the link.');
    } finally {
      setBusy(false);
    }
  };
  const copy = () => navigator.clipboard.writeText(link).then(() => toast.show('Link copied'), () => toast.show('Clipboard access was blocked'));
  const stop = async (id: string) => {
    try {
      await cloud.removeShares([id]);
      setActive(active.filter((a) => a.id !== id));
      onShares(refs.filter((r) => r.id !== id));
      setLink('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stop sharing.');
    }
  };

  return (
    <dialog ref={dialog} className="sheet" onClose={onClose} aria-label="Share">
      <header className="kv__row">
        <h2 className="kv__value">Share “{entry.title}”</h2>
        <button type="button" className="btn" onClick={() => dialog.current?.close()}>Close</button>
      </header>
      {link ? (
        <div className="stack">
          <p>Anyone with this link can open the copy{password && ' if they also know the password'}. It is shown only once.</p>
          <output className="account-chip mono small" aria-label="Share link">{link}</output>
          {password && <p className="notice">Send the password another way, for example in a call.</p>}
          <div className="row-inline">
            <button type="button" className="btn btn--primary" onClick={copy}>Copy link</button>
            {'share' in navigator && <button type="button" className="btn" onClick={() => navigator.share({ url: link }).catch(() => {})}>Send…</button>}
          </div>
        </div>
      ) : (
        <form className="stack" onSubmit={create}>
          <p className="small muted">The link opens a copy that is encrypted on this device. Later changes are not shared. Photos, files and two-factor keys are never included.</p>
          <div className="stack stack--tight">
            {fields.map((f, i) => (
              <label key={i} className="check">
                <input type="checkbox" checked={!skip.has(i)} onChange={() => setSkip((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; })} /> {f.label}
              </label>
            ))}
            {entry.notes && <label className="check"><input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} /> {entry.type === 'note' ? 'Note text' : 'Notes'}</label>}
          </div>
          <div className="row">
            <label className="field"><span>Link works for</span>
              <select value={life} onChange={(e) => setLife(e.target.value)}>{Object.keys(HOURS).map((h) => <option key={h}>{h}</option>)}</select>
            </label>
            <label className="field"><span>Can be opened</span>
              <select value={views} onChange={(e) => setViews(e.target.value)}>
                <option value="1">Once</option><option value="5">5 times</option><option value="any">Any number of times</option>
              </select>
            </label>
          </div>
          <label className="field"><span>Password (optional)</span><input value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></label>
          <button className="btn btn--primary" disabled={busy || nothing}>{busy ? 'Encrypting…' : 'Create link'}</button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {active.length > 0 && (
        <section className="stack stack--tight">
          <h3>Active links</h3>
          {active.map((a) => (
            <div key={a.id} className="kv__row">
              <span className="kv__value small">
                Until {new Date(a.expires_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · opened {a.views}{a.max_views ? ` of ${a.max_views}` : ''} times
              </span>
              <button type="button" className="btn btn--ghost danger" onClick={() => stop(a.id)}>Stop sharing</button>
            </div>
          ))}
        </section>
      )}
    </dialog>
  );
}
