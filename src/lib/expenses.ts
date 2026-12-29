import { entryFromDrop } from './assistant';
import { nextRenewal } from './dates';
import type { DroppedNote } from './dropbox';
import { cleanExpense, type ExpenseKind, type NewExpense } from './expenseData';
import { parseCsv } from './importCsv';
import { cleanSubscription, type NewSubscription } from './subscriptionData';
import { addDays, addMonths, daysBetween } from './people';
import { emptyEntry, type Entry, type MoneySettings, type RecordEntry, type VaultData } from './types';

export type ExpenseEntry = RecordEntry & { kind: 'expense' };
export const isExpense = (e: Entry): e is ExpenseEntry => e.type === 'record' && e.kind === 'expense';
export const liveExpenses = (entries: Entry[]) => entries.filter((e): e is ExpenseEntry => isExpense(e) && !e.deletedAt && !e.archivedAt);

/** The server takes vaults up to 5 MB encrypted. Leave room for everything else. */
const MAX_VAULT = 3_000_000;
export const vaultFull = (entries: Entry[], added: Entry[] = []) => new TextEncoder().encode(JSON.stringify([...entries, ...added])).length > MAX_VAULT;

// --- amounts, always added up in hundredths so nothing is lost to rounding

export const cents = (e: ExpenseEntry) => Math.round((Number(e.fields.amount) || 0) * 100);
export const kindOf = (e: ExpenseEntry) => (e.fields.kind || 'expense') as ExpenseKind;
/** What an entry adds to spending: refunds take away, income and own transfers do not count. */
export const spent = (e: ExpenseEntry) => (kindOf(e) === 'expense' ? cents(e) : kindOf(e) === 'refund' ? -cents(e) : 0);
export const categoryOf = (e: ExpenseEntry) => e.fields.category || 'Other';

