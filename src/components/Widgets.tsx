import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isOverdue } from '../lib/assistant';
import { dayKey } from '../lib/calendar';
import { copySecret } from '../lib/clipboard';
import { keyDates, keyDatesBetween, keyDatesOn, repeatsOn } from '../lib/dates';
import { liveExpenses, mainCurrency, money, monthOf, monthReport } from '../lib/expenses';
import { Meter } from './ExpensesPanel';
import { securityScore, type Health } from '../lib/health';
import { DEFAULT_GENERATOR, generatePassword } from '../lib/password';
import { addDays, birthdaysOn, daysBetween, type PersonEntry } from '../lib/people';
import { parseTotp, totpCode } from '../lib/totp';
import type { Entry, LoginEntry, MoneySettings, NoteEntry, Widget } from '../lib/types';
import type { SharedList } from '../lib/useAssistantItems';
import { canResize, codeLogins, countdown, moveWidget, newestChecklist, nextBirthdays, openReminders, smartCards, toCatchUp, WIDGETS, widgetLayout, type SmartCard, type WidgetId } from '../lib/widgets';
import { Back, Copy, Plus, Refresh } from './Icons';
import { ScoreRing } from './ScoreRing';
import { birthdayLine, showDay } from './PersonCard';
import { useToast } from './Toast';
import { typeIcon } from './typeMeta';

export interface WidgetActions {
  onOpenEntry: (id: string) => void;
  onOpenPerson: (id: string) => void;
  onOpenDay: (day: string) => void;
  onOpenPage: (p: 'today' | 'health' | 'people' | 'codes' | 'generator' | 'expenses') => void;
  onTickLine: (note: NoteEntry, line: number) => void;
}
interface Props extends WidgetActions {
  clipboardClearSeconds: number;
  saved: Widget[] | undefined;
  money: MoneySettings | undefined;
  onSave: (w: Widget[]) => void;
  entries: Entry[];
  people: PersonEntry[];
  list: SharedList;
  health: Health;
  no2fa: Set<string>;
  breached: Set<string> | null;
}

/** The time, again and again, and at once when the app comes back to the front. */
export function useNow(every: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, every);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [every]);
  return now;
}

const Empty = ({ children }: { children: ReactNode }) => <p className="widget__empty">{children}</p>;

function Smart({ cards, open }: { cards: SmartCard[]; open: (o: SmartCard['open']) => void }) {
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const show = (i: number) => track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const current = Math.min(at, cards.length - 1);
  return (
    <>
      <div className="stack-cards" ref={track} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {cards.map((c) => (
          <button key={c.key} className="stack-card" data-tone={c.tone} onClick={() => open(c.open)}>
            <span className="widget__label">{c.label}</span>
            <strong>{c.title}</strong>
            <span>{c.text}</span>
          </button>
        ))}
      </div>
      {cards.length > 1 && (
        <div className="stack-dots">
          {cards.map((c, i) => <button key={c.key} aria-label={`Card ${i + 1} of ${cards.length}: ${c.title}`} aria-current={i === current ? 'true' : undefined} onClick={() => show(i)} />)}
        </div>
      )}
    </>
  );
}

function Code({ login, clear }: { login: LoginEntry; clear: number }) {
  const config = useMemo(() => parseTotp(login.totp), [login.totp]);
  const now = useNow(1000);
  const toast = useToast();
  const [code, setCode] = useState('');
  const step = config ? Math.floor(now / 1000 / config.period) : 0;
  useEffect(() => {
    if (!config) return;
    let current = true;
    totpCode(config, step * config.period * 1000).then((c) => current && setCode(c));
    return () => { current = false; };
  }, [config, step]);
  if (!config) return null;
  const left = config.period - (Math.floor(now / 1000) % config.period);
  const half = Math.ceil(config.digits / 2);
  const copy = () => copySecret(code, clear).then(() => toast.show('Code copied'), () => toast.show('Clipboard access was blocked'));
  return (
    <button className="code-tile" onClick={copy} aria-label={`Copy the code for ${login.title}`}>
      <span className="code-tile__text"><span className="widget__line">{login.title}</span><strong className="mono">{code.slice(0, half)} {code.slice(half)}</strong></span>
      <svg className={`code-tile__time ${left <= 5 ? 'danger' : ''}`} viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="ring__track" /><circle cx="18" cy="18" r="15" className="ring__value" pathLength={100} strokeDasharray={`${(left / config.period) * 100} 100`} />
        <text x="18" y="18">{left}</text>
      </svg>
    </button>
  );
}

