import { cardExpiryTime } from './cards';
import { estimateStrength } from './password';
import { recordKind, renewsItself } from './records';
import type { Entry, LoginEntry } from './types';

export interface Health {
  weak: Set<string>;
  reused: Set<string>;
  /** Passwords not changed for over a year. */
  old: Set<string>;
  /** Cards and documents that have expired or will within 60 days. */
  expiring: Set<string>;
  /** Logins saved with an address that is not encrypted. */
  insecure: Set<string>;
}

const DAY = 86_400_000;

/** When a card or identity document expires, if known. */
export function expiryTime(e: Entry): number | null {
  if (e.type === 'card') return cardExpiryTime(e.expiry);
  if (e.type === 'identity' && e.documentExpiry) return new Date(`${e.documentExpiry}T23:59:59`).getTime() || null;
  if (e.type === 'record') {
    // Nothing to act on: it renews by itself, and Today and the calendar show when.
    if (renewsItself(e)) return null;
    const date = recordKind(e).fields.filter((f) => f.expires).map((f) => e.fields[f.key]).find(Boolean);
    return date ? new Date(`${date}T23:59:59`).getTime() || null : null;
  }
  return null;
}

/** Where many sites send people to change their password (a W3C standard address). */
export function changePasswordUrl(url: string): string | null {
  const href = url.trim() && safeHref(url.trim());
  return href && href.startsWith('https:') ? new URL('/.well-known/change-password', href).href : null;
}

/** Entries in the trash or archive are ignored. */
export function analyzeHealth(all: Entry[], now = Date.now()): Health {
  const entries = all.filter((e) => !e.deletedAt && !e.archivedAt);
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
  const insecure = new Set(logins.filter((e) => /^http:\/\/(?!localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^/]*\.local\b)/i.test(e.url.trim())).map((e) => e.id));
  return { weak, reused, old, expiring, insecure };
}

/** Out of 100, or null without passwords. A login loses points for its worst problem only. */
export function securityScore(entries: Entry[], health: Health, no2fa: Set<string>, breached: Set<string> | null): number | null {
  const logins = entries.filter((e) => e.type === 'login' && !e.deletedAt && !e.archivedAt && e.password);
  const lost = logins.reduce((sum, { id }) => {
    if (breached?.has(id) || health.weak.has(id)) return sum + 1;
    if (health.reused.has(id)) return sum + 0.7;
    return sum + (no2fa.has(id) || health.old.has(id) ? 0.2 : 0);
  }, 0);
  return logins.length ? Math.round(100 * (1 - lost / logins.length)) : null;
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
