import type { AssistantItem } from './assistant';

/** A day in the user's own time zone, as 2027-01-05. */
export const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const timeKey = (d: Date): string => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Local date and time to an ISO time. A date alone means 9 in the morning. */
export const toIso = (day: string, time: string): string | null => (day ? new Date(`${day}T${time || '09:00'}`).toISOString() : null);

/** First day of the week where the user lives: 0 is Sunday. */
export function weekStart(language = navigator.language): number {
  try {
    const locale = new Intl.Locale(language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return (locale.getWeekInfo?.() ?? locale.weekInfo)!.firstDay % 7;
  } catch {
    return 0;
  }
}

/** The weeks that show a month, including the days around it. */
export function monthDays(year: number, month: number, firstDay: number): Date[] {
  const lead = (new Date(year, month, 1).getDay() - firstDay + 7) % 7;
  const length = new Date(year, month + 1, 0).getDate();
  const cells = Math.ceil((lead + length) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => new Date(year, month, 1 - lead + i));
}

export function byDay(items: AssistantItem[]): Map<string, AssistantItem[]> {
  const days = new Map<string, AssistantItem[]>();
  const dated = items.filter((i) => i.due_at && !i.deleted_at).sort((a, b) => Date.parse(a.due_at!) - Date.parse(b.due_at!));
  for (const i of dated) {
    const key = dayKey(new Date(i.due_at!));
    days.set(key, [...(days.get(key) ?? []), i]);
  }
  return days;
}
