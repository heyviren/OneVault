import { useEffect, useMemo, useState } from 'react';
import { isOverdue } from '../lib/assistant';
import { byDay, dayKey, monthDays, weekStart } from '../lib/calendar';
import { keyDates, keyDatesOn, repeatsOn } from '../lib/dates';
import { birthdaysOn, type PersonEntry } from '../lib/people';
import { pushOn } from '../lib/push';
import type { SharedList } from '../lib/useAssistantItems';
import { Back, Plus } from './Icons';
import { ItemForm, blankItem, nextHour } from './ItemForm';
import { ItemRow } from './ItemRow';
import { DaySwitch, type HomePage } from './DaySwitch';
import { KeyDateRow } from './TodayPanel';
import type { Entry } from '../lib/types';

export function CalendarPanel({ list, entries, people, email, onOpenEntry, onGo, onOpenPerson, onOpenSettings, startDay }: { startDay?: string | null; list: SharedList; entries: Entry[]; onOpenEntry: (id: string) => void; onGo: (p: HomePage) => void; people: PersonEntry[]; onOpenPerson: (id: string) => void; email: string; onOpenSettings: () => void }) {
  const today = dayKey(new Date());
  const { reload } = list;
  useEffect(() => { reload(); }, [reload]);
  const [selected, setSelected] = useState(startDay ?? today);
  const [month, setMonth] = useState(() => { const d = new Date(`${selected}T12:00`); return new Date(d.getFullYear(), d.getMonth(), 1); });
  // Changing the key replays the slide in the direction of travel.
  const [slide, setSlide] = useState({ n: 0, by: 0 });
  const [adding, setAdding] = useState(false);
  const firstDay = useMemo(() => weekStart(), []);
  const days = useMemo(() => byDay(list.items ?? []), [list.items]);
  const cells = monthDays(month.getFullYear(), month.getMonth(), firstDay);
  const withBirthday = useMemo(() => people.filter((p) => p.fields.birthday), [people]);
  const dates = useMemo(() => keyDates(entries), [entries]);
  const repeating = useMemo(() => (list.items ?? []).filter((i) => i.repeat && !i.deleted_at), [list.items]);
  const undated = (list.items ?? []).filter((i) => i.kind === 'reminder' && !i.due_at && !i.deleted_at && !i.done);
  const late = (list.items ?? []).filter((i) => isOverdue(i) && dayKey(new Date(i.due_at!)) !== selected);
  const onDay = days.get(selected) ?? [];
  const again = repeating.filter((i) => repeatsOn(i, selected));
  const datesOnDay = keyDatesOn(dates, selected);
  const selectedDate = new Date(`${selected}T12:00`);

  const select = (d: Date) => {
    setSelected(dayKey(d));
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setAdding(false);
  };
  const move = (by: number) => {
    setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1));
    setSlide({ n: slide.n + 1, by });
  };

  return (
    <div className="page__inner">
      <DaySwitch page="calendar" onGo={onGo} />
      <header className="calendar__head">
        <h1>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h1>
        <button className="btn" onClick={() => select(new Date())}>This month</button>
        <button className="icon-btn" aria-label="Previous month" onClick={() => move(-1)}><Back /></button>
        <button className="icon-btn calendar__next" aria-label="Next month" onClick={() => move(1)}><Back /></button>
      </header>
      {list.error && <p className="error" role="alert">{list.error}</p>}

      <div key={slide.n} className={`panel calendar ${slide.by > 0 ? 'calendar--next' : slide.by < 0 ? 'calendar--prev' : ''}`}>
        {cells.slice(0, 7).map((d) => <div key={d.getDay()} className="calendar__weekday">{d.toLocaleDateString(undefined, { weekday: 'short' })}</div>)}
        {cells.map((d) => {
          const key = dayKey(d);
          const items = days.get(key) ?? [];
          const open = items.filter((i) => !i.done);
          const birthdays = birthdaysOn(withBirthday, key);
          const next = repeating.filter((i) => repeatsOn(i, key));
          const renewing = keyDatesOn(dates, key);
          const reminders = items.length + next.length;
          return (
            <button
              key={key}
              className={`calendar__day ${d.getMonth() !== month.getMonth() ? 'outside' : ''} ${key === today ? 'today' : ''} ${key === selected ? 'selected' : ''}`}
              aria-pressed={key === selected}
              aria-current={key === today ? 'date' : undefined}
              aria-label={`${d.toLocaleDateString(undefined, { dateStyle: 'full' })}${reminders ? `, ${reminders} reminder${reminders > 1 ? 's' : ''}` : ''}${renewing.map((r) => `, ${r.entry.title} ${r.what.toLowerCase()}`).join('')}${birthdays.map((p) => `, ${p.title}'s birthday`).join('')}`}
              onClick={() => select(d)}
            >
              <span className="calendar__number">{d.getDate()}</span>
              <span className="calendar__titles" aria-hidden="true">
                {birthdays.slice(0, 1).map((p) => <span key={p.id} className="birthday">🎂 {p.title}</span>)}
                {open.slice(0, 2).map((i) => <span key={i.id} className={isOverdue(i) ? 'late' : ''}>{i.title}</span>)}
                {next.slice(0, Math.max(0, 2 - open.length)).map((i) => <span key={i.id} className="again">{i.title}</span>)}
                {renewing.slice(0, 1).map((r) => <span key={r.entry.id} className="renewal">{r.entry.title}</span>)}
                {open.length + next.length > 2 && <em>+{open.length + next.length - 2}</em>}
              </span>
              <span className="calendar__dots" aria-hidden="true">{birthdays.length > 0 && <i className="birthday" />}{renewing.length > 0 && <i className="renewal" />}{next.length > 0 && <i className="again" />}{items.slice(0, 3).map((i) => <i key={i.id} className={i.done ? 'done' : isOverdue(i) ? 'late' : ''} />)}</span>
            </button>
          );
        })}
      </div>

      <section className="panel stack" aria-label="Selected day">
        <div className="health__row">
          <h2>{selectedDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          {!adding && <button className="btn btn--primary" onClick={() => setAdding(true)}><Plus /> Add reminder</button>}
        </div>
        {adding && (
          <>
            <ItemForm
              key={selected}
              isNew
              initial={blankItem(selected, selected === today ? nextHour() : '09:00')}
              links={list.links}
              onCancel={() => setAdding(false)}
              onSave={async (d) => {
                const saved = await list.change(() => list.cloud.addAssistantItem(d));
                if (saved) {
                  if (d.due_at) select(new Date(d.due_at));
                  setAdding(false);
                }
                return saved;
              }}
            />
            <p className="small muted">Reminders are not end-to-end encrypted, so keep passwords out of them.</p>
          </>
        )}
        {birthdaysOn(withBirthday, selected).map((p) => <p key={p.id}>🎂 <button className="link" onClick={() => onOpenPerson(p.id)}>{p.title}</button>'s birthday</p>)}
        {datesOnDay.length > 0 && <ul className="people">{datesOnDay.map((d) => <li key={d.entry.id + d.what}><KeyDateRow date={{ ...d, day: selected }} today={today} onOpen={onOpenEntry} /></li>)}</ul>}
        {again.map((i) => <p key={i.id} className="muted">{i.title}, {new Date(i.due_at!).toLocaleTimeString(undefined, { timeStyle: 'short' })} <span className="small">(repeats)</span></p>)}
        {onDay.length > 0 ? <div>{onDay.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</div> : !adding && !again.length && !datesOnDay.length && <p className="muted">Nothing on this day.</p>}
        {!pushOn(email) && <p className="small muted">Notifications are off on this device. <button className="link" onClick={onOpenSettings}>Turn on in Settings</button></p>}
      </section>

      {late.length > 0 && <section className="panel" aria-label="Overdue"><h2>Overdue</h2>{late.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</section>}
      {undated.length > 0 && <section className="panel" aria-label="No date"><h2>No date</h2>{undated.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</section>}
    </div>
  );
}
