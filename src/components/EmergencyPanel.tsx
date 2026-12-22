import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Cloud, EmergencyContact } from '../lib/cloud';
import { emergencyUrl, hashToken, newEmergencyKey, opensAt, wrapVaultKey } from '../lib/emergency';
import type { EmergencyKey } from '../lib/types';
import type { Session } from '../lib/vault';
import { useToast } from './Toast';

const day = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props {
  cloud: Cloud;
  session: Session;
  keys: EmergencyKey[];
  verify: (password: string) => Promise<unknown>;
  onKeys: (keys: EmergencyKey[]) => void;
}

/** Choose people who can read the vault if something happens to the user. */
export function EmergencyPanel({ cloud, session, keys, verify, onKeys }: Props) {
  const toast = useToast();
  const [contacts, setContacts] = useState<EmergencyContact[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [wait, setWait] = useState(7);
  const [password, setPassword] = useState('');
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [removing, setRemoving] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => cloud.listEmergencyContacts().then(setContacts, (e: Error) => setError(e.message)), [cloud]);
  useEffect(() => { load(); }, [load]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const add = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await verify(password);
      const contact = newEmergencyKey();
      const wrapped = await wrapVaultKey(contact, password, session.kdf);
      await cloud.addEmergencyContact({ id: contact.id, name: name.trim(), token_hash: await hashToken(contact.token), wrapped, key_salt: session.kdf.salt, wait_days: wait });
      onKeys([...keys, contact]);
      setLink({ id: contact.id, url: emergencyUrl(location.origin, contact) });
      setAdding(false);
      setName('');
      setPassword('');
    });
  };
  const copy = () => link && navigator.clipboard.writeText(link.url).then(() => toast.show('Link copied'), () => toast.show('Clipboard access was blocked'));

  return (
    <section className="panel stack">
      <h2>Emergency access</h2>
      <p className="muted">
        Give someone you trust a link. If something happens to you, they can ask to read your vault. OneVault shows you the request
        when you open it, and sends a notification if you turned those on above. If you don't refuse within the waiting time, they can read everything except photos and files. They can't change anything.
      </p>
      {contacts?.map((c) => {
        const at = opensAt(c);
        const key = keys.find((k) => k.id === c.id);
        return (
          <div key={c.id} className="kv stack stack--tight">
            <strong>{c.name}</strong>
            <span className={at ? 'danger small' : 'muted small'}>
              {c.opened_at ? `Opened your vault on ${day(Date.parse(c.opened_at))}` : at ? (at <= Date.now() ? 'Can open your vault now' : `Asked for access. Gets in on ${day(at)}`) : `Waits ${c.wait_days} ${c.wait_days === 1 ? 'day' : 'days'} after asking`}
            </span>
            {c.key_salt !== session.kdf.salt && <p className="notice">This link stopped working when your master password changed. Remove it and make a new one.</p>}
            {link?.id === c.id && <output className="account-chip mono small" aria-label="Emergency link">{link.url}</output>}
            <div className="row-inline">
              {at !== null && <button className="btn btn--primary" disabled={busy} onClick={() => run(() => cloud.refuseEmergency(c.id))}>Refuse</button>}
              {link?.id === c.id ? <button className="btn" onClick={copy}>Copy link</button> : key && <button className="btn" onClick={() => setLink({ id: c.id, url: emergencyUrl(location.origin, key) })}>Show link</button>}
              {removing === c.id
                ? <button className="btn btn--danger" disabled={busy} onClick={() => run(async () => { await cloud.removeEmergencyContact(c.id); onKeys(keys.filter((k) => k.id !== c.id)); setLink(null); })}>Remove {c.name}</button>
                : <button className="btn btn--ghost danger" onClick={() => setRemoving(c.id)}>Remove</button>}
            </div>
          </div>
        );
      })}
      {link && <p className="notice">Give this link to that person only, in person or printed. Ask them to keep it somewhere safe.</p>}
      {adding ? (
        <form className="stack" onSubmit={add}>
          <label className="field"><span>Name</span><input value={name} maxLength={60} required autoFocus onChange={(e) => setName(e.target.value)} placeholder="e.g. My sister" /></label>
          <label className="field"><span>Waiting time</span>
            <select value={wait} onChange={(e) => setWait(Number(e.target.value))}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} {d === 1 ? 'day' : 'days'}</option>)}</select>
          </label>
          <p className="small muted">Pick a time longer than you are ever away from your phone and OneVault.</p>
          <label className="field"><span>Master password</span><input type="password" autoComplete="current-password" value={password} required onChange={(e) => setPassword(e.target.value)} /></label>
          <div className="row-inline"><button className="btn btn--primary" disabled={busy || !name.trim()}>{busy ? 'Encrypting…' : 'Create link'}</button><button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button></div>
        </form>
      ) : contacts && contacts.length < 5 && <div><button className="btn" onClick={() => { setAdding(true); setLink(null); }}>Add a trusted person</button></div>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
