import { isOverdue, type AssistantItem } from './assistant';
import { dayKey } from './calendar';
import { keyDates, keyDatesBetween } from './dates';
import { parseNoteLines } from './entries';
import type { Health } from './health';
import { plainText } from './markdown';
import { addDays, birthdaysOn, catchUpDay, daysBetween, nextBirthday, type PersonEntry } from './people';
import { liveExpenses, money, monthOf, monthReport, possibleRepeats, mainCurrency } from './expenses';
import type { Entry, LoginEntry, MoneySettings, NoteEntry, Widget } from './types';

export const WIDGETS = {
  smart: { name: 'Smart stack', about: 'Shows what matters most right now. Swipe for the rest.' },
  next: { name: 'Up next', about: 'Counts down to your next reminder. Tick it off here.' },
  week: { name: 'Week', about: 'The next 7 days. Tap a day to open it.' },
  codes: { name: 'Codes', about: 'Live two-factor codes. Favorite logins come first.' },
  score: { name: 'Security score', about: 'How safe your passwords are.' },
  spending: { name: 'Spending', about: 'This month so far, and what is left of your budget.' },
  renewals: { name: 'Renewals', about: 'What renews or expires next.' },
  people: { name: 'People', about: 'Birthdays and who to catch up with.' },
  todo: { name: 'To do', about: 'Tick off your newest checklist note.' },
  favorites: { name: 'Favorites', about: 'Open starred items with one tap.' },
  password: { name: 'New password', about: 'A strong password, ready to copy.' },
} as const;
export type WidgetId = keyof typeof WIDGETS;

/** These need the full width to make sense. */
const ALWAYS_WIDE = new Set<WidgetId>(['smart', 'week']);
export const canResize = (id: WidgetId) => !ALWAYS_WIDE.has(id);

export const DEFAULT_WIDGETS: Widget[] = [
  { id: 'smart', wide: true }, { id: 'next', wide: false }, { id: 'score', wide: false }, { id: 'renewals', wide: false }, { id: 'people', wide: false },
];

/** The saved layout without repeats or widgets this version does not know. */
export function widgetLayout(saved: Widget[] | undefined): (Widget & { id: WidgetId })[] {
  const seen = new Set<string>();
  return (Array.isArray(saved) ? saved : DEFAULT_WIDGETS).flatMap((w) => {
    if (!w || !Object.hasOwn(WIDGETS, w.id) || seen.has(w.id)) return [];
    seen.add(w.id);
    const id = w.id as WidgetId;
    return [{ id, wide: ALWAYS_WIDE.has(id) || !!w.wide }];
  });
}

/** Put one widget where another is now. */
export function moveWidget<T extends { id: string }>(list: T[], id: string, to: number): T[] {
  const from = list.findIndex((w) => w.id === id);
  if (from < 0 || to < 0 || to >= list.length || from === to) return list;
  const next = list.filter((w) => w.id !== id);
  next.splice(to, 0, list[from]);
  return next;
}

/** "in 2 h 5 min", "in 3 days", "12 min late". */
export function countdown(iso: string, now: number): string {
  const away = Date.parse(iso) - now;
  const late = away <= 0;
  const min = late ? Math.floor(-away / 60_000) : Math.ceil(away / 60_000);
  const h = Math.floor(min / 60);
  const days = Math.abs(daysBetween(dayKey(new Date(now)), dayKey(new Date(iso))));
  const text = min < 60 ? `${min} min` : h < 24 ? `${h} h${min % 60 && h < 10 ? ` ${min % 60} min` : ''}` : `${days} ${days === 1 ? 'day' : 'days'}`;
  return late ? (min < 1 ? 'Now' : `${text} late`) : `in ${text}`;
}

/** Reminders with a time, soonest first. */
export const openReminders = (items: AssistantItem[] | null) =>
  (items ?? []).filter((i) => i.kind === 'reminder' && i.due_at && !i.done && !i.deleted_at).sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!));

const live = (e: Entry) => !e.deletedAt && !e.archivedAt;
const starredFirst = (a: Entry, b: Entry) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title);
export const codeLogins = (entries: Entry[]) => entries.filter((e): e is LoginEntry => e.type === 'login' && !!e.totp && live(e)).sort(starredFirst);

export interface OpenLine {
  text: string;
  line: number;
}
/** The checklist changed last that still has something to do. Hidden notes stay hidden. */
export function newestChecklist(entries: Entry[]): { note: NoteEntry; open: OpenLine[] } | null {
  const notes = entries.filter((e): e is NoteEntry => e.type === 'note' && !e.concealed && live(e)).sort((a, b) => b.updatedAt - a.updatedAt);
  for (const note of notes) {
    const open = parseNoteLines(note.notes).flatMap((l, line) => (l.checked === false && l.text.trim() ? [{ text: note.rich ? plainText(l.text) : l.text, line }] : []));
    if (open.length) return { note, open };
  }
  return null;
}

