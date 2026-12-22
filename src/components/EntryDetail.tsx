import { useState } from 'react';
import type { Entry, ShareRef } from '../lib/types';
import type { Cloud } from '../lib/cloud';
import { cardBrand } from '../lib/cards';
import { copySecret } from '../lib/clipboard';
import { TRASH_DAYS } from '../lib/entries';
import type { Health } from '../lib/health';
import { changePasswordUrl, expiryTime, safeHref } from '../lib/health';
import { estimateStrength } from '../lib/password';
import { Field } from './Field';
import { Images } from './Images';
import { NoteBody } from './NoteBody';
import { RecordView } from './RecordFields';
import { RichNote } from './RichNote';
import { ShareDialog } from './ShareDialog';
import { useToast } from './Toast';
import { TotpField } from './TotpField';
import { typeIcon, typeLabel } from './typeMeta';
import { Archive, Back, Copy, Eye, EyeOff, Share, Star, Tag, Trash, Warn } from './Icons';

interface Props {
  cloud: Cloud;
  entry: Entry;
  health: Health;
  breached: boolean;
  clipboardClearSeconds: number;
  onEdit: () => void;
  /** Move to the trash, or delete for good if it is already there. */
  onDelete: () => void;
  onRestore: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onShares: (shares: ShareRef[]) => void;
  onToggleLine: (line: number) => void;
  onToggleFavorite: () => void;
  onBack: () => void;
}

