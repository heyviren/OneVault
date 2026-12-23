import { useEffect, useMemo, useState } from 'react';
import { isOverdue } from '../lib/assistant';
import { byDay, dayKey, monthDays, timeKey, weekStart } from '../lib/calendar';
import { birthdaysOn, type PersonEntry } from '../lib/people';
import { pushOn } from '../lib/push';
import type { SharedList } from '../lib/useAssistantItems';
import { Back, Plus } from './Icons';
import { ItemForm, blankItem } from './ItemForm';
import { ItemRow } from './ItemRow';

/** The next full hour, so a reminder added today is not already late. */
const nextHour = () => {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0);
  return timeKey(d);
};

export function CalendarPanel({ list, people, email, onOpenPerson, onOpenSettings }: { list: SharedList; people: PersonEntry[]; onOpenPerson: (id: string) => void; email: string; onOpenSettings: () => void }) {
  const today = dayKey(new Date());
  const { reload } = list;
  useEffect(() => { reload(); }, [reload]);
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  // Changing the key replays the slide in the direction of travel.
  const [slide, setSlide] = useState({ n: 0, by: 0 });
  const [adding, setAdding] = useState(false);
  const firstDay = useMemo(() => weekStart(), []);
  const days = useMemo(() => byDay(list.items ?? []), [list.items]);
  const cells = monthDays(month.getFullYear(), month.getMonth(), firstDay);
  const withBirthday = useMemo(() => people.filter((p) => p.fields.birthday), [people]);
  const undated = (list.items ?? []).filter((i) => i.kind === 'reminder' && !i.due_at && !i.deleted_at && !i.done);
  const late = (list.items ?? []).filter((i) => isOverdue(i) && dayKey(new Date(i.due_at!)) !== selected);
  const onDay = days.get(selected) ?? [];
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
      <header className="calendar__head">
        <h1>{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h1>
        <button className="btn" onClick={() => select(new Date())}>Today</button>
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
          return (
            <button
              key={key}
              className={`calendar__day ${d.getMonth() !== month.getMonth() ? 'outside' : ''} ${key === today ? 'today' : ''} ${key === selected ? 'selected' : ''}`}
              aria-pressed={key === selected}
              aria-current={key === today ? 'date' : undefined}
              aria-label={`${d.toLocaleDateString(undefined, { dateStyle: 'full' })}${items.length ? `, ${items.length} reminder${items.length > 1 ? 's' : ''}` : ''}${birthdays.map((p) => `, ${p.title}'s birthday`).join('')}`}
              onClick={() => select(d)}
            >
              <span className="calendar__number">{d.getDate()}</span>
              <span className="calendar__titles" aria-hidden="true">
                {birthdays.slice(0, 1).map((p) => <span key={p.id} className="birthday">🎂 {p.title}</span>)}
                {open.slice(0, 2).map((i) => <span key={i.id} className={isOverdue(i) ? 'late' : ''}>{i.title}</span>)}
                {open.length > 2 && <em>+{open.length - 2}</em>}
              </span>
              <span className="calendar__dots" aria-hidden="true">{birthdays.length > 0 && <i className="birthday" />}{items.slice(0, 3).map((i) => <i key={i.id} className={i.done ? 'done' : isOverdue(i) ? 'late' : ''} />)}</span>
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
        {onDay.length > 0 ? <div>{onDay.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</div> : !adding && <p className="muted">Nothing on this day.</p>}
        {!pushOn(email) && <p className="small muted">Notifications are off on this device. <button className="link" onClick={onOpenSettings}>Turn on in Settings</button></p>}
      </section>

      {late.length > 0 && <section className="panel" aria-label="Overdue"><h2>Overdue</h2>{late.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</section>}
      {undated.length > 0 && <section className="panel" aria-label="No date"><h2>No date</h2>{undated.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</section>}
    </div>
  );
}
