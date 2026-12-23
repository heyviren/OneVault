import { useEffect, useMemo, useState } from 'react';
import { isOverdue } from '../lib/assistant';
import { dayKey } from '../lib/calendar';
import { keyDates, keyDatesBetween, type KeyDate } from '../lib/dates';
import { addDays, birthdaysOn, catchUpDay, daysBetween, type PersonEntry } from '../lib/people';
import type { Entry } from '../lib/types';
import type { SharedList } from '../lib/useAssistantItems';
import { Avatar } from './Avatar';
import { Plus } from './Icons';
import { blankItem, ItemForm, nextHour } from './ItemForm';
import { ItemRow } from './ItemRow';
import { birthdayLine, lastLine, showDay } from './PersonCard';
import { typeIcon } from './typeMeta';
import { useNow, Widgets, type WidgetActions } from './Widgets';
import type { Health } from '../lib/health';
import type { Widget } from '../lib/types';

export function DaySwitch({ page, onGo }: { page: 'today' | 'calendar'; onGo: (p: 'today' | 'calendar') => void }) {
  return (
    <div className="segments day-switch">
      <button className={page === 'today' ? 'active' : ''} aria-pressed={page === 'today'} onClick={() => onGo('today')}>Today</button>
      <button className={page === 'calendar' ? 'active' : ''} aria-pressed={page === 'calendar'} onClick={() => onGo('calendar')}>Month</button>
    </div>
  );
}

const soon = (day: string, today: string) => {
  const n = daysBetween(today, day);
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 7 ? `on ${showDay(day, { weekday: 'long' })}` : `on ${showDay(day)}`;
};

export function KeyDateRow({ date, today, onOpen }: { date: KeyDate; today: string; onOpen: (id: string) => void }) {
  const { entry } = date;
  const Icon = typeIcon(entry);
  const price = entry.type === 'record' && entry.kind === 'subscription' ? entry.fields.price : '';
  return (
    <button className="item" onClick={() => onOpen(entry.id)}>
      <span className={`avatar avatar--${entry.type}`}><Icon /></span>
      <span className="item__text">
        <span className="item__title">{entry.title}</span>
        <span className="item__sub">{[price, date.day < today ? `${date.what} ${showDay(date.day)}` : `${date.what} ${soon(date.day, today)}`].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  );
}

interface Props extends WidgetActions {
  clipboardClearSeconds: number;
  widgets: Widget[] | undefined;
  onSaveWidgets: (w: Widget[]) => void;
  health: Health;
  no2fa: Set<string>;
  breached: Set<string> | null;
  entries: Entry[];
  people: PersonEntry[];
  list: SharedList;
  onGo: (p: 'today' | 'calendar') => void;
}

export function TodayPanel({ entries, people, list, onGo, clipboardClearSeconds, widgets, onSaveWidgets, health, no2fa, breached, ...actions }: Props) {
  const { onOpenPerson, onOpenEntry } = actions;
  const today = dayKey(new Date(useNow(20_000)));
  const week = addDays(today, 7);
  const { reload } = list;
  useEffect(() => { reload(); }, [reload]);
  const [adding, setAdding] = useState(false);

  const dated = (list.items ?? []).filter((i) => i.due_at && !i.done && !i.deleted_at).sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!));
  const dayOf = (i: (typeof dated)[number]) => dayKey(new Date(i.due_at!));
  const now = dated.filter((i) => isOverdue(i) || dayOf(i) === today);
  const later = dated.filter((i) => dayOf(i) > today && dayOf(i) <= week);
  const birthdays = useMemo(() => Array.from({ length: 8 }, (_, n) => birthdaysOn(people, addDays(today, n))).flat(), [people, today]);
  const due = useMemo(() => people.filter((p) => (catchUpDay(p) ?? '9') <= today).sort((a, b) => catchUpDay(a)!.localeCompare(catchUpDay(b)!)), [people, today]);
  const renewals = useMemo(() => keyDatesBetween(keyDates(entries), today, addDays(today, 30)), [entries, today]);

  const person = (p: PersonEntry, line: string) => (
    <li key={p.id}>
      <button className="item" onClick={() => onOpenPerson(p.id)}>
        <Avatar email={p.title} />
        <span className="item__text"><span className="item__title">{p.title}</span><span className="item__sub">{line}</span></span>
      </button>
    </li>
  );

  return (
    <div className="page__inner">
      <DaySwitch page="today" onGo={onGo} />
      <header className="calendar__head">
        <h1>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
      </header>
      {list.error && <p className="error" role="alert">{list.error}</p>}

      <Widgets clipboardClearSeconds={clipboardClearSeconds} saved={widgets} onSave={onSaveWidgets} entries={entries} people={people} list={list} health={health} no2fa={no2fa} breached={breached} {...actions} />

      <section id="reminders" className="panel stack" aria-label="Reminders today">
        <div className="health__row">
          <h2>Reminders</h2>
          {!adding && <button className="btn btn--primary" onClick={() => setAdding(true)}><Plus /> Add reminder</button>}
        </div>
        {adding && (
          <>
            <ItemForm isNew initial={blankItem(today, nextHour())} links={list.links} onCancel={() => setAdding(false)}
              onSave={async (d) => {
                const saved = await list.change(() => list.cloud.addAssistantItem(d));
                if (saved) setAdding(false);
                return saved;
              }} />
            <p className="small muted">Reminders are not end-to-end encrypted, so keep passwords out of them.</p>
          </>
        )}
        {now.length > 0 ? <div>{now.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</div> : !adding && <p className="muted">{list.items ? 'Nothing left for today.' : 'Loading…'}</p>}
      </section>

      {birthdays.length > 0 && <section className="panel" aria-label="Birthdays"><h2>Birthdays</h2><ul className="people">{birthdays.map((p) => person(p, birthdayLine(p.fields.birthday, today)))}</ul></section>}
      {due.length > 0 && (
        <section className="panel" aria-label="Catch up">
          <h2>Time to catch up</h2>
          <ul className="people">{due.slice(0, 5).map((p) => person(p, lastLine(p, today)))}</ul>
          {due.length > 5 && <p className="small muted">And {due.length - 5} more on the People page.</p>}
        </section>
      )}
      {renewals.length > 0 && <section className="panel" aria-label="Renewals"><h2>Renewals in the next 30 days</h2><ul className="people">{renewals.map((d) => <li key={d.entry.id + d.what}><KeyDateRow date={d} today={today} onOpen={onOpenEntry} /></li>)}</ul></section>}
      {later.length > 0 && <section className="panel" aria-label="This week"><h2>Next 7 days</h2>{later.map((i) => <ItemRow key={i.id} item={i} list={list} />)}</section>}
    </div>
  );
}
