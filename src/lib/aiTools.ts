import { z } from 'zod';
import type { AssistantItem, ItemDraft } from './assistant';
import { dayKey, timeKey, toIso } from './calendar';
import { nextRenewal } from './dates';
import { CATEGORIES, cleanExpense, EXPENSE_KINDS, isRealDay, type NewExpense } from './expenseData';
import { categoryOf, isExpense, kindOf, liveExpenses, mainCurrency, monthOf, monthReport } from './expenses';
import { isPerson, lastContact } from './people';
import { recordKind } from './records';
import type { AiAccess, NoteEntry, VaultData } from './types';

// What the chat can see and do. Everything Claude reads leaves the device, so each kind of data needs the
// user's permission, and passwords, numbers and hidden notes are never offered at all. Nothing here changes
// the vault: a tool that would change something returns a Change, which the user has to approve.

z.config({ jitless: true }); // the page's security policy does not allow generated code

export type Change =
  | { kind: 'note'; title: string; text: string }
  | { kind: 'edit'; id: string; title: string; text: string; base: string }
  | { kind: 'expense'; expense: NewExpense }
  | { kind: 'reminder'; draft: ItemDraft }
  | { kind: 'update'; id: string; name: string; change: Partial<Pick<AssistantItem, 'title' | 'body' | 'due_at' | 'done' | 'deleted_at'>> };

export interface AiContext {
  data: VaultData;
  items: AssistantItem[] | null;
  can: AiAccess;
  /** Text of the notes read in this chat, so an edit never overwrites something newer. */
  read: Map<string, string>;
  now: Date;
}

export type Outcome = { say: unknown } | { change: Change };
interface Tool {
  name: string;
  description: string;
  needs?: keyof AiAccess;
  input: z.ZodType;
  run: (input: never, c: AiContext) => Outcome;
}
const tool = <T extends z.ZodType>(name: string, description: string, input: T, run: (input: z.infer<T>, c: AiContext) => Outcome, needs?: keyof AiAccess): Tool =>
  ({ name, description, input, run: run as Tool['run'], needs });

export class ToolError extends Error {}
const fail = (message: string): never => { throw new ToolError(message); };

const MAX_ROWS = 200;
const MAX_NOTE = 60_000;
const day = z.string().refine(isRealDay).describe('YYYY-MM-DD');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe('24-hour HH:MM, in the time zone of the user');
const list = <T>(rows: T[]) => ({ say: { total: rows.length, ...(rows.length > MAX_ROWS && { shown: MAX_ROWS }), rows: rows.slice(0, MAX_ROWS) } });
const has = (text: string, query = '') => query.toLowerCase().split(/\s+/).every((w) => text.toLowerCase().includes(w));

const readable = (data: VaultData) => data.entries.filter((e): e is NoteEntry => e.type === 'note' && !e.concealed && !e.deletedAt && !e.archivedAt);
const localTime = (iso: string | null) => (iso ? `${dayKey(new Date(iso))} ${timeKey(new Date(iso))}` : null);
const reminder = (c: AiContext, id: string) => c.items?.find((i) => i.id === id && !i.deleted_at) ?? fail('There is no reminder with that id. Use list_reminders.');

