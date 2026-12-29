// What a subscription from an assistant may contain. Shared with the assistant connection, so it must not import app code.

import { isRealDay, maskNumbers } from './expenseData.js';

/** Same choices as the Subscription form. */
export const SUBSCRIPTION_CYCLES = ['Does not repeat', 'Every week', 'Every month', 'Every 3 months', 'Every 6 months', 'Every year'] as const;

export interface NewSubscription {
  name: string;
  service: string;
  plan: string;
  price: string;
  cycle: string;
  renews: string;
  account: string;
  website: string;
  note: string;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

function webAddress(v: unknown): string {
  const s = text(v, 300);
  if (!s) return '';
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

/** "₹199", "$9.99", or "EUR 5" when the currency has no symbol here. */
export function priceText(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

/** Check a subscription that came from outside the app. Null if it makes no sense. */
export function cleanSubscription(v: unknown): NewSubscription | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const name = maskNumbers(text(x.name, 120));
  if (!name) return null;
  const amount = typeof x.amount === 'number' && x.amount > 0 && x.amount < 1e10 ? Math.round(x.amount * 100) / 100 : null;
  const currency = typeof x.currency === 'string' && /^[A-Z]{3}$/.test(x.currency) ? x.currency : '';
  const cycle = (SUBSCRIPTION_CYCLES as readonly string[]).includes(x.cycle as string) ? (x.cycle as string) : '';
  return {
    name,
    service: maskNumbers(text(x.service, 120)),
    plan: maskNumbers(text(x.plan, 120)),
    price: amount !== null && currency ? priceText(amount, currency) : '',
    cycle,
    renews: isRealDay(x.renews) ? x.renews : '',
    account: maskNumbers(text(x.account, 120)),
    website: webAddress(x.website),
    note: maskNumbers(typeof x.note === 'string' ? x.note.trim().slice(0, 1000) : ''),
  };
}
