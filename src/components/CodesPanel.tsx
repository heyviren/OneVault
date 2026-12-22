import { useState } from 'react';
import type { Entry, LoginEntry } from '../lib/types';
import { TotpField } from './TotpField';

/** Every two-factor code in one place, like an authenticator app. */
export function CodesPanel({ entries, clipboardClearSeconds, onOpen }: { entries: Entry[]; clipboardClearSeconds: number; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const all = entries.filter((e): e is LoginEntry => e.type === 'login' && !!e.totp && !e.deletedAt && !e.archivedAt);
  const shown = all.filter((e) => !q || `${e.title} ${e.username} ${e.url}`.toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title));
  return (
    <div className="page__inner">
      <h1>Two-factor codes</h1>
      {all.length > 5 && <input aria-label="Search codes" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {shown.length > 0 ? (
        <section className="panel">
          {shown.map((e) => (
            <div key={e.id} className="code-row">
              <button className="link" onClick={() => onOpen(e.id)}>{e.title}</button>{e.username && <span className="small muted"> {e.username}</span>}
              <TotpField secret={e.totp} clipboardClearSeconds={clipboardClearSeconds} />
            </div>
          ))}
        </section>
      ) : (
        <p className="muted">{all.length ? 'No matching codes.' : 'No codes yet. When a website shows a QR code for an authenticator app, edit that login here and choose Scan QR code.'}</p>
      )}
    </div>
  );
}
