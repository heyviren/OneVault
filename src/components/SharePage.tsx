import { useState, type FormEvent } from 'react';
import { openShare } from '../lib/cloud';
import type { EncryptedPayload } from '../lib/crypto';
import { openSealedShare, type SharedItem, type ShareLink } from '../lib/share';
import { Field } from './Field';
import { Logo } from './Icons';
import { NoteBody } from './NoteBody';
import { RichNote } from './RichNote';
import { ToastProvider } from './Toast';

/** What someone sees when they open a share link. It waits for a tap, so link previews do not use up a view. */
export function SharePage({ link }: { link: ShareLink }) {
  const [payload, setPayload] = useState<EncryptedPayload | null>(null);
  const [item, setItem] = useState<SharedItem | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const open = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // Fetched once: trying another password does not count as another view.
      const sealed = payload ?? (await openShare(link.id));
      if (!sealed) return setError('This link has expired, was already used, or was stopped by the person who sent it.');
      setPayload(sealed);
      const opened = await openSealedShare(link, sealed, password).catch(() => null);
      if (!opened) return setError(link.needsPassword ? 'That password is not right. Try again without closing this page.' : 'This link is incomplete. Ask for it again.');
      setItem(opened);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the link.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ToastProvider>
      <main className="auth share">
        <div className="auth__card">
          <div className="auth__brand"><Logo width={28} height={28} /> OneVault</div>
          {item ? (
            <>
              <h2>{item.title}</h2>
              <div>{item.fields.map((f, i) => <Field key={i} label={f.label} value={f.value} secret={f.secret} clipboardClearSeconds={30} />)}</div>
              {item.notes && (item.rich ? <RichNote notes={item.notes} /> : <NoteBody notes={item.notes} />)}
              <p className="notice">Save what you need now. This link may not open again.</p>
            </>
          ) : (
            <form className="stack" onSubmit={open}>
              <h2>Someone shared something with you</h2>
              <p className="muted">It is encrypted, and may open only once.</p>
              {link.needsPassword && <label className="field"><span>Password from the sender</span><input value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required autoFocus /></label>}
              <button className="btn btn--primary btn--block" disabled={busy}>{busy ? 'Opening…' : 'Show it'}</button>
            </form>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </main>
    </ToastProvider>
  );
}