export function money(hundredths: number, currency: string, short = false): string {
  const value = hundredths / 100;
  const digits = short || Number.isInteger(value) ? 0 : 2;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${currency} ${value.toFixed(digits)}`;
  }
}

/** Reads "1,234.50", "₹450" or "1.234,50". Null if it is not an amount. */
export function parseAmount(input: string): number | null {
  let s = input.replace(/[^\d.,()-]/g, '').replace(/^[.,]+/, '');
  const negative = /^\(.*\)$|^-|-$/.test(s);
  s = s.replace(/[()-]/g, '');
  if (/,\d{1,2}$/.test(s) && !/,\d{1,2}$/.test(s.replace(/\./g, '').slice(0, -3))) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return n < 1e11 ? (negative ? -n : n) : null;
}

const REGION_CURRENCY: Record<string, string> = { IN: 'INR', US: 'USD', GB: 'GBP', AE: 'AED', CA: 'CAD', AU: 'AUD', SG: 'SGD', JP: 'JPY', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR' };
export const CURRENCIES = [...new Set(Object.values(REGION_CURRENCY))];
export function mainCurrency(settings: MoneySettings | undefined, all: ExpenseEntry[]): string {
  if (settings?.currency) return settings.currency;
  const counts = new Map<string, number>();
  for (const e of all) counts.set(e.fields.currency, (counts.get(e.fields.currency) ?? 0) + 1);
  const most = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (most) return most[0];
  if (/Kolkata|Calcutta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) return 'INR';
  return REGION_CURRENCY[/-([A-Z]{2})\b/.exec(navigator.language)?.[1] ?? ''] ?? 'USD';
}

// --- categories

/** A shop's name without the numbers and symbols banks add to it. */
export const merchantKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();

const GUESSES: [RegExp, string][] = [
  [/swiggy instamart|blinkit|zepto|bigbasket|big basket|dmart|grocer|supermarket|jiomart|tesco|walmart|kirana/, 'Groceries'],
  [/swiggy|zomato|restaurant|cafe|coffee|starbucks|pizza|domino|mcdonald|kfc|burger|bakery|dhaba/, 'Food'],
  [/uber|\bola\b|rapido|metro|petrol|fuel|\bhpcl\b|\bbpcl\b|indian oil|fastag|parking|taxi/, 'Transport'],
  [/netflix|spotify|prime video|hotstar|youtube|icloud|apple com bill|google one|openai|chatgpt|anthropic|claude/, 'Subscriptions'],
  [/irctc|makemytrip|goibibo|indigo|air india|airbnb|booking com|hotel|cleartrip|redbus|\boyo\b/, 'Travel'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|\bikea\b|decathlon|croma/, 'Shopping'],
  [/airtel|\bjio\b|vodafone|\bvi\b|electric|\bgas\b|water bill|broadband|recharge|postpaid|bescom|tata power/, 'Bills'],
  [/pharmac|apollo|hospital|clinic|medic|1mg|practo|\bgym\b|cult fit/, 'Health'],
  [/bookmyshow|cinema|\bpvr\b|inox|steam|playstation/, 'Entertainment'],
  [/school|college|university|udemy|coursera|tuition/, 'Education'],
  [/\brent\b|maintenance|furniture|urban company/, 'Rent and home'],
  [/\bemi\b|\bloan\b|bajaj fin/, 'Loans and EMI'],
  [/\batm\b|cash withdrawal/, 'Cash'],
  [/\bgst\b|charges|\bfee\b|\btax\b|penalty/, 'Fees and taxes'],
];

/** The user's own rule first, then what the sender said, then a guess from the name. */
export function chooseCategory(merchant: string, given: string | undefined, settings: MoneySettings | undefined): string {
  const key = merchantKey(merchant);
  const rules = settings?.rules ?? {};
  if (key && Object.hasOwn(rules, key)) return rules[key];
  return given || GUESSES.find(([pattern]) => pattern.test(key))?.[1] || 'Other';
}

export function makeExpense(x: NewExpense, settings: MoneySettings | undefined, now = Date.now(), id: string = crypto.randomUUID(), from = ''): ExpenseEntry {
  const fields: Record<string, string> = { amount: String(x.amount), currency: x.currency, day: x.day, category: chooseCategory(x.merchant, x.category, settings) };
  if (x.kind !== 'expense') fields.kind = x.kind;
  if (x.account) fields.account = x.account;
  if (x.ref) fields.ref = x.ref;
  if (from) fields.from = from;
  return { ...(emptyEntry('record') as ExpenseEntry), kind: 'expense', id, title: x.merchant, notes: x.note ?? '', fields, createdAt: now, updatedAt: now };
}

// --- never the same payment twice

const sameRef = (a: ExpenseEntry, b: ExpenseEntry) =>
  !!a.fields.ref && a.fields.ref === b.fields.ref && a.fields.amount === b.fields.amount && a.fields.currency === b.fields.currency && a.fields.day === b.fields.day && kindOf(a) === kindOf(b);

/** A bank alert and a shop's receipt for one payment differ in name and sometimes by a day. */
function looksSame(a: ExpenseEntry, b: ExpenseEntry): boolean {
  if (cents(a) !== cents(b) || a.fields.currency !== b.fields.currency || kindOf(a) !== kindOf(b) || Math.abs(daysBetween(a.fields.day, b.fields.day)) > 1) return false;
  const words = new Set(merchantKey(a.title).split(' ').filter((w) => w.length > 2));
  return merchantKey(b.title).split(' ').some((w) => words.has(w)) || a.title === 'Unknown' || b.title === 'Unknown';
}

/**
 * Sort new expenses against the ones already here, trash included. The same payment from the same email is
 * left out; one that only looks the same is kept, and marked so the user can decide.
 */
export function withoutRepeats(incoming: ExpenseEntry[], existing: ExpenseEntry[]): ExpenseEntry[] {
  const seen = existing.filter((e) => !e.deletedAt);
  const added: ExpenseEntry[] = [];
  for (const e of incoming) {
    if (existing.some((x) => sameRef(x, e))) continue;
    const twin = [...seen, ...added].find((x) => looksSame(x, e));
    added.push(twin ? { ...e, fields: { ...e.fields, twin: twin.id } } : e);
  }
  return added;
}

/** Pairs the user still has to look at. */
export function possibleRepeats(all: ExpenseEntry[]): [ExpenseEntry, ExpenseEntry][] {
  const byId = new Map(all.map((e) => [e.id, e]));
  return all.flatMap((e): [ExpenseEntry, ExpenseEntry][] => { const twin = byId.get(e.fields.twin ?? ''); return twin ? [[twin, e]] : []; });
}

export function makeSubscription(x: NewSubscription, now = Date.now(), id: string = crypto.randomUUID(), from = ''): RecordEntry {
  const fields: Record<string, string> = {};
  for (const key of ['service', 'plan', 'price', 'cycle', 'account', 'website', 'renews'] as const) if (x[key]) fields[key] = x[key];
  if (from) fields.from = from;
  const notes = [x.note, from && `Added by ${from}.`].filter(Boolean).join('\n\n');
  return { ...(emptyEntry('record') as RecordEntry), kind: 'subscription', id, title: x.name, notes, fields, createdAt: now, updatedAt: now };
}

/** Subscriptions sent again, or already saved by hand under the same name, are left out. */
function newSubscriptions(incoming: RecordEntry[], entries: Entry[]): RecordEntry[] {
  const names = (e: Entry) => (e.type === 'record' && e.kind === 'subscription' && !e.deletedAt ? [merchantKey(e.title), merchantKey(e.fields.service ?? '')].filter(Boolean) : []);
  const known = new Set(entries.flatMap(names));
  return incoming.filter((e) => {
    const key = merchantKey(e.title);
    if (!key || known.has(key)) return false;
    known.add(key);
    return true;
  });
}

/**
 * Put what assistants delivered into the vault: expenses as expenses, subscriptions as subscriptions, anything else as notes. Ids come from
 * the delivery, so two devices collecting it at once end up with one copy. A delivery whose first expense was
 * left out gets a tombstone, which marks it as collected.
 */
export function receiveDrops(data: VaultData, drops: { id: string; note: DroppedNote | null }[], now = Date.now()): VaultData {
  let next = data;
  for (const { id, note } of drops) {
    if (id in next.deleted || next.entries.some((e) => e.id === id)) continue;
    if (Array.isArray(note?.subscriptions)) {
      const from = String(note.from ?? '').slice(0, 60) || 'Assistant';
      const made = note.subscriptions.slice(0, 50).flatMap((x, i) => {
        const clean = cleanSubscription(x);
        return clean ? [makeSubscription(clean, now, i ? `${id}-${i}` : id, from)] : [];
      });
      const added = newSubscriptions(made, next.entries);
      if (added.length && vaultFull(next.entries, added)) continue; // stays on the server until there is room
      next = { ...next, entries: [...next.entries, ...added], ...(!added.some((e) => e.id === id) && { deleted: { ...next.deleted, [id]: now } }) };
      continue;
    }
    if (!Array.isArray(note?.expenses)) {
      next = { ...next, entries: [...next.entries, entryFromDrop(id, note, now)] };
      continue;
    }
    const made = note.expenses.slice(0, 50).flatMap((x, i) => {
      const clean = cleanExpense(x);
      return clean ? [makeExpense(clean, next.settings.money, now, i ? `${id}-${i}` : id, String(note.from ?? '').slice(0, 60) || 'Assistant')] : [];
    });
    const added = withoutRepeats(made, next.entries.filter(isExpense));
    if (added.length && vaultFull(next.entries, added)) continue; // stays on the server until there is room
    next = { ...next, entries: [...next.entries, ...added], ...(!added.some((e) => e.id === id) && { deleted: { ...next.deleted, [id]: now } }) };
  }
  return next;
}

// --- reports

export const monthOf = (day: string) => day.slice(0, 7);
export const shiftMonth = (month: string, by: number) => monthOf(addMonths(`${month}-01`, by));
const daysIn = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();

export interface MonthReport {
  spent: number;
  income: number;
  /** Spending per day of the month. */
  days: number[];
  categories: { name: string; spent: number; budget: number }[];
  shops: { name: string; spent: number; times: number }[];
  budget: number;
  /** Spending last month, up to the same day if this month is not over. */
  before: number;
  /** Days left including today; 0 once the month is over. */
  daysLeft: number;
  /** What the month comes to if spending goes on like this. Null early in the month and once it is over. */
  forecast: number | null;
}

export function monthReport(all: ExpenseEntry[], month: string, currency: string, settings: MoneySettings | undefined, today: string): MonthReport {
  const mine = all.filter((e) => e.fields.currency === currency);
  const inMonth = mine.filter((e) => monthOf(e.fields.day) === month);
  const length = daysIn(month);
  const days = Array<number>(length).fill(0);
  const byCategory = new Map<string, number>();
  const byShop = new Map<string, { name: string; spent: number; times: number }>();
  let income = 0;
  for (const e of inMonth) {
    if (kindOf(e) === 'income') income += cents(e);
    const n = spent(e);
    if (!n) continue;
    days[Number(e.fields.day.slice(8)) - 1] += n;
    byCategory.set(categoryOf(e), (byCategory.get(categoryOf(e)) ?? 0) + n);
    const key = merchantKey(e.title) || e.title;
    const shop = byShop.get(key) ?? { name: e.title, spent: 0, times: 0 };
    byShop.set(key, { ...shop, spent: shop.spent + n, times: shop.times + 1 });
  }
  // Budgets are in the main currency only.
  const budgets = currency === mainCurrency(settings, all) ? (settings?.budgets ?? {}) : {};
  for (const name of Object.keys(budgets)) if (!byCategory.has(name)) byCategory.set(name, 0);
  const total = days.reduce((a, b) => a + b, 0);
  const current = month === monthOf(today);
  const date = Number(today.slice(8));
  const last = shiftMonth(month, -1);
  const upTo = current && date < length ? date : 31;
  return {
    spent: total, income, days,
    categories: [...byCategory].map(([name, n]) => ({ name, spent: n, budget: budgets[name] ?? 0 })).sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name)),
    shops: [...byShop.values()].sort((a, b) => b.spent - a.spent),
    budget: currency === mainCurrency(settings, all) ? (settings?.budget ?? 0) : 0,
    before: mine.filter((e) => monthOf(e.fields.day) === last && Number(e.fields.day.slice(8)) <= upTo).reduce((n, e) => n + spent(e), 0),
    daysLeft: current ? length - date + 1 : 0,
    forecast: current && date >= 5 && date < length && total > 0 ? Math.round((total / date) * length) : null,
  };
}

export const monthTotals = (all: ExpenseEntry[], currency: string, last: string, count = 6) =>
  Array.from({ length: count }, (_, i) => shiftMonth(last, i - count + 1)).map((month) => ({
    month, spent: all.filter((e) => e.fields.currency === currency && monthOf(e.fields.day) === month).reduce((n, e) => n + spent(e), 0),
  }));

export interface Repeating {
  key: string;
  title: string;
  amount: number;
  currency: string;
  cycle: 'Every week' | 'Every month' | 'Every year';
  next: string;
}

/** Payments that come back at a steady pace for about the same amount. */
export function repeatingPayments(entries: Entry[], today: string): Repeating[] {
  const known = new Set(entries.flatMap((e) => (e.type === 'record' && e.kind === 'subscription' && !e.deletedAt ? [merchantKey(e.title), merchantKey(e.fields.service ?? '')] : [])));
  const groups = new Map<string, ExpenseEntry[]>();
  for (const e of liveExpenses(entries)) {
    const key = merchantKey(e.title);
    if (kindOf(e) === 'expense' && key && !known.has(key)) groups.set(`${key} ${e.fields.currency}`, [...(groups.get(`${key} ${e.fields.currency}`) ?? []), e]);
  }
  return [...groups].flatMap(([key, group]): Repeating[] => {
    const list = group.sort((a, b) => a.fields.day.localeCompare(b.fields.day));
    const last = list.at(-1)!;
    const gaps = list.slice(1).map((e, i) => daysBetween(list[i].fields.day, e.fields.day));
    const within = (from: number, to: number) => gaps.every((g) => g >= from && g <= to);
    const cycle = list.length >= 3 && within(26, 35) ? 'Every month' : list.length >= 4 && within(6, 8) ? 'Every week' : list.length >= 2 && within(355, 375) ? 'Every year' : null;
    if (!cycle || !list.every((e) => Math.abs(cents(e) - cents(last)) <= cents(last) * 0.15)) return [];
    const next = cycle === 'Every week' ? addDays(last.fields.day, 7) : addMonths(last.fields.day, cycle === 'Every month' ? 1 : 12);
    // Statements arrive late, but a payment missed for longer than this has probably stopped.
    const late = cycle === 'Every week' ? 5 : 25;
    return next < addDays(today, -late) ? [] : [{ key, title: last.title, amount: cents(last), currency: last.fields.currency, cycle, next: nextRenewal(next, cycle, today) }];
  });
}

// --- bank statements and exports

const COLUMNS = {
  day: ['date', 'transaction date', 'txn date', 'value date', 'value dt', 'posting date', 'completed date'],
  merchant: ['merchant', 'description', 'narration', 'particulars', 'transaction details', 'details', 'transaction remarks', 'remarks', 'payee', 'name'],
  amount: ['amount', 'transaction amount', 'amount inr', 'amount rs'],
  out: ['debit', 'withdrawal', 'withdrawal amt', 'withdrawal amount', 'debit amount', 'paid out', 'withdrawals', 'withdrawal amount inr'],
  in: ['credit', 'deposit', 'deposit amt', 'deposit amount', 'credit amount', 'paid in', 'deposits', 'deposit amount inr'],
  type: ['type', 'dr cr', 'cr dr', 'debit credit', 'kind'],
  ref: ['reference', 'ref no', 'chq ref no', 'transaction id', 'utr', 'ref'],
  currency: ['currency'], category: ['category'], account: ['account'], note: ['note', 'notes'],
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function readDay(text: string, monthFirst: boolean): string | null {
  const s = text.trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  const build = (y: number, mo: number, d: number) => {
    const day = `${y < 100 ? 2000 + y : y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return daysIn(day.slice(0, 7)) >= d && mo >= 1 && mo <= 12 && d >= 1 ? day : null;
  };
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/.exec(s);
  if (m) return monthFirst ? build(Number(m[3]), Number(m[1]), Number(m[2])) : build(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ,]+(\d{2,4})/i.exec(s);
  return m ? build(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1])) : null;
}

