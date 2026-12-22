import { cardExpiryTime } from './cards';
import { estimateStrength } from './password';
import type { Entry, LoginEntry } from './types';

export interface Health {
  weak: Set<string>;
  reused: Set<string>;
  /** Passwords not changed for over a year. */
  old: Set<string>;
  /** Cards and documents that have expired or will within 60 days. */
  expiring: Set<string>;
}

const DAY = 86_400_000;

/** When a card or identity document expires, if known. */
export function expiryTime(e: Entry): number | null {
  if (e.type === 'card') return cardExpiryTime(e.expiry);
  if (e.type === 'identity' && e.documentExpiry) return new Date(`${e.documentExpiry}T23:59:59`).getTime() || null;
  return null;
}

/** Entries in the trash are ignored. */
export function analyzeHealth(all: Entry[], now = Date.now()): Health {
  const entries = all.filter((e) => !e.deletedAt);
  const logins = entries.filter((e): e is LoginEntry => e.type === 'login' && e.password.length > 0);
  const weak = new Set(logins.filter((e) => estimateStrength(e.password).score < 2).map((e) => e.id));
  const byPassword = new Map<string, string[]>();
  for (const e of logins) byPassword.set(e.password, [...(byPassword.get(e.password) ?? []), e.id]);
  const reused = new Set([...byPassword.values()].filter((ids) => ids.length > 1).flat());
  const old = new Set(logins.filter((e) => now - (e.passwordChangedAt ?? e.createdAt) > 365 * DAY).map((e) => e.id));
  const expiring = new Set(
    entries
      .filter((e) => {
        const t = expiryTime(e);
        return t !== null && t - now < 60 * DAY;
      })
      .map((e) => e.id),
  );
  return { weak, reused, old, expiring };
}

export function hostOf(url: string): string {
  if (!url) return '';
  try {
    return new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function safeHref(url: string): string | null {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}
