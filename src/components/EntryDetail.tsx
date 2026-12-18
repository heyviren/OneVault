import { useState } from 'react';
import type { Entry } from '../lib/types';
import type { Health } from '../lib/health';
import { safeHref } from '../lib/health';
import { estimateStrength } from '../lib/password';
import { Field } from './Field';
import { TYPE_META } from './typeMeta';
import { Back, Star, Trash, Warn } from './Icons';

interface Props {
  entry: Entry;
  health: Health;
  clipboardClearSeconds: number;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onBack: () => void;
}

const groupCard = (n: string) => n.replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim();
const fmtDate = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function EntryDetail({ entry, health, clipboardClearSeconds, onEdit, onDelete, onToggleFavorite, onBack }: Props) {
  const [confirming, setConfirming] = useState(false);
  const { label, Icon } = TYPE_META[entry.type];
  const c = clipboardClearSeconds;

  return (
    <article className="entry">
      <header className="entry__header">
        <button className="icon-btn entry__back" onClick={onBack} aria-label="Back to list"><Back /></button>
        <span className={`avatar avatar--lg avatar--${entry.type}`}><Icon width={24} height={24} /></span>
        <div className="entry__heading">
          <h2>{entry.title}</h2>
          <span className="muted">{label}</span>
        </div>
        <button className={`icon-btn ${entry.favorite ? 'fav' : ''}`} onClick={onToggleFavorite} aria-label={entry.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={entry.favorite}>
          <Star filled={entry.favorite} />
        </button>
        <button className="btn" onClick={onEdit}>Edit</button>
      </header>

      {entry.type === 'login' && (health.weak.has(entry.id) || health.reused.has(entry.id)) && (
        <div className="alert">
          <Warn />
          <div>
            {health.weak.has(entry.id) && <div>This password is <strong>{estimateStrength(entry.password).label.toLowerCase()}</strong>.</div>}
            {health.reused.has(entry.id) && <div>This password is <strong>reused</strong> by other logins.</div>}
            <button className="link" onClick={onEdit}>Change it now</button>
          </div>
        </div>
      )}

      <div className="panel">
        {entry.type === 'login' && (
          <>
            <Field label="Username" value={entry.username} clipboardClearSeconds={c} />
            <Field label="Password" value={entry.password} secret clipboardClearSeconds={c} />
            <Field label="Website" value={entry.url} href={safeHref(entry.url)} clipboardClearSeconds={c} />
          </>
        )}
        {entry.type === 'card' && (
          <>
            <Field label="Cardholder" value={entry.cardholder} clipboardClearSeconds={c} />
            <Field label="Card number" value={entry.number} secret clipboardClearSeconds={c} format={groupCard} />
            <Field label="Expiry" value={entry.expiry} mono clipboardClearSeconds={c} />
            <Field label="Security code" value={entry.cvv} secret clipboardClearSeconds={c} />
          </>
        )}
        {entry.notes && (
          <div className="kv">
            <div className="kv__label">Notes</div>
            <div className="kv__value notes">{entry.notes}</div>
          </div>
        )}
        {entry.type === 'note' && !entry.notes && <p className="muted">This note is empty.</p>}
      </div>

      <footer className="entry__footer">
        <span className="muted small">Updated {fmtDate(entry.updatedAt)} · Created {fmtDate(entry.createdAt)}</span>
        {confirming ? (
          <span className="confirm">
            Delete this item?
            <button className="btn btn--danger" onClick={onDelete}>Delete</button>
            <button className="btn" onClick={() => setConfirming(false)}>Cancel</button>
          </span>
        ) : (
          <button className="btn btn--ghost danger" onClick={() => setConfirming(true)}><Trash /> Delete</button>
        )}
      </footer>
    </article>
  );
}
