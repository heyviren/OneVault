import { useEffect, useState } from 'react';
import { emergencyCall, type EmergencyStatus } from '../lib/cloud';
import type { EncryptedPayload } from '../lib/crypto';
import { openEmergencyVault, type EmergencyLink } from '../lib/emergency';
import { searchText } from '../lib/entries';
import { isExpense } from '../lib/expenses';
import { shareable } from '../lib/share';
import type { Entry } from '../lib/types';
import { Field } from './Field';
import { Logo } from './Icons';
import { NoteBody } from './NoteBody';
import { RichNote } from './RichNote';
import { ToastProvider } from './Toast';
import { TotpField } from './TotpField';
import { typeLabel } from './typeMeta';

const day = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });

/** What a trusted person sees when they open their emergency link. Reading only. */
export function EmergencyPage({ link }: { link: EmergencyLink }) {
  const [status, setStatus] = useState<EmergencyStatus | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError('');
    await task().catch((e: Error) => setError(e.message));
    setBusy(false);
  };
  useEffect(() => { run(async () => setStatus(await emergencyCall<EmergencyStatus>('emergency_status', link.token))); }, [link.token]);

  const ask = () => run(async () => setStatus(await emergencyCall<EmergencyStatus>('emergency_request', link.token)));
  const open = () =>
    run(async () => {
      const { wrapped, payload } = await emergencyCall<{ wrapped: EncryptedPayload; payload: EncryptedPayload }>('emergency_open', link.token);
      const vault = await openEmergencyVault(link, wrapped, payload).catch(() => {
        throw new Error('This link can no longer open the vault. The master password was changed after it was made.');
      });
      setEntries(vault.entries.filter((e) => !e.deletedAt).sort((a, b) => a.title.localeCompare(b.title)));
    });

  const q = query.trim().toLowerCase();
  return (
    <ToastProvider>
      <main className="auth share">
        <div className="auth__card">
          <div className="auth__brand"><Logo width={28} height={28} /> OneVault</div>
          <h2>Emergency access</h2>
          {entries ? (
            <>
              <p className="notice">You can read this vault but not change it. Close this page when you are done.</p>
              <input aria-label="Search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
              {entries.filter((e) => (q ? searchText(e).includes(q) : !isExpense(e))).map((e) => (
                <details key={e.id} className="kv">
                  <summary>{e.title} <span className="muted small">{typeLabel(e)}</span></summary>
                  {shareable(e).map((f, i) => <Field key={i} label={f.label} value={f.value} secret={f.secret} clipboardClearSeconds={30} />)}
                  {e.type === 'login' && e.totp && <TotpField secret={e.totp} clipboardClearSeconds={30} />}
                  {e.notes && (e.type === 'note' && e.rich ? <RichNote notes={e.notes} /> : <NoteBody notes={e.notes} />)}
                  {e.images.length > 0 && <p className="small muted">Photos and files are not included: {e.images.map((i) => i.name).join(', ')}</p>}
                </details>
              ))}
              {entries.length === 0 && <p className="muted">This vault is empty.</p>}
            </>
          ) : status?.ready ? (
            <div className="stack"><p>The waiting time is over. You can open the vault.</p><button className="btn btn--primary btn--block" disabled={busy} onClick={open}>{busy ? 'Opening…' : 'Open the vault'}</button></div>
          ) : status?.requested_at ? (
            <p>You asked on {day(status.requested_at)}. Unless the owner refuses, you can open the vault here on <strong>{day(status.available_at!)}</strong>. Keep this link.</p>
          ) : status && (
            <div className="stack">
              <p>Someone trusted you with this link in case of an emergency. If you ask for access, OneVault tells the owner. If they don't refuse within {status.wait_days} {status.wait_days === 1 ? 'day' : 'days'}, you can read their vault.</p>
              <button className="btn btn--primary btn--block" disabled={busy} onClick={ask}>Ask for access</button>
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </main>
    </ToastProvider>
  );
}
