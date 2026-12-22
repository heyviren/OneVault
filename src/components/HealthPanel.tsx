import { useState } from 'react';
import { breachCount } from '../lib/breach';
import { ScoreRing } from './ScoreRing';
import type { Health } from '../lib/health';
import type { Entry } from '../lib/types';

export type HealthFilter = 'weak' | 'reused' | 'old' | 'expiring' | 'breached' | 'no2fa' | 'insecure';

interface Props {
  entries: Entry[];
  health: Health;
  no2fa: Set<string>;
  breached: Set<string> | null;
  onBreached: (ids: Set<string>) => void;
  onOpen: (f: HealthFilter) => void;
  onOpenGenerator: () => void;
  onOpenCodes: () => void;
}

export function HealthPanel({ entries, health, no2fa, breached, onBreached, onOpen, onOpenGenerator, onOpenCodes }: Props) {
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState('');

  const check = async () => {
    setError('');
    const byPassword = new Map<string, string[]>();
    for (const e of entries) {
      if (e.type === 'login' && !e.deletedAt && !e.archivedAt && e.password) byPassword.set(e.password, [...(byPassword.get(e.password) ?? []), e.id]);
    }
    const found = new Set<string>();
    let done = 0;
    try {
      for (const [password, ids] of byPassword) {
        setProgress(`Checking ${++done} of ${byPassword.size}…`);
        if ((await breachCount(password)) > 0) ids.forEach((id) => found.add(id));
      }
      onBreached(found);
    } catch (err) {
      setError(err instanceof TypeError ? 'Could not reach the breach service. Check your connection.' : (err as Error).message);
    } finally {
      setProgress(null);
    }
  };

  const logins = entries.filter((e) => e.type === 'login' && !e.deletedAt && !e.archivedAt && e.password);
  // A login loses points for its worst problem only.
  const lost = logins.reduce((sum, { id }) => {
    if (breached?.has(id) || health.weak.has(id)) return sum + 1;
    if (health.reused.has(id)) return sum + 0.7;
    if (no2fa.has(id)) return sum + 0.2;
    return sum + (health.old.has(id) ? 0.2 : 0);
  }, 0);
  const score = logins.length ? Math.round(100 * (1 - lost / logins.length)) : null;

  const row = (f: HealthFilter, title: string, text: string, count: number) => (
    <div className="kv health__row">
      <div>
        <strong>{title}</strong>
        <div className="muted small">{text}</div>
      </div>
      {count > 0 ? <button className="btn" onClick={() => onOpen(f)}>Review {count}</button> : <span className="muted">None</span>}
    </div>
  );

  return (
    <div className="page__inner">
      <div className="health__row"><h1>Security check</h1></div>
      <div className="row-inline"><button className="btn" onClick={onOpenCodes}>Two-factor codes</button><button className="btn" onClick={onOpenGenerator}>Password generator</button></div>
      {score !== null && (
        <section className="panel score" data-level={score >= 80 ? 'good' : score >= 50 ? 'fair' : 'poor'}>
          <ScoreRing value={score} />
          <div><strong>Security score</strong><div className="muted small">Out of 100, from the passwords in this vault</div></div>
        </section>
      )}
      <section className="panel">
        {row('weak', 'Weak passwords', 'Easy to guess', health.weak.size)}
        {row('reused', 'Reused passwords', 'One leak exposes several accounts', health.reused.size)}
        {row('old', 'Old passwords', 'Not changed for over a year', health.old.size)}
        {row('no2fa', 'Two-factor codes available', 'These sites offer them, but none is saved here', no2fa.size)}
        {row('insecure', 'Unsafe websites', 'Saved with http, so passwords travel unprotected', health.insecure.size)}
        {row('expiring', 'Expiring or renewing soon', 'Cards, documents, licences and subscriptions, within 60 days', health.expiring.size)}
      </section>
      <section className="panel stack">
        <h2>Known data breaches</h2>
        <p className="muted">
          Look up your passwords in Have I Been Pwned. Only the first 5 characters of each password's hash are sent, so the
          service never sees your passwords or which sites they are for.
        </p>
        {breached && row('breached', 'Breached passwords', 'Found in public leaks. Change these first.', breached.size)}
        {error && <p className="error" role="alert">{error}</p>}
        <div><button className="btn btn--primary" onClick={check} disabled={progress !== null}>{progress ?? 'Check for breaches'}</button></div>
      </section>
    </div>
  );
}
