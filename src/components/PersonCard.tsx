import { useMemo, useState, type FormEvent } from 'react';
import { dayKey, toIso } from '../lib/calendar';
import { downloadText } from '../lib/download';
import { safeHref } from '../lib/health';
import { addDays, CADENCES, catchUpDay, daysBetween, lastContact, MOMENT_KINDS, nextBirthday, toVcf, type PersonEntry } from '../lib/people';
import type { Entry, Moment } from '../lib/types';
import type { SharedList } from '../lib/useAssistantItems';
import { Avatar } from './Avatar';
import { Field } from './Field';
import { Archive, Back, Star, Tag, Trash } from './Icons';
import { Images } from './Images';
import { blankItem, ItemForm } from './ItemForm';
import { NoteBody } from './NoteBody';
import { QrCode } from './QrCode';
import { useToast } from './Toast';

export const showDay = (day: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, options);
const ago = (day: string, today: string) => {
  const n = daysBetween(day, today);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 60 ? `${n} days ago` : `on ${showDay(day)}`;
};
export const birthdayLine = (birthday: string, today: string) => {
  const next = nextBirthday(birthday, today);
  if (!next) return '';
  const n = daysBetween(today, next.day);
  const when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : `on ${showDay(next.day, { day: 'numeric', month: 'long' })}`;
  return `${next.age ? `Turns ${next.age}` : 'Birthday'} ${when}`;
};
export const lastLine = (p: PersonEntry, today: string) => {
  const last = lastContact(p);
  return last ? `Last in touch ${ago(last, today)}` : 'No contact noted yet';
};

interface Props {
  person: PersonEntry;
  entries: Entry[];
  list: SharedList;
  clipboardClearSeconds: number;
  onPatch: (change: (p: PersonEntry) => Partial<PersonEntry>) => void;
  onEdit: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onOpenNote: (id: string) => void;
  onBack: () => void;
}