const groupCard = (n: string) => n.replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim();
const fmtDate = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function EntryDetail({ cloud, entry, health, breached, clipboardClearSeconds, onEdit, onDelete, onRestore, onDuplicate, onArchive, onShares, onToggleLine, onToggleFavorite, onBack }: Props) {
  const [confirming, setConfirming] = useState(false);
  const label = typeLabel(entry);
  const Icon = typeIcon(entry);
  const changeAt = entry.type === 'login' ? changePasswordUrl(entry.url) : null;
  const c = clipboardClearSeconds;
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const trashed = !!entry.deletedAt;
  const concealed = entry.type === 'note' && entry.concealed;
  const expires = expiryTime(entry);

  const copyNotes = async () => {
    try {
      await copySecret(entry.notes, concealed ? c : 0);
      toast.show('Note copied');
    } catch {
      toast.show('Clipboard access was blocked');
    }
  };

  return (
    <article className="entry">
      <header className="entry__header">
        <button className="icon-btn entry__back" onClick={onBack} aria-label="Back to list"><Back /></button>
        <span className={`avatar avatar--lg avatar--${entry.type}`}><Icon width={24} height={24} /></span>
        <div className="entry__heading">
          <h2>{entry.title}</h2>
          <span className="muted">{(entry.type === 'card' && cardBrand(entry.number)) || label}</span>
        </div>
        <button className={`icon-btn ${entry.favorite ? 'fav' : ''}`} onClick={onToggleFavorite} aria-label={entry.favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={entry.favorite}>
          <Star filled={entry.favorite} />
        </button>
        {trashed ? <button className="btn btn--primary" onClick={onRestore}>Restore</button> : <button className="btn" onClick={onEdit}>Edit</button>}
      </header>

      {trashed && (
        <div className="alert"><Trash /><div>In the trash since {fmtDate(entry.deletedAt!)}. It is deleted for good after {TRASH_DAYS} days.</div></div>
      )}

      {health.expiring.has(entry.id) && expires !== null && (
        <div className="alert"><Warn /><div>{expires < Date.now() ? 'The date on this has passed.' : `This expires or renews on ${new Date(expires).toLocaleDateString(undefined, { dateStyle: 'medium' })}.`}</div></div>
      )}

      {entry.type === 'login' && (breached || health.weak.has(entry.id) || health.reused.has(entry.id) || health.old.has(entry.id)) && (
        <div className="alert">
          <Warn />
          <div>
            {breached && <div>This password appeared in a <strong>data breach</strong>. Change it as soon as you can.</div>}
            {health.weak.has(entry.id) && <div>This password is <strong>{estimateStrength(entry.password).label.toLowerCase()}</strong>.</div>}
            {health.reused.has(entry.id) && <div>This password is <strong>reused</strong> by other logins.</div>}
            {health.old.has(entry.id) && <div>This password is <strong>over a year old</strong>.</div>}
            {changeAt && <><a className="link" href={changeAt} target="_blank" rel="noopener noreferrer">Open the site's password page</a> · </>}
            <button className="link" onClick={onEdit}>Save a new one here</button>
          </div>
        </div>
      )}

      <div className="panel">
        {entry.type === 'login' && (
          <>
            <Field label="Username" value={entry.username} clipboardClearSeconds={c} />
            <Field label="Password" value={entry.password} secret clipboardClearSeconds={c} />
            {entry.totp && <TotpField secret={entry.totp} clipboardClearSeconds={c} />}
            <Field label="Website" value={entry.url} href={safeHref(entry.url)} clipboardClearSeconds={c} />
          </>
        )}
        {entry.type === 'card' && (
          <>
            <Field label="Cardholder" value={entry.cardholder} clipboardClearSeconds={c} />
            <Field label="Card number" value={entry.number} secret clipboardClearSeconds={c} format={groupCard} />
            <Field label="Expiry" value={entry.expiry} mono clipboardClearSeconds={c} />
            <Field label="Security code" value={entry.cvv} secret clipboardClearSeconds={c} />
            <Field label="PIN" value={entry.pin} secret clipboardClearSeconds={c} />
          </>
        )}
        {entry.type === 'identity' && (
          <>
            <Field label="Full name" value={entry.fullName} clipboardClearSeconds={c} />
            <Field label="Email" value={entry.email} clipboardClearSeconds={c} />
            <Field label="Phone" value={entry.phone} clipboardClearSeconds={c} />
            <Field label="Date of birth" value={entry.birthDate} clipboardClearSeconds={c} />
            <Field label="Address" value={entry.address} clipboardClearSeconds={c} />
            <Field label="Document type" value={entry.documentType} clipboardClearSeconds={c} />
            <Field label="Document number" value={entry.documentNumber} secret clipboardClearSeconds={c} />
            <Field label="Document expiry" value={entry.documentExpiry} clipboardClearSeconds={c} />
          </>
        )}
        {entry.type === 'bank' && (
          <>
            <Field label="Bank" value={entry.bankName} clipboardClearSeconds={c} />
            <Field label="Account holder" value={entry.accountHolder} clipboardClearSeconds={c} />
            <Field label="Account number" value={entry.accountNumber} secret clipboardClearSeconds={c} />
            <Field label="IFSC / routing / sort code" value={entry.routingCode} mono clipboardClearSeconds={c} />
            <Field label="SWIFT / BIC" value={entry.swift} mono clipboardClearSeconds={c} />
            <Field label="PIN" value={entry.pin} secret clipboardClearSeconds={c} />
          </>
        )}
        {entry.type === 'record' && <RecordView entry={entry} clipboardClearSeconds={c} />}
        {entry.customFields.map((f) => (
          <Field key={f.id} label={f.label || 'Custom field'} value={f.value} secret={f.secret} clipboardClearSeconds={c} />
        ))}
        {entry.notes && (
          <div className="kv">
            <div className="kv__row">
              <div className="kv__label kv__value">Notes</div>
              <div className="kv__actions">
                {concealed && (
                  <button className="icon-btn" onClick={() => setRevealed(!revealed)} aria-label={revealed ? 'Hide note' : 'Reveal note'} title={revealed ? 'Hide' : 'Reveal'}>
                    {revealed ? <EyeOff /> : <Eye />}
                  </button>
                )}
                <button className="icon-btn" onClick={copyNotes} aria-label="Copy note" title="Copy"><Copy /></button>
              </div>
            </div>
            {concealed && !revealed ? <div className="mono">••••••••••••</div> : entry.type === 'note' && entry.rich ? <RichNote notes={entry.notes} /> : <NoteBody notes={entry.notes} onToggle={trashed ? undefined : onToggleLine} />}
          </div>
        )}
        {entry.type === 'note' && !entry.notes && !entry.images.length && <p className="muted">This note is empty.</p>}
      </div>

      {entry.images.length > 0 && (
        <div className="panel">
          {concealed && !revealed
            ? <button className="link" onClick={() => setRevealed(true)}>Show {entry.images.length} hidden {entry.images.length === 1 ? 'image' : 'images'}</button>
            : <Images cloud={cloud} images={entry.images} />}
        </div>
      )}

      {entry.tags.length > 0 && (
        <div className="row-inline">{entry.tags.map((t) => <span key={t} className="tag"><Tag width={12} height={12} /> {t}</span>)}</div>
      )}

      {entry.type === 'login' && entry.history.length > 0 && (
        <details className="panel">
          <summary>Password history ({entry.history.length})</summary>
          {entry.history.map((h) => (
            <Field key={h.replacedAt} label={`Used until ${fmtDate(h.replacedAt)}`} copyLabel="Old password" value={h.password} secret clipboardClearSeconds={c} />
          ))}
        </details>
      )}

      <footer className="entry__footer">
        <span className="muted small">Updated {fmtDate(entry.updatedAt)} · Created {fmtDate(entry.createdAt)}</span>
        {confirming ? (
          <span className="confirm">
            Delete this item for good?
            <button className="btn btn--danger" onClick={onDelete}>Delete</button>
            <button className="btn" onClick={() => setConfirming(false)}>Cancel</button>
          </span>
        ) : (
          <span className="row-inline">
            {!trashed && <button className="btn btn--ghost" onClick={() => setSharing(true)}><Share /> Share</button>}
            {!trashed && <button className="btn btn--ghost" onClick={onDuplicate}><Copy /> Duplicate</button>}
            {!trashed && <button className="btn btn--ghost" onClick={onArchive}><Archive /> {entry.archivedAt ? 'Unarchive' : 'Archive'}</button>}
            <button className="btn btn--ghost danger" onClick={() => (trashed ? setConfirming(true) : onDelete())}><Trash /> {trashed ? 'Delete for good' : 'Delete'}</button>
          </span>
        )}
      </footer>
      {sharing && <ShareDialog cloud={cloud} entry={entry} onShares={onShares} onClose={() => setSharing(false)} />}
    </article>
  );
}