/** Read a bank's CSV statement. Rows that are not payments, such as balances, are counted as skipped. */
export function expensesFromCsv(text: string, currency: string, monthFirst?: boolean): { found: NewExpense[]; skipped: number; monthFirst: boolean; unsure: boolean } {
  const rows = parseCsv(text);
  const clean = (h: string) => h.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  // Banks put the account's details above the table.
  const at = rows.findIndex((r) => { const names = r.map(clean); return names.some((n) => COLUMNS.day.includes(n)) && names.some((n) => [...COLUMNS.amount, ...COLUMNS.out].includes(n)); });
  if (at < 0) throw new Error('No date and amount columns were found. Download your statement as CSV and try again.');
  const names = rows[at].map(clean);
  const index = Object.fromEntries(Object.entries(COLUMNS).map(([k, options]) => [k, options.map((o) => names.indexOf(o)).find((i) => i >= 0) ?? -1])) as Record<keyof typeof COLUMNS, number>;
  const body = rows.slice(at + 1);
  const cell = (r: string[], k: keyof typeof COLUMNS) => (index[k] >= 0 ? (r[index[k]] ?? '').trim() : '');
  const parts = body.flatMap((r) => { const m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/.exec(cell(r, 'day')); return m ? [[Number(m[1]), Number(m[2])]] : []; });
  const dayFirstSure = parts.some(([a]) => a > 12);
  const monthFirstSure = parts.some(([, b]) => b > 12);
  const order = monthFirst ?? (monthFirstSure && !dayFirstSure);

  const single = body.map((r) => parseAmount(cell(r, 'amount')) ?? 0);
  // Many banks write spending as a negative number and income as a positive one.
  const signed = single.some((n) => n < 0);

  let skipped = 0;
  const found = body.flatMap((r): NewExpense[] => {
    const day = readDay(cell(r, 'day'), order);
    const out = parseAmount(cell(r, 'out'));
    const into = parseAmount(cell(r, 'in'));
    const plain = parseAmount(cell(r, 'amount'));
    const type = cell(r, 'type').toLowerCase();
    let kind: ExpenseKind = 'expense';
    let amount = 0;
    if (out) amount = Math.abs(out);
    else if (into) { amount = Math.abs(into); kind = 'income'; }
    else if (plain) {
      amount = Math.abs(plain);
      if (/refund/.test(type)) kind = 'refund';
      else if (/transfer/.test(type)) kind = 'transfer';
      else if (/^cr|credit|income|deposit/.test(type) || /\bcr\b/i.test(cell(r, 'amount')) || (!type && signed && plain > 0)) kind = 'income';
    }
    const made = cleanExpense({
      merchant: cell(r, 'merchant'), amount, day, kind, currency: /^[A-Z]{3}$/.test(cell(r, 'currency')) ? cell(r, 'currency') : currency,
      category: cell(r, 'category'), account: cell(r, 'account'), ref: cell(r, 'ref'), note: cell(r, 'note'),
    });
    if (!made) skipped++;
    return made ? [made] : [];
  });
  return { found, skipped, monthFirst: order, unsure: parts.length > 0 && !dayFirstSure && !monthFirstSure };
}

/** A leading apostrophe keeps spreadsheet apps from running a shop's name as a formula. */
const csvCell = (v: string) => { const s = /^[=+\-@\t]/.test(v) ? `'${v}` : v; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function expensesToCsv(list: ExpenseEntry[]): string {
  const rows = [...list].sort((a, b) => a.fields.day.localeCompare(b.fields.day)).map((e) => [e.fields.day, e.title, e.fields.amount, e.fields.currency, kindOf(e), categoryOf(e), e.fields.account ?? '', e.fields.ref ?? '', e.notes]);
  return [['Date', 'Merchant', 'Amount', 'Currency', 'Type', 'Category', 'Account', 'Reference', 'Notes'], ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
