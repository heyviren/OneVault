import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayKey } from '../lib/calendar';
import { parseTags, searchText } from '../lib/entries';
import { addDays, CADENCES, catchUpDay, daysBetween, findDuplicates, isPerson, makePerson, mergePeople, nextBirthday, onlyNew, parseVcf, type PersonEntry } from '../lib/people';
import { emptyEntry, type Entry } from '../lib/types';
import type { SharedList } from '../lib/useAssistantItems';
import { Avatar } from './Avatar';
import { EntryEditor } from './EntryEditor';
import { Plus, Search, Star, Users } from './Icons';
import { birthdayLine, lastLine, PersonCard } from './PersonCard';
import { useToast } from './Toast';

const PAGE = 100;
/** The server takes vaults up to 5 MB encrypted. Leave room for everything else. */
const MAX_VAULT = 3_000_000;

interface PickedContact { name?: string[]; email?: string[]; tel?: string[] }
/** Android browsers can offer the phone's own contact list. */
const picker = (navigator as { contacts?: { select: (props: string[], o: { multiple: boolean }) => Promise<PickedContact[]> } }).contacts;

interface Props {
  entries: Entry[];
  list: SharedList;
  clipboardClearSeconds: number;
  openId: string | null;
  /** Counts up each time the user chooses New > Person elsewhere. */
  startNew: number;
  onOpen: (id: string | null) => void;
  onChange: (change: (entries: Entry[]) => Entry[]) => void;
  onSave: (e: Entry) => void;
  onDelete: (e: Entry) => void;
  onOpenNote: (id: string) => void;
}