export function PersonCard({ person, entries, list, clipboardClearSeconds: c, onPatch, onEdit, onDelete, onArchive, onOpenNote, onBack }: Props) {
  const toast = useToast();
  const today = dayKey(new Date());
  const f = person.fields;
  const [draft, setDraft] = useState<Omit<Moment, 'id'>>({ kind: 'call', day: today, text: '' });
  const [reminding, setReminding] = useState<{ title: string; day: string; repeat: 'year' | null } | null>(null);
  const [card, setCard] = useState(false);
  const moments = [...(person.moments ?? [])].sort((a, b) => b.day.localeCompare(a.day));
  const due = catchUpDay(person);
  const birthday = nextBirthday(f.birthday, today);
  const phone = (f.phone ?? '').replace(/[^\d+]/g, '');
  const apple = /Mac|iPhone|iPad/.test(navigator.userAgent);

  // Notes that name this person. Hidden notes stay out of it.
  const mentions = useMemo(() => {
    const name = person.title.trim().toLowerCase();
    if (name.length < 3) return [];
    const word = new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');
    return entries.filter((e) => e.type === 'note' && !e.concealed && !e.deletedAt && !e.archivedAt && word.test(`${e.title}\n${e.notes}`)).slice(0, 20);
  }, [entries, person.title]);

  const setField = (key: string, value: string) => onPatch((p) => ({ fields: { ...p.fields, [key]: value } }));
  const add = (m: Omit<Moment, 'id'>) => {
    const id = crypto.randomUUID();
    onPatch((p) => ({ moments: [...(p.moments ?? []), { ...m, id }], ...(m.kind !== 'note' && { fields: { ...p.fields, later: '' } }) }));
    toast.show('Saved', { label: 'Undo', run: () => onPatch((p) => ({ moments: p.moments?.filter((x) => x.id !== id) })) });
  };
  const log = (e: FormEvent) => {
    e.preventDefault();
    if (draft.kind === 'note' && !draft.text.trim()) return;
    add({ ...draft, day: draft.day && draft.day <= today ? draft.day : today, text: draft.text.trim().slice(0, 2000) });
    setDraft({ kind: draft.kind, day: today, text: '' });
  };

  return (
    <article className="page__inner person">
      <header className="entry__header">
        <button className="icon-btn" onClick={onBack} aria-label="Back to people"><Back /></button>
        <Avatar email={person.title} />
        <div className="entry__heading">
          <h2>{person.title}</h2>
          <span className="muted">{[f.role, f.company].filter(Boolean).join(', ') || 'Person'}</span>
        </div>
        <button className={`icon-btn ${person.favorite ? 'fav' : ''}`} onClick={() => onPatch((p) => ({ favorite: !p.favorite }))} aria-label={person.favorite ? 'Remove star' : 'Add star'} aria-pressed={person.favorite}><Star filled={person.favorite} /></button>
        <button className="btn" onClick={onEdit}>Edit</button>
      </header>

      {(phone || f.email) && (
        <div className="person__reach">
          {phone && <a className="btn" href={`tel:${phone}`}>Call</a>}
          {phone && <a className="btn" href={`sms:${phone}`}>Message</a>}
          {phone && apple && <a className="btn" href={`facetime:${phone}`}>FaceTime</a>}
          {/^\+\d{8,15}$/.test(phone) && <a className="btn" href={`https://wa.me/${phone.slice(1)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          {f.email && <a className="btn" href={`mailto:${encodeURIComponent(f.email).replace('%40', '@')}`}>Email</a>}
        </div>
      )}

      <section className="panel stack" aria-label="Keep in touch">
        <div className="health__row">
          <h2>Keep in touch</h2>
          <button className="btn btn--primary" onClick={() => add({ kind: 'met', day: today, text: '' })}>Caught up today</button>
        </div>
        <p className={due && due <= today ? 'person__due' : 'muted'}>{lastLine(person, today)}{due && (due <= today ? '. Time to catch up.' : `. Next: ${showDay(due)}.`)}</p>
        <label className="field"><span>Prompt me</span>
          <select value={f.every || 'Never'} onChange={(e) => setField('every', e.target.value)}>{CADENCES.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        {birthday && <p>🎂 {birthdayLine(f.birthday, today)}</p>}
        {reminding ? (
          <>
            <ItemForm
              isNew
              initial={{ ...blankItem(reminding.day, '09:00'), title: reminding.title, repeat: reminding.repeat }}
              links={list.links}
              onCancel={() => setReminding(null)}
              onSave={async (d) => {
                const saved = await list.change(() => list.cloud.addAssistantItem(d));
                if (saved) {
                  setReminding(null);
                  toast.show('Reminder added to your calendar');
                }
                return saved;
              }}
            />
            {list.error && <p className="error" role="alert">{list.error}</p>}
            <p className="small muted">Unlike this page, reminders are not end-to-end encrypted. The title can be read by the server and by your connected assistants.</p>
          </>
        ) : (
          <div className="row-inline">
            <button className="btn" onClick={() => setReminding({ title: `Catch up with ${person.title}`, day: due && due > today ? due : addDays(today, 1), repeat: null })}>Notify me to catch up</button>
            {birthday && <button className="btn" onClick={() => setReminding({ title: `${person.title}'s birthday`, day: Date.parse(toIso(birthday.day, '09:00')!) > Date.now() ? birthday.day : nextBirthday(f.birthday, addDays(today, 1))!.day, repeat: 'year' })}>Notify me on the birthday</button>}
          </div>
        )}
      </section>

      <section className="panel stack" aria-label="Timeline">
        <h2>Timeline</h2>
        <form className="stack" onSubmit={log}>
          <div className="row">
            <label className="field"><span>What happened</span>
              <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Moment['kind'] })}>{Object.entries(MOMENT_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <label className="field"><span>Day</span><input type="date" max={today} value={draft.day} onChange={(e) => setDraft({ ...draft, day: e.target.value })} /></label>
          </div>
          <label className="field"><span>What to remember</span><textarea rows={2} maxLength={2000} value={draft.text} placeholder="New job, kids' names, gift ideas…" onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></label>
          <div><button className="btn">Add to timeline</button></div>
        </form>
        {moments.length > 0 && (
          <ol className="timeline">
            {moments.map((m) => (
              <li key={m.id}>
                <div className="kv__row">
                  <span className="kv__value"><strong>{MOMENT_KINDS[m.kind] ?? 'Note'}</strong> <span className="small muted">{showDay(m.day)}</span></span>
                  <button className="icon-btn" aria-label={`Remove ${MOMENT_KINDS[m.kind] ?? 'Note'} on ${showDay(m.day)}`} onClick={() => {
                    onPatch((p) => ({ moments: p.moments?.filter((x) => x.id !== m.id) }));
                    toast.show('Removed', { label: 'Undo', run: () => onPatch((p) => ({ moments: [...(p.moments ?? []), m] })) });
                  }}><Trash /></button>
                </div>
                {m.text && <p>{m.text}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {(f.phone || f.email || f.birthday || f.met || f.address || f.website || person.customFields.length > 0 || person.notes) && (
        <section className="panel" aria-label="Details">
          <Field label="Phone" value={f.phone ?? ''} clipboardClearSeconds={c} />
          <Field label="Email" value={f.email ?? ''} clipboardClearSeconds={c} />
          <Field label="Birthday" value={f.birthday ?? ''} clipboardClearSeconds={c} format={(v) => showDay(v, Number(v.slice(0, 4)) > 1604 ? { dateStyle: 'long' } : { day: 'numeric', month: 'long' })} />
          <Field label="How you met" value={f.met ?? ''} clipboardClearSeconds={c} />
          <Field label="Address" value={f.address ?? ''} href={f.address ? `https://maps.apple.com/?q=${encodeURIComponent(f.address)}` : null} clipboardClearSeconds={c} />
          <Field label="Website" value={f.website ?? ''} href={safeHref(f.website ?? '')} clipboardClearSeconds={c} />
          {person.customFields.map((x) => <Field key={x.id} label={x.label || 'Custom field'} value={x.value} secret={x.secret} clipboardClearSeconds={c} />)}
          {person.notes && <div className="kv"><div className="kv__label">Notes</div><NoteBody notes={person.notes} /></div>}
        </section>
      )}
      {person.images.length > 0 && <div className="panel"><Images cloud={list.cloud} images={person.images} /></div>}
      {person.tags.length > 0 && <div className="row-inline">{person.tags.map((t) => <span key={t} className="tag"><Tag width={12} height={12} /> {t}</span>)}</div>}
      {mentions.length > 0 && (
        <section className="panel stack" aria-label="Notes about them">
          <h2>In your notes</h2>
          {mentions.map((n) => <div key={n.id}><button className="link" onClick={() => onOpenNote(n.id)}>{n.title}</button></div>)}
        </section>
      )}

      <section className="panel stack" aria-label="Share contact">
        <h2>Share contact</h2>
        <div className="row-inline">
          <button className="btn" onClick={() => setCard(!card)}>{card ? 'Hide QR code' : 'Show QR code'}</button>
          <button className="btn" onClick={() => downloadText(`${person.title.replace(/[^\p{L}\p{N} -]/gu, '') || 'contact'}.vcf`, toVcf(person), 'text/vcard')}>Save contact file</button>
        </div>
        {card && <QrCode text={toVcf(person)} label={`Contact card for ${person.title}`} />}
        <p className="small muted">Contains only their name, work, phone, email and website. Your notes and timeline stay private.</p>
      </section>

      <div className="row-inline">
        <button className="btn btn--ghost" onClick={onArchive}><Archive /> Archive</button>
        <button className="btn btn--ghost danger" onClick={onDelete}><Trash /> Delete</button>
      </div>
    </article>
  );
}