function NewPassword({ clear }: { clear: number }) {
  const [value, setValue] = useState(() => generatePassword(DEFAULT_GENERATOR));
  const toast = useToast();
  return (
    <div className="widget__password">
      <output className="mono">{value}</output>
      <div>
        <button className="icon-btn" aria-label="Another password" onClick={() => setValue(generatePassword(DEFAULT_GENERATOR))}><Refresh /></button>
        <button className="icon-btn" aria-label="Copy the new password" onClick={() => copySecret(value, clear).then(() => toast.show('Password copied'), () => toast.show('Clipboard access was blocked'))}><Copy /></button>
      </div>
    </div>
  );
}

/** Live tiles the user can add, remove, resize and put in order. The layout is part of the encrypted vault. */
export function Widgets({ clipboardClearSeconds, money: moneySettings, saved, onSave, entries, people, list, health, no2fa, breached, onOpenEntry, onOpenPerson, onOpenDay, onOpenPage, onTickLine }: Props) {
  const now = useNow(20_000);
  const today = dayKey(new Date(now));
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [dragged, setDragged] = useState<{ id: string; layout: Widget[] } | null>(null);
  const layout = widgetLayout(dragged?.layout ?? saved);
  const missing = (Object.keys(WIDGETS) as WidgetId[]).filter((id) => !layout.some((w) => w.id === id));

  const reminders = openReminders(list.items);
  const dates = useMemo(() => keyDates(entries), [entries]);
  const score = useMemo(() => securityScore(entries, health, no2fa, breached), [entries, health, no2fa, breached]);

  const spending = useMemo(() => {
    const all = liveExpenses(entries);
    const currency = mainCurrency(moneySettings, all);
    return { any: all.length > 0, currency, ...monthReport(all, monthOf(today), currency, moneySettings, today) };
  }, [entries, moneySettings, today]);

  const tick = async (id: string, repeat: boolean, due: string | null) => {
    if (await list.change(() => list.cloud.updateAssistantItem(id, { done: true }))) {
      toast.show(repeat ? 'Done. It will come back on its next date.' : 'Done', { label: 'Undo', run: () => { list.change(() => list.cloud.updateAssistantItem(id, repeat ? { due_at: due } : { done: false })); } });
    }
  };
  const openCard = (o: SmartCard['open']) => ('person' in o ? onOpenPerson(o.person) : 'entry' in o ? onOpenEntry(o.entry) : o.page === 'today' ? document.getElementById('reminders')?.scrollIntoView({ block: 'center' }) : onOpenPage(o.page));

  const body: Record<WidgetId, (wide: boolean) => ReactNode> = {
    smart: () => <Smart cards={smartCards({ items: list.items, entries, people, health, now, money: moneySettings })} open={openCard} />,
    next: (wide) => {
      const shown = reminders.slice(0, wide ? 3 : 1);
      if (!shown.length) return <Empty>{list.items ? 'No reminders coming up' : 'Loading…'}</Empty>;
      return shown.map((i) => (
        <div key={i.id} className="widget__row">
          <button className="widget__tick" aria-label={`Mark ${i.title} as done`} onClick={() => tick(i.id, !!i.repeat, i.due_at)} />
          <span className="widget__text"><strong className="widget__line">{i.title}</strong><span className={isOverdue(i, now) ? 'danger' : ''}>{countdown(i.due_at!, now)}</span></span>
        </div>
      ));
    },
    week: () => (
      <div className="widget__week">
        {Array.from({ length: 7 }, (_, n) => addDays(today, n)).map((day) => {
          const count = reminders.filter((i) => dayKey(new Date(i.due_at!)) === day || repeatsOn(i, day)).length + birthdaysOn(people, day).length + keyDatesOn(dates, day).length;
          return (
            <button key={day} className={day === today ? 'today' : ''} aria-label={`${showDay(day, { dateStyle: 'full' })}, ${count ? `${count} planned` : 'nothing planned'}`} onClick={() => onOpenDay(day)}>
              <span>{showDay(day, { weekday: 'narrow' })}</span><strong>{Number(day.slice(8))}</strong><i className={count ? 'on' : ''} />
            </button>
          );
        })}
      </div>
    ),
    codes: (wide) => {
      const logins = codeLogins(entries).filter((l) => parseTotp(l.totp));
      return logins.length ? logins.slice(0, wide ? 3 : 1).map((l) => <Code key={l.id} login={l} clear={clipboardClearSeconds} />) : <Empty>No two-factor codes saved</Empty>;
    },
    score: (wide) => (score === null ? <Empty>Save a password to get a score</Empty> : (
      <button className="widget__score score" data-level={score >= 80 ? 'good' : score >= 50 ? 'fair' : 'poor'} aria-label="Open security check" onClick={() => onOpenPage('health')}>
        <ScoreRing value={score} />
        {wide && <span className="widget__facts"><span><strong>{health.weak.size}</strong> weak</span><span><strong>{health.reused.size}</strong> reused</span><span><strong>{health.old.size}</strong> old</span></span>}
      </button>
    )),
    spending: (wide) => {
      const { any, currency, spent, budget, categories } = spending;
      if (!any) return <button className="widget__empty" onClick={() => onOpenPage('expenses')}>Add your first expense</button>;
      const top = categories.filter((c) => c.spent > 0).slice(0, 3);
      return (
        <button className="widget__money" onClick={() => onOpenPage('expenses')}>
          <span className="widget__text">
            <strong className="widget__sum">{money(spent, currency, true)}</strong>
            {budget > 0 && <Meter value={spent} max={budget} />}
            <span className={budget && spent > budget ? 'danger' : ''}>{budget ? (spent > budget ? `${money(spent - budget, currency, true)} over budget` : `${money(budget - spent, currency, true)} left`) : 'spent this month'}</span>
          </span>
          {wide && top.length > 0 && <span className="widget__top">{top.map((c) => <span key={c.name} className="money__line"><span className="widget__line">{c.name}</span><strong>{money(c.spent, currency, true)}</strong></span>)}</span>}
        </button>
      );
    },
    renewals: (wide) => {
      const next = keyDatesBetween(dates, today, addDays(today, 366)).slice(0, wide ? 3 : 1);
      if (!next.length) return <Empty>Nothing to renew</Empty>;
      return next.map((d) => {
        const n = daysBetween(today, d.day);
        return (
          <button key={d.entry.id + d.what} className="widget__row" onClick={() => onOpenEntry(d.entry.id)}>
            <span className="widget__count"><strong>{n}</strong>{n === 1 ? 'day' : 'days'}</span>
            <span className="widget__text"><strong className="widget__line">{d.entry.title}</strong><span>{d.what} {showDay(d.day, { day: 'numeric', month: 'short' })}</span></span>
          </button>
        );
      });
    },
    people: (wide) => {
      const due = toCatchUp(people, today);
      const rows = [
        ...nextBirthdays(people, today).filter((b) => b.day <= addDays(today, 7)).map((b) => ({ p: b.person, text: birthdayLine(b.person.fields.birthday, today) })),
        ...due.map((p) => ({ p, text: 'Time to catch up' })),
        ...nextBirthdays(people, today).filter((b) => b.day > addDays(today, 7)).map((b) => ({ p: b.person, text: birthdayLine(b.person.fields.birthday, today) })),
      ].filter((r, i, all) => all.findIndex((x) => x.p.id === r.p.id) === i).slice(0, wide ? 3 : 1);
      if (!rows.length) return <Empty>{people.length ? 'No birthdays or catch-ups' : 'No people saved yet'}</Empty>;
      return rows.map(({ p, text }) => (
        <button key={p.id} className="widget__row" onClick={() => onOpenPerson(p.id)}><span className="widget__text"><strong className="widget__line">{p.title}</strong><span>{text}</span></span></button>
      ));
    },
    todo: (wide) => {
      const found = newestChecklist(entries);
      if (!found) return <Empty>No open checklists</Empty>;
      return (
        <>
          <button className="widget__title widget__line" onClick={() => onOpenEntry(found.note.id)}>{found.note.title || 'Untitled'} · {found.open.length} left</button>
          {found.open.slice(0, wide ? 3 : 2).map((l) => (
            <div key={l.line} className="widget__row"><button className="widget__tick" aria-label={`Tick ${l.text}`} onClick={() => onTickLine(found.note, l.line)} /><span className="widget__line">{l.text}</span></div>
          ))}
        </>
      );
    },
    favorites: (wide) => {
      const stars = entries.filter((e) => e.favorite && !e.deletedAt && !e.archivedAt).sort((a, b) => a.title.localeCompare(b.title)).slice(0, wide ? 8 : 4);
      if (!stars.length) return <Empty>Star an item to see it here</Empty>;
      return (
        <div className="widget__apps">
          {stars.map((e) => {
            const Icon = typeIcon(e);
            return <button key={e.id} aria-label={`Open ${e.title}`} onClick={() => (e.type === 'record' && e.kind === 'person' ? onOpenPerson : onOpenEntry)(e.id)}><span className={`avatar avatar--${e.type}`}><Icon /></span><span className="widget__line">{e.title}</span></button>;
          })}
        </div>
      );
    },
    password: () => <NewPassword clear={clipboardClearSeconds} />,
  };

  const startDrag = (id: string) => {
    let order: Widget[] = layout;
    let over = id;
    setDragged({ id, layout: order });
    const onMove = (e: PointerEvent) => {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-widget]')?.dataset.widget ?? over;
      if (target === over) return;
      over = target;
      if (target === id) return;
      order = moveWidget(order, id, order.findIndex((w) => w.id === target));
      setDragged({ id, layout: order });
    };
    const stop = (e: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      setDragged(null);
      if (e.type === 'pointerup' && order !== layout) onSave(order);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  return (
    <section aria-label="Widgets" className="widgets-area">
      {(layout.length > 0 || editing) && (
        <div className={`widgets ${editing ? 'widgets--editing' : ''}`}>
          {layout.map((w, i) => {
            const { name } = WIDGETS[w.id];
            return (
              <article key={w.id} data-widget={w.id} aria-label={name} className={`widget widget--${w.id} ${w.wide ? 'widget--wide' : ''} ${dragged?.id === w.id ? 'widget--dragged' : ''}`}>
                {(editing || w.id !== 'smart') && <h3 className="widget__label">{name}</h3>}
                <div className="widget__body" inert={editing}>{body[w.id](w.wide)}</div>
                {editing && (
                  <div className="widget__tools">
                    <button className="widget__remove" aria-label={`Remove ${name}`} onClick={() => onSave(layout.filter((x) => x.id !== w.id))}>−</button>
                    {canResize(w.id) && <button aria-label={`Make ${name} ${w.wide ? 'smaller' : 'wider'}`} onClick={() => onSave(layout.map((x) => (x.id === w.id ? { ...x, wide: !x.wide } : x)))}>{w.wide ? 'Small' : 'Wide'}</button>}
                    <div>
                      <button aria-label={`Move ${name} earlier`} disabled={i === 0} onClick={() => onSave(moveWidget(layout, w.id, i - 1))}><Back /></button>
                      <span className="widget__grip" aria-hidden="true" onPointerDown={(e) => { e.preventDefault(); startDrag(w.id); }}>⠿</span>
                      <button className="calendar__next" aria-label={`Move ${name} later`} disabled={i === layout.length - 1} onClick={() => onSave(moveWidget(layout, w.id, i + 1))}><Back /></button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      {editing && missing.length > 0 && (
        <div className="panel widget-gallery">
          <h2>Add widgets</h2>
          {missing.map((id) => (
            <div key={id} className="kv health__row">
              <div><strong>{WIDGETS[id].name}</strong><div className="muted small">{WIDGETS[id].about}</div></div>
              <button className="btn" aria-label={`Add ${WIDGETS[id].name}`} onClick={() => onSave([...layout, { id, wide: !canResize(id) }])}><Plus /> Add</button>
            </div>
          ))}
        </div>
      )}
      <button className={`btn widgets__edit ${editing ? 'btn--primary' : ''}`} onClick={() => setEditing(!editing)}>{editing ? 'Done' : layout.length ? 'Edit widgets' : 'Add widgets'}</button>
    </section>
  );
}