const TOOLS: Tool[] = [
  tool('list_reminders', 'List the reminders and shared notes of the user, with ids. Times are local.', z.object({}), (_, c) =>
    list((c.items ?? fail('The reminders could not be loaded.')).filter((i) => !i.deleted_at).map((i) => ({ id: i.id, kind: i.kind, title: i.title, details: i.body, due: localTime(i.due_at), done: i.done, repeats: i.repeat })))),
  tool('add_reminder', 'Propose a new reminder. The user approves it first.', z.object({
    title: z.string().trim().min(1).max(200), details: z.string().max(5000).optional(), date: day.optional(), time: time.optional(),
    repeat: z.enum(['day', 'week', 'month', 'year']).optional(), notify_minutes_before: z.number().int().min(0).max(40_320).optional().describe('Default 0, at the time'),
  }), (x) => {
    if (!x.date && (x.time || x.repeat)) fail('A time or repeat needs a date.');
    const due_at = x.date ? toIso(x.date, x.time ?? '') : null;
    const repeat = x.repeat ?? null;
    return { change: { kind: 'reminder', draft: { kind: 'reminder', title: x.title, body: x.details ?? '', due_at, notify_minutes: due_at ? (x.notify_minutes_before ?? 0) : null, assigned_link: null, repeat, time_zone: repeat && Intl.DateTimeFormat().resolvedOptions().timeZone } } };
  }),
  tool('update_reminder', 'Propose a change to one reminder: new text or time, ticking it off, or moving it to the trash. The user approves it first.', z.object({
    id: z.string(), title: z.string().trim().min(1).max(200).optional(), details: z.string().max(5000).optional(), date: day.optional(), time: time.optional(), done: z.boolean().optional(), trash: z.literal(true).optional(),
  }), (x, c) => {
    const item = reminder(c, x.id);
    const old = item.due_at ? new Date(item.due_at) : null;
    if (x.time && !x.date && !old) fail('This reminder has no date yet, so give a date as well.');
    const change = {
      ...(x.title !== undefined && { title: x.title }), ...(x.details !== undefined && { body: x.details }), ...(x.done !== undefined && { done: x.done }),
      ...((x.date || x.time) && { due_at: toIso(x.date ?? dayKey(old!), x.time ?? (old ? timeKey(old) : '')) }),
      ...(x.trash && { deleted_at: c.now.toISOString() }),
    };
    if (!Object.keys(change).length) fail('Say what to change.');
    return { change: { kind: 'update', id: item.id, name: item.title, change } };
  }),
  tool('add_note', 'Propose a new private note. The user approves it first. Markdown works, and "- [ ] " makes a checklist.', z.object({ title: z.string().trim().min(1).max(200), text: z.string().max(MAX_NOTE) }), (x) => ({ change: { kind: 'note', ...x } })),
  tool('add_expense', 'Propose an expense, refund, income or transfer between own accounts. The user approves it first. Leave out the currency to use the main one of the user.', z.object({
    merchant: z.string().trim().min(1).max(120), amount: z.number().positive(), currency: z.string().regex(/^[A-Z]{3}$/).optional(), date: day,
    kind: z.enum(Object.keys(EXPENSE_KINDS) as [keyof typeof EXPENSE_KINDS]).optional(), category: z.enum(CATEGORIES).optional(), note: z.string().max(300).optional(),
  }), ({ date, ...x }, c) => {
    const expense = cleanExpense({ ...x, day: date, currency: x.currency ?? mainCurrency(c.data.settings.money, liveExpenses(c.data.entries)) });
    return { change: { kind: 'expense', expense: expense ?? fail('That amount or date does not work.') } };
  }),

  tool('spending_report', 'Totals for one month in the main currency: spending by category and shop, income, budgets, and the same days of the month before.', z.object({ month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).describe('YYYY-MM') }), (x, c) => {
    const all = liveExpenses(c.data.entries);
    const currency = mainCurrency(c.data.settings.money, all);
    const r = monthReport(all, x.month, currency, c.data.settings.money, dayKey(c.now));
    const n = (v: number) => v / 100;
    return { say: { currency, spent: n(r.spent), income: n(r.income), spent_same_days_last_month: n(r.before), month_budget: r.budget ? n(r.budget) : null, forecast: r.forecast && n(r.forecast), categories: r.categories.map((k) => ({ name: k.name, spent: n(k.spent), budget: k.budget ? n(k.budget) : null })), shops: r.shops.slice(0, 30).map((s) => ({ ...s, spent: n(s.spent) })) } };
  }, 'spending'),
  tool('list_expenses', 'List single payments, newest first.', z.object({ from: day.optional(), to: day.optional(), query: z.string().optional().describe('Words in the shop, category or note') }), (x, c) =>
    list(liveExpenses(c.data.entries)
      .filter((e) => (!x.from || e.fields.day >= x.from) && (!x.to || e.fields.day <= x.to) && has(`${e.title} ${categoryOf(e)} ${e.notes}`, x.query))
      .sort((a, b) => b.fields.day.localeCompare(a.fields.day))
      .map((e) => ({ date: e.fields.day, merchant: e.title, amount: Number(e.fields.amount), currency: e.fields.currency, kind: kindOf(e), category: categoryOf(e), ...(e.notes && { note: e.notes }) }))), 'spending'),
  tool('list_subscriptions', 'List subscriptions with price and next renewal.', z.object({}), (_, c) =>
    list(c.data.entries.flatMap((e) => (e.type === 'record' && e.kind === 'subscription' && !e.deletedAt && !e.archivedAt
      ? [{ name: e.title, plan: e.fields.plan, price: e.fields.price, repeats: e.fields.cycle, renews: e.fields.renews ? nextRenewal(e.fields.renews, e.fields.cycle, dayKey(c.now)) : null }] : []))), 'spending'),

  tool('search_notes', 'Find private notes. Without a query, lists all, newest first. Use read_note for the full text.', z.object({ query: z.string().optional() }), (x, c) =>
    list(readable(c.data).filter((n) => has(`${n.title} ${n.notes} ${n.tags.join(' ')} ${n.folder}`, x.query)).sort((a, b) => b.updatedAt - a.updatedAt)
      .map((n) => ({ id: n.id, title: n.title, folder: n.folder || undefined, changed: monthOf(dayKey(new Date(n.updatedAt))), start: n.notes.slice(0, 120) }))), 'notes'),
  tool('read_note', 'Read one private note in full.', z.object({ id: z.string() }), (x, c) => {
    const note = readable(c.data).find((n) => n.id === x.id) ?? fail('There is no note with that id that you may read.');
    if (note.notes.length > MAX_NOTE) fail('This note is too long to read here.');
    c.read.set(note.id, note.notes);
    return { say: { title: note.title, text: note.notes } };
  }, 'notes'),
  tool('edit_note', 'Propose new text for a private note you have read in this chat. Give the whole text, not only the changed part. The user approves it first, and the old text is kept as a version.', z.object({ id: z.string(), title: z.string().trim().min(1).max(200).optional(), text: z.string().max(MAX_NOTE) }), (x, c) => {
    const note = readable(c.data).find((n) => n.id === x.id) ?? fail('There is no note with that id that you may change.');
    if (c.read.get(note.id) !== note.notes) fail('Read the note first: it has not been read in this chat, or it has changed since.');
    return { change: { kind: 'edit', id: note.id, title: x.title ?? note.title, text: x.text, base: note.notes } };
  }, 'notes'),

  tool('list_people', 'List people with birthday, how often to keep in touch and the last contact. Phone numbers and addresses are not available.', z.object({ query: z.string().optional() }), (x, c) =>
    list(c.data.entries.filter(isPerson).filter((p) => !p.deletedAt && !p.archivedAt && has(`${p.title} ${p.fields.company ?? ''}`, x.query))
      .map((p) => ({ name: p.title, birthday: p.fields.birthday, company: p.fields.company, keep_in_touch: p.fields.every, last_contact: lastContact(p) }))), 'people'),
  tool('list_item_names', 'List the names and types of logins, cards, documents and other vault items. Only names: usernames, passwords and numbers are never available.', z.object({ query: z.string().optional() }), (x, c) =>
    list(c.data.entries.filter((e) => e.type !== 'note' && !isPerson(e) && !isExpense(e) && !e.deletedAt && !e.archivedAt && has(e.title, x.query))
      .map((e) => ({ name: e.title, type: e.type === 'record' ? recordKind(e).label : e.type }))), 'names'),
];

const allowed = (can: AiAccess) => TOOLS.filter((t) => !t.needs || can[t.needs]);

export const toolList = (can: AiAccess) => allowed(can).map((t) => {
  const { $schema: _, ...schema } = z.toJSONSchema(t.input, { io: 'input' }) as Record<string, unknown>;
  return { name: t.name, description: t.description, input_schema: schema as { type: 'object' }, eager_input_streaming: true };
});

/** Run a tool Claude asked for. Permission and input are checked here too, whatever Claude was told. */
export function runTool(name: string, input: unknown, c: AiContext): Outcome {
  const t = allowed(c.can).find((x) => x.name === name) ?? fail('That is not allowed. The user can change this under What Claude can read.');
  const parsed = t.input.safeParse(input);
  if (!parsed.success) return fail(`Wrong input: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return t.run(parsed.data as never, c);
}