export const nextBirthdays = (people: PersonEntry[], today: string) =>
  people.flatMap((p) => { const b = nextBirthday(p.fields.birthday, today); return b ? [{ person: p, day: b.day }] : []; }).sort((a, b) => a.day.localeCompare(b.day));

export const toCatchUp = (people: PersonEntry[], today: string) =>
  people.filter((p) => (catchUpDay(p) ?? '9') <= today).sort((a, b) => catchUpDay(a)!.localeCompare(catchUpDay(b)!));

export interface SmartCard {
  key: string;
  label: string;
  title: string;
  text: string;
  tone?: 'bad' | 'good';
  open: { person: string } | { entry: string } | { page: 'today' | 'health' | 'people' | 'expenses' };
}

const inDays = (n: number) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`);

/** What deserves attention now, most urgent first. */
export function smartCards({ items, entries, people, health, now, money: moneySettings }: { money?: MoneySettings; items: AssistantItem[] | null; entries: Entry[]; people: PersonEntry[]; health: Health; now: number }): SmartCard[] {
  const today = dayKey(new Date(now));
  const reminders = openReminders(items);
  const late = reminders.filter((i) => isOverdue(i, now));
  const next = reminders.find((i) => !isOverdue(i, now) && dayKey(new Date(i.due_at!)) <= addDays(today, 1));
  const renewals = keyDatesBetween(keyDates(entries), today, addDays(today, 30));
  const due = toCatchUp(people, today);
  const unsafe = new Set([...health.weak, ...health.reused]).size;
  const cards: SmartCard[] = [];
  const renewal = (r: (typeof renewals)[number]) =>
    cards.push({ key: `r${r.entry.id}${r.what}`, label: r.what, title: r.entry.title, text: inDays(daysBetween(today, r.day)), open: { entry: r.entry.id } });

  if (late.length) cards.push({ key: 'late', label: late.length > 1 ? `${late.length} reminders late` : 'Reminder', title: late[0].title, text: countdown(late[0].due_at!, now), tone: 'bad', open: { page: 'today' } });
  for (const p of birthdaysOn(people, today).slice(0, 2)) cards.push({ key: `b${p.id}`, label: 'Birthday today', title: p.title, text: 'Say happy birthday', tone: 'good', open: { person: p.id } });
  if (next) cards.push({ key: 'next', label: 'Up next', title: next.title, text: countdown(next.due_at!, now), open: { page: 'today' } });
  renewals.filter((r) => r.day <= addDays(today, 3)).slice(0, 2).forEach(renewal);
  const expenses = liveExpenses(entries);
  if (expenses.length) {
    const currency = mainCurrency(moneySettings, expenses);
    const month = monthReport(expenses, monthOf(today), currency, moneySettings, today);
    const over = month.budget > 0 && month.spent > month.budget;
    const worst = month.categories.filter((c) => c.budget > 0 && c.spent > c.budget).sort((a, b) => b.spent - b.budget - (a.spent - a.budget))[0];
    if (over) cards.push({ key: 'budget', label: 'Over budget', title: `${money(month.spent - month.budget, currency)} over`, text: `Budget ${money(month.budget, currency)} this month`, tone: 'bad', open: { page: 'expenses' } });
    else if (worst) cards.push({ key: 'budget', label: 'Over budget', title: `${worst.name}: ${money(worst.spent - worst.budget, currency)} over`, text: `Budget ${money(worst.budget, currency)} this month`, tone: 'bad', open: { page: 'expenses' } });
    else if (month.budget > 0 && month.spent >= month.budget * 0.8) cards.push({ key: 'budget', label: 'Budget', title: `${money(month.budget - month.spent, currency)} left`, text: `For the next ${month.daysLeft} ${month.daysLeft === 1 ? 'day' : 'days'}`, open: { page: 'expenses' } });
    const twins = possibleRepeats(expenses).length;
    if (twins) cards.push({ key: 'twins', label: 'Expenses', title: `${twins} possible ${twins === 1 ? 'duplicate' : 'duplicates'}`, text: 'Tap to check', open: { page: 'expenses' } });
  }
  if (unsafe) cards.push({ key: 'unsafe', label: 'Security', title: `${unsafe} ${unsafe === 1 ? 'password needs' : 'passwords need'} changing`, text: 'Weak or used twice', tone: 'bad', open: { page: 'health' } });
  if (due.length) cards.push({ key: 'due', label: 'Catch up', title: due[0].title, text: due.length > 1 ? `And ${due.length - 1} more` : 'It has been a while', open: due.length > 1 ? { page: 'people' } : { person: due[0].id } });
  renewals.filter((r) => r.day > addDays(today, 3)).slice(0, 1).forEach(renewal);
  if (!cards.length) cards.push({ key: 'clear', label: 'All clear', title: 'Nothing needs you now', text: 'Enjoy your day', tone: 'good', open: { page: 'today' } });
  return cards.slice(0, 6);
}