export function PeoplePanel({ entries, list, clipboardClearSeconds, openId, startNew, onOpen, onChange, onSave, onDelete, onOpenNote }: Props) {
  const toast = useToast();
  const today = dayKey(new Date());
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [importing, setImporting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const people = useMemo(() => entries.filter((e): e is PersonEntry => isPerson(e) && !e.deletedAt && !e.archivedAt), [entries]);
  const groups = useMemo(() => [...new Set(people.flatMap((p) => p.tags))].sort((a, b) => a.localeCompare(b)), [people]);
  const pairs = useMemo(() => findDuplicates(people), [people]);
  const due = useMemo(
    () => people.map((p) => ({ p, day: catchUpDay(p) })).filter((x) => x.day && x.day <= today).sort((a, b) => a.day!.localeCompare(b.day!)).map((x) => x.p),
    [people, today],
  );
  const birthdays = useMemo(
    () => people.map((p) => ({ p, next: nextBirthday(p.fields.birthday, today) })).filter((x) => x.next && daysBetween(today, x.next.day) <= 30).sort((a, b) => a.next!.day.localeCompare(b.next!.day)).map((x) => x.p),
    [people, today],
  );
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const inGroup = people.filter((p) => !group || p.tags.includes(group));
  const shown = inGroup
    .filter((p) => { const text = words.length ? searchText(p) : ''; return words.every((w) => text.includes(w)); })
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));

  const newPerson = () => {
    const entry = emptyEntry('record') as PersonEntry;
    setEditing({ ...entry, kind: 'person', tags: group ? [group] : [] });
  };
  // Only a request made after this page was last shown should open the editor.
  const handled = useRef(0);
  useEffect(() => {
    if (startNew > handled.current) newPerson();
    handled.current = startNew;
  }, [startNew]);

  // A person opens at the top, and going back returns to the same place in the list.
  const inside = useRef<HTMLDivElement>(null);
  const listAt = useRef(0);
  useLayoutEffect(() => {
    const page = inside.current?.closest('.page');
    if (page) page.scrollTop = openId || editing ? 0 : listAt.current;
  }, [openId, editing]);
  const openPerson = (id: string) => {
    listAt.current = inside.current?.closest('.page')?.scrollTop ?? 0;
    onOpen(id);
  };

  const patch = (id: string, change: (p: PersonEntry) => Partial<PersonEntry>) =>
    onChange((all) => all.map((e) => (e.id === id && isPerson(e) ? { ...e, ...change(e), updatedAt: Math.max(Date.now(), e.updatedAt + 1) } : e)));

  const addAll = (found: PersonEntry[]) => {
    setError('');
    if (!found.length) return setError('No contacts were found in that file. Choose a contact file ending in .vcf.');
    const added = onlyNew(found, people);
    if (new TextEncoder().encode(JSON.stringify([...entries, ...added])).length > MAX_VAULT) return setError('That is too many contacts for one vault. Export a smaller list and try again.');
    if (added.length) onChange((all) => [...all, ...added]);
    setImporting(false);
    const ids = new Set(added.map((p) => p.id));
    const skipped = found.length - added.length;
    toast.show(`${added.length} added${skipped ? `, ${skipped} already here` : ''}`, added.length ? { label: 'Undo', run: () => onChange((all) => all.map((e) => (ids.has(e.id) ? { ...e, deletedAt: Date.now(), updatedAt: Date.now() + 1 } : e))) } : undefined);
  };
  const importFiles = async (files: File[]) => {
    if (files.reduce((n, f) => n + f.size, 0) > 60_000_000) return setError('That file is too big. Export your contacts without photos and try again.');
    addAll((await Promise.all(files.map((f) => f.text()))).flatMap(parseVcf));
  };
  const pick = async () => {
    try {
      const chosen = await picker!.select(['name', 'email', 'tel'], { multiple: true });
      if (chosen.length) addAll(chosen.map((c) => makePerson({ title: c.name?.[0] ?? '', fields: { phone: c.tel?.[0] ?? '', email: c.email?.[0] ?? '' } })));
    } catch {
      setError('The contact list could not be opened. Use a contact file instead.');
    }
  };

  const merge = (a: PersonEntry, b: PersonEntry) => {
    const now = Date.now();
    onChange((all) => all.map((e) => (e.id === a.id ? { ...mergePeople(a, b), updatedAt: now } : e.id === b.id ? { ...e, deletedAt: now, updatedAt: now } : e)));
    toast.show('Merged', { label: 'Undo', run: () => onChange((all) => all.map((e) => (e.id === a.id ? { ...a, updatedAt: Date.now() + 1 } : e.id === b.id ? { ...b, updatedAt: Date.now() + 1 } : e))) });
  };
  const keepBoth = (a: PersonEntry, b: PersonEntry) => patch(a.id, (p) => ({ fields: { ...p.fields, apart: [p.fields.apart, b.id].filter(Boolean).join(',') } }));

  if (editing) {
    return <div className="page__inner" ref={inside}><EntryEditor cloud={list.cloud} key={editing.id} initial={editing} isNew={!people.some((p) => p.id === editing.id)} knownTags={groups} folders={[]} onCancel={() => setEditing(null)}
      onSave={(e) => { onSave({ ...e, tags: parseTags(e.tags.join(',')) }); setEditing(null); onOpen(e.id); }} /></div>;
  }

  const open = people.find((p) => p.id === openId);
  if (open) {
    return <div ref={inside}><PersonCard key={open.id} person={open} entries={entries} list={list} clipboardClearSeconds={clipboardClearSeconds} onPatch={(change) => patch(open.id, change)} onEdit={() => setEditing(open)} onOpenNote={onOpenNote} onBack={() => onOpen(null)}
      onDelete={() => { onDelete(open); onOpen(null); }}
      onArchive={() => { patch(open.id, () => ({ archivedAt: Date.now() })); onOpen(null); toast.show('Archived', { label: 'Undo', run: () => patch(open.id, () => ({ archivedAt: undefined })) }); }} /></div>;
  }

  const row = (p: PersonEntry, line: string) => (
    <button className="item" onClick={() => openPerson(p.id)}>
      <Avatar email={p.title} />
      <span className="item__text"><span className="item__title">{p.title}</span><span className="item__sub">{line}</span></span>
      {p.favorite && <Star filled className="item__star" width={14} height={14} />}
    </button>
  );

  return (
    <div className="page__inner" ref={inside}>
      <header className="calendar__head">
        <h1>People</h1>
        <button className="btn" onClick={() => { setImporting(!importing); setError(''); }} aria-expanded={importing}>Import</button>
        <button className="btn btn--primary" onClick={newPerson}><Plus /> Add</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <input ref={fileInput} type="file" accept=".vcf,text/vcard,text/x-vcard" multiple hidden aria-label="Contact files" onChange={(e) => { importFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />

      {importing && (
        <section className="panel stack" aria-label="Import contacts">
          <h2>Bring in your contacts</h2>
          <p><strong>iPhone:</strong> open Contacts, tap <strong>Lists</strong>, press and hold a list, tap <strong>Export</strong> and save it to Files.</p>
          <p><strong>Android:</strong> open Contacts, find <strong>Export</strong> in its menu or settings, and save the .vcf file.</p>
          <div className="row-inline">
            <button className="btn btn--primary" onClick={() => fileInput.current?.click()}>Choose contact file</button>
            {picker && <button className="btn" onClick={pick}>Choose from this phone</button>}
          </div>
          <p className="small muted">The file is read on this device and encrypted before it is saved. Contact photos are left out.</p>
        </section>
      )}

      {people.length === 0 ? (
        !importing && (
          <div className="empty">
            <Users width={40} height={40} />
            <h3>Remember everyone who matters</h3>
            <p className="muted">Save birthdays, what you talked about, and who to catch up with. It is encrypted like the rest of your vault.</p>
          </div>
        )
      ) : (
        <>
          {due.length > 0 && (
            <section className="panel" aria-label="Catch up">
              <h2>Time to catch up</h2>
              <ul className="people">
                {due.slice(0, 10).map((p) => (
                  <li key={p.id} className="people__due">
                    {row(p, lastLine(p, today))}
                    <button className="btn" aria-label={`Caught up with ${p.title}`} onClick={() => {
                      const id = crypto.randomUUID();
                      patch(p.id, (x) => ({ moments: [...(x.moments ?? []), { id, kind: 'met', day: today, text: '' }], fields: { ...x.fields, later: '' } }));
                      toast.show(`Caught up with ${p.title}`, { label: 'Undo', run: () => patch(p.id, (x) => ({ moments: x.moments?.filter((m) => m.id !== id) })) });
                    }}>Done</button>
                    <button className="btn btn--ghost" aria-label={`Remind me about ${p.title} in a week`} onClick={() => patch(p.id, (x) => ({ fields: { ...x.fields, later: addDays(today, 7) } }))}>Later</button>
                  </li>
                ))}
              </ul>
              {due.length > 10 && <p className="small muted">And {due.length - 10} more after these.</p>}
            </section>
          )}
          {birthdays.length > 0 && (
            <section className="panel" aria-label="Birthdays">
              <h2>Birthdays</h2>
              <ul className="people">{birthdays.map((p) => <li key={p.id}>{row(p, birthdayLine(p.fields.birthday, today))}</li>)}</ul>
            </section>
          )}
          {pairs.length > 0 && (
            <section className="panel stack" aria-label="Duplicates">
              <div className="health__row">
                <span>{pairs.length} possible {pairs.length === 1 ? 'duplicate' : 'duplicates'}</span>
                <button className="btn" onClick={() => setReviewing(!reviewing)}>{reviewing ? 'Close' : 'Review'}</button>
              </div>
              {reviewing && pairs.slice(0, 20).map(([a, b]) => (
                <div key={a.id + b.id} className="kv">
                  {[a, b].map((p) => <div key={p.id}><strong>{p.title}</strong> <span className="small muted">{[p.fields.phone, p.fields.email, p.fields.company].filter(Boolean).join(' · ')}</span></div>)}
                  <div className="row-inline"><button className="btn btn--primary" onClick={() => merge(a, b)}>Merge</button><button className="btn" onClick={() => keepBoth(a, b)}>Not the same person</button></div>
                </div>
              ))}
            </section>
          )}

          <div className="search"><Search /><input placeholder="Name, company, or something you noted" aria-label="Search people" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} /></div>
          {groups.length > 0 && (
            <div className="people__groups">
              {groups.map((g) => <button key={g} className={`chip ${group === g ? 'active' : ''}`} aria-pressed={group === g} onClick={() => { setGroup(group === g ? null : g); setLimit(PAGE); }}>{g}</button>)}
            </div>
          )}
          {group && inGroup.length > 0 && (
            <label className="field"><span>Keep in touch with everyone in {group}</span>
              <select value="" onChange={(e) => {
                const every = e.target.value;
                const before = new Map(inGroup.map((p) => [p.id, p.fields.every ?? '']));
                const set = (to: (id: string) => string) => onChange((all) => all.map((x) => (before.has(x.id) && isPerson(x) ? { ...x, fields: { ...x.fields, every: to(x.id) }, updatedAt: Math.max(Date.now(), x.updatedAt + 1) } : x)));
                set(() => every);
                toast.show(`${before.size} ${before.size === 1 ? 'person' : 'people'}: ${every.toLowerCase()}`, { label: 'Undo', run: () => set((id) => before.get(id)!) });
              }}>
                <option value="" disabled>Choose how often</option>
                {CADENCES.map((x) => <option key={x}>{x}</option>)}
              </select>
            </label>
          )}
          <section className="panel" aria-label="Everyone">
            <h2>{group ?? 'Everyone'} <span className="muted">{shown.length}</span></h2>
            {shown.length ? <ul className="people">{shown.slice(0, limit).map((p) => <li key={p.id}>{row(p, [p.fields.role, p.fields.company].filter(Boolean).join(', ') || p.fields.phone || p.fields.email || lastLine(p, today))}</li>)}</ul> : <p className="muted">No one matches.</p>}
            {shown.length > limit && <button className="btn" onClick={() => setLimit(limit + 200)}>Show more</button>}
          </section>
        </>
      )}
    </div>
  );
}
