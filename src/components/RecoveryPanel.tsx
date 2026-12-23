import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Cloud, RecoveryStatus } from '../lib/cloud';
import { accessFor, lockRecovery, newRecoveryCode } from '../lib/recovery';
import type { RecoveryKey } from '../lib/types';
import type { Session } from '../lib/vault';
import { useToast } from './Toast';

const day = (t: string) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

interface Props {
  cloud: Cloud;
  email: string;
  session: Session;
  saved: RecoveryKey | undefined;
  verify: (password: string) => Promise<unknown>;
  onSaved: (key: RecoveryKey) => void;
  onPrint: (code: string) => void;
}

/** A code to keep on paper, which lets the user set a new master password. */
export function RecoveryPanel({ cloud, email, session, saved, verify, onSaved, onPrint }: Props) {
  const toast = useToast();
  const [status, setStatus] = useState<RecoveryStatus | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [made, setMade] = useState<{ code: string; locked: Awaited<ReturnType<typeof lockRecovery>> } | null>(null);
  const [check, setCheck] = useState('');
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => cloud.recoveryStatus().then(setStatus, (e: Error) => setError(e.message)), [cloud]);
  useEffect(() => { load(); }, [load, session]); // a password change updates the code too

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const make = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      try {
        await verify(password);
        const code = await newRecoveryCode();
        setMade({ code, locked: await lockRecovery(code, await accessFor(email, password, session.kdf), session.kdf) });
        setAsking(false);
      } finally {
        setPassword('');
      }
    });
  };
  const turnOn = (e: FormEvent) => {
    e.preventDefault();
    if (!made) return;
    if (check.trim().toUpperCase() !== made.code.slice(-5)) return setError('That does not match the last 5 characters of the code above.');
    run(async () => {
      await cloud.setRecovery(made.locked.row);
      onSaved(made.locked.key);
      close();
      toast.show('Your recovery code is on');
      await load();
    });
  };
  const close = () => {
    setMade(null);
    setAsking(false);
    setPassword('');
    setCheck('');
    setError('');
  };
  const turnOff = () => run(async () => {
    if (!status) return;
    await cloud.removeRecovery(status.id);
    onSaved({ id: status.id, publicKey: {}, changedAt: Date.now(), off: true });
    setRemoving(false);
    await load();
  });

  const stale = !!status && (saved?.id !== status.id || saved.off || status.key_salt !== session.kdf.salt);
  return (
    <section className="panel stack">
      <h2 id="set-recovery" tabIndex={-1}>Recovery code</h2>
      <p className="muted">If you forget your master password, this code lets you set a new one. Nobody can do that for you, because nobody else can open your vault.</p>

      {made ? (
        <form className="stack" onSubmit={turnOn}>
          <output className="recovery mono" aria-label="Recovery code">{made.code.split('-').map((part, i) => <span key={i}>{part}</span>)}</output>
          <p className="notice">Print it or write it down, and keep it outside OneVault. Anyone who has it can open your vault. It is only shown now.</p>
          <div className="row-inline">
            <button type="button" className="btn" onClick={() => onPrint(made.code)}>Print</button>
            <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(made.code).then(() => toast.show('Code copied'), () => toast.show('Clipboard access was blocked'))}>Copy</button>
          </div>
          <label className="field"><span>Type the last 5 characters from your copy</span>
            <input className="mono" value={check} maxLength={8} required autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCheck(e.target.value)} />
          </label>
          <div className="row-inline"><button className="btn btn--primary" disabled={busy}>{busy ? 'Saving…' : 'Turn on'}</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
          {status && <p className="small muted">Your old code stops working when you turn this one on.</p>}
        </form>
      ) : asking ? (
        <form className="stack" onSubmit={make}>
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <label className="field"><span>Master password</span><input type="password" autoComplete="current-password" autoFocus value={password} required onChange={(e) => setPassword(e.target.value)} /></label>
          <div className="row-inline"><button className="btn btn--primary" disabled={busy}>{busy ? 'Making your code…' : 'Show my code'}</button><button type="button" className="btn" onClick={close}>Cancel</button></div>
        </form>
      ) : status !== undefined && (
        <>
          {status && !stale && <p><strong>On.</strong> <span className="muted">Made on {day(status.created_at)}.</span></p>}
          {stale && <p className="notice">Your saved code may no longer work. Make a new one.</p>}
          {status?.opened_at && <p className="notice">Your code was used on {day(status.opened_at)}. If that wasn't you, change your master password, then make a new code.</p>}
          <div className="row-inline">
            <button className={`btn ${status && !stale ? '' : 'btn--primary'}`} onClick={() => setAsking(true)}>{status ? 'Make a new code' : 'Make a recovery code'}</button>
            {status && (removing ? <button className="btn btn--danger" disabled={busy} onClick={turnOff}>Turn off my code</button> : <button className="btn btn--ghost danger" onClick={() => setRemoving(true)}>Turn off</button>)}
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
