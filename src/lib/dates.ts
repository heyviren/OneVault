import type { AssistantItem } from './assistant';
import { dayKey } from './calendar';
import { cardExpiryTime } from './cards';
import { addDays, addMonths, daysBetween, STEPS } from './people';
import { recordKind, renewsItself } from './records';
import type { Entry } from './types';

export const REPEATS: Record<NonNullable<AssistantItem['repeat']>, string> = { day: 'Every day', week: 'Every week', month: 'Every month', year: 'Every year' };

const lastDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0).getDate();

/** Whether a repeating reminder comes round again on a day after the one it is due on now. */
export function repeatsOn(item: AssistantItem, day: string): boolean {
  if (!item.repeat || !item.due_at || item.deleted_at) return false;
  const due = dayKey(new Date(item.due_at));
  if (day <= due) return false;
  if (item.repeat === 'day') return true;
  if (item.repeat === 'week') return daysBetween(due, day) % 7 === 0;
  if (item.repeat === 'year' && day.slice(5, 7) !== due.slice(5, 7)) return false;
  // The server remembers the 31st through short months. Another time zone can be a day off, so only trust it at a month's end.
  const date = Number(due.slice(8));
  const wanted = date === lastDate(due) ? Math.max(date, item.repeat_day ?? 0) : date;
  return Number(day.slice(8)) === Math.min(wanted, lastDate(day));
}

/** The first renewal on or after a day. */
export function nextRenewal(start: string, cycle: string | undefined, from: string): string {
  const step = STEPS[cycle ?? ''];
  if (!step || start >= from) return start;
  const [days, months] = step;
  if (days) return addDays(start, Math.ceil(daysBetween(start, from) / days) * days);
  const apart = (Number(from.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(from.slice(5, 7)) - Number(start.slice(5, 7));
  const n = Math.floor(apart / months) * months;
  const day = addMonths(start, n);
  return day >= from ? day : addMonths(start, n + months);
}

export interface KeyDate {
  entry: Entry;
  day: string;
  what: 'Renews' | 'Expires' | 'Service due';
  cycle?: string;
}

/** Renewal, expiry and service dates saved in the vault. */
export function keyDates(entries: Entry[]): KeyDate[] {
  const found: KeyDate[] = [];
  const add = (entry: Entry, day: string | undefined, what: KeyDate['what'], cycle?: string) => {
    if (/^\d{4}-\d\d-\d\d$/.test(day ?? '')) found.push({ entry, day: day!, what, cycle });
  };
  for (const e of entries) {
    if (e.deletedAt || e.archivedAt) continue;
    if (e.type === 'card') {
      const time = cardExpiryTime(e.expiry);
      if (time) add(e, dayKey(new Date(time)), 'Expires');
    } else if (e.type === 'identity') add(e, e.documentExpiry, 'Expires');
    else if (e.type === 'record') {
      for (const f of recordKind(e).fields) {
        if (f.expires) add(e, e.fields[f.key], e.kind === 'subscription' ? 'Renews' : 'Expires', renewsItself(e) ? e.fields.cycle : undefined);
        else if (f.key === 'serviceDue') add(e, e.fields.serviceDue, 'Service due');
      }
    }
  }
  return found;
}

export const keyDatesOn = (dates: KeyDate[], day: string) => dates.filter((d) => d.day <= day && nextRenewal(d.day, d.cycle, day) === day);

/** What comes up from a day on, soonest first, with repeating ones moved to their next date. */
export const keyDatesBetween = (dates: KeyDate[], from: string, to: string) =>
  dates.map((d) => ({ ...d, day: nextRenewal(d.day, d.cycle, from) })).filter((d) => d.day >= from && d.day <= to).sort((a, b) => a.day.localeCompare(b.day));
