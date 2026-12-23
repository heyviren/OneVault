// What an expense may contain. Shared with the assistant connection, so it must not import app code.

export const CATEGORIES = [
  'Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Rent and home', 'Health', 'Entertainment', 'Subscriptions',
  'Travel', 'Education', 'Family and gifts', 'Loans and EMI', 'Fees and taxes', 'Cash', 'Other',
] as const;

/** Transfers between the user's own accounts, card bill payments included, are kept but never counted. */
export const EXPENSE_KINDS = { expense: 'Spent', refund: 'Refund', income: 'Income', transfer: 'Own transfer' } as const;
export type ExpenseKind = keyof typeof EXPENSE_KINDS;

export interface NewExpense {
  merchant: string;
  amount: number;
  currency: string;
  /** YYYY-MM-DD */
  day: string;
  kind: ExpenseKind;
  category?: string;
  account?: string;
  /** Identifies the payment in the email or statement it came from, so it is never added twice. */
  ref?: string;
  note?: string;
}

export function isRealDay(day: unknown): day is string {
  if (typeof day !== 'string' || !/^(19|20)\d\d-\d\d-\d\d$/.test(day)) return false;
  const d = new Date(`${day}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** Card and account numbers are cut to their last four digits, whatever was sent. */
export const maskNumbers = (s: string) => s.replace(/\d(?:[ -]?\d){6,}/g, (n) => `••${n.replace(/\D/g, '').slice(-4)}`);

/** Check an expense that came from outside the app. Null if it makes no sense. */
export function cleanExpense(v: unknown): NewExpense | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const amount = typeof x.amount === 'number' ? Math.round(x.amount * 100) / 100 : 0;
  if (!(amount > 0 && amount < 1e11) || !isRealDay(x.day) || typeof x.currency !== 'string' || !/^[A-Z]{3}$/.test(x.currency)) return null;
  return {
    merchant: maskNumbers(text(x.merchant, 120)) || 'Unknown', amount, currency: x.currency, day: x.day,
    kind: typeof x.kind === 'string' && Object.hasOwn(EXPENSE_KINDS, x.kind) ? (x.kind as ExpenseKind) : 'expense',
    category: text(x.category, 40), account: maskNumbers(text(x.account, 40)), ref: text(x.ref, 200), note: maskNumbers(text(x.note, 300)),
  };
}
