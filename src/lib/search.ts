import type { AssistantItem } from './assistant';
import { searchText } from './entries';
import { EXPENSE_KINDS } from './expenseData';
import { categoryOf, isExpense, kindOf } from './expenses';
import { isPerson } from './people';
import type { Entry } from './types';

/** Places in the app that can be found by what people call them. */
export const PLACES = [
  { title: 'Calendar', words: 'month dates', page: 'calendar' },
  { title: 'Expenses', words: 'money spending budget bank statement', page: 'expenses' },
  { title: 'People', words: 'contacts birthdays', page: 'people' },
  { title: 'Security check', words: 'weak reused breach passwords', page: 'health' },
  { title: 'Assistant', words: 'claude chatgpt duet connect ai', page: 'assistant' },
  { title: 'Chat with Claude', words: 'ask ai question api key', page: 'assistant', section: 'chat' },
  { title: 'Codes', words: 'two factor 2fa otp authenticator', page: 'codes' },
  { title: 'Password generator', words: 'new strong random', page: 'generator' },
  { title: 'Settings', words: 'options auto-lock clipboard', page: 'settings' },
  { title: 'Appearance', words: 'dark light mode night theme', page: 'settings', section: 'appearance' },
  { title: 'Face and fingerprint unlock', words: 'face id touch id windows hello biometric', page: 'settings', section: 'biometric' },
  { title: 'Notifications', words: 'alerts push', page: 'settings', section: 'notifications' },
  { title: 'Change master password', words: 'security', page: 'settings', section: 'password' },
  { title: 'Backup', words: 'export download restore', page: 'settings', section: 'backup' },
  { title: 'Import passwords', words: 'csv chrome google bitwarden 1password apple', page: 'settings', section: 'import' },
  { title: 'Recovery code', words: 'forgot forgotten lost master password reset', page: 'settings', section: 'recovery' },
  { title: 'Emergency Kit', words: 'print recovery', page: 'settings', section: 'kit' },
] as const;
export type Place = (typeof PLACES)[number];

export type Found = { key: string; title: string } & ({ entry: Entry } | { item: AssistantItem } | { place: Place });
export interface FoundGroup {
  name: string;
  found: Found[];
  /** How many matched, including those not listed. */
  total: number;
}

const entryText = (e: Entry) =>
  isExpense(e) ? `${e.title} ${e.notes} ${categoryOf(e)} ${e.fields.account ?? ''} ${e.fields.amount} ${e.fields.day} ${EXPENSE_KINDS[kindOf(e)] ?? ''}`.toLowerCase() : searchText(e);

/** 0 is best: the name starts with what was typed, then a word in it does, then it is anywhere in the name, then elsewhere. */
function rank(title: string, query: string): number {
  const t = title.toLowerCase();
  return t.startsWith(query) ? 0 : t.split(/[^\p{L}\p{N}]+/u).some((w) => w && w.startsWith(query)) ? 1 : t.includes(query) ? 2 : 3;
}

/** Look through everything at once. Every word must match. Hidden notes are found by name only, and the trash is left out. */
export function searchAll(query: string, entries: Entry[], items: AssistantItem[] | null, limit = 5): FoundGroup[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const matches = (text: string) => words.every((w) => text.includes(w));
  const live = entries.filter((e) => !e.deletedAt && matches(entryText(e)));
  const byRank = (a: Entry, b: Entry) =>
    Number(!!a.archivedAt) - Number(!!b.archivedAt) || rank(a.title, q) - rank(b.title, q) || Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt;
  const group = (name: string, list: Entry[]): FoundGroup => ({ name, total: list.length, found: list.slice(0, limit).map((entry) => ({ key: entry.id, title: entry.title, entry })) });
  const shared = (items ?? []).filter((i) => !i.deleted_at && matches(`${i.title} ${i.body}`.toLowerCase())).sort((a, b) => Number(a.done) - Number(b.done) || rank(a.title, q) - rank(b.title, q));
  const places = PLACES.filter((p) => matches(`${p.title} ${p.words}`.toLowerCase())).sort((a, b) => rank(a.title, q) - rank(b.title, q));
  const groups: FoundGroup[] = [
    group('Vault', live.filter((e) => e.type !== 'note' && !isPerson(e) && !isExpense(e)).sort(byRank)),
    group('Notes', live.filter((e) => e.type === 'note').sort(byRank)),
    group('People', live.filter(isPerson).sort(byRank)),
    { name: 'Reminders and shared notes', total: shared.length, found: shared.slice(0, limit).map((item) => ({ key: item.id, title: item.title, item })) },
    group('Expenses', live.filter(isExpense).sort((a, b) => b.fields.day.localeCompare(a.fields.day))),
    { name: 'Go to', total: places.length, found: places.slice(0, limit).map((place) => ({ key: place.title, title: place.title, place })) },
  ];
  // The group with the best match by name comes first; otherwise the order above stays.
  const best = (g: FoundGroup) => Math.min(...g.found.map((f) => rank(f.title, q)));
  return groups.filter((g) => g.total > 0).sort((a, b) => Math.min(best(a), 2) - Math.min(best(b), 2));
}
