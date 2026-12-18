import { estimateStrength } from './password';
import type { Entry, LoginEntry } from './types';

export interface Health {
  weak: Set<string>;
  reused: Set<string>;
}

export function analyzeHealth(entries: Entry[]): Health {
  const logins = entries.filter((e): e is LoginEntry => e.type === 'login' && e.password.length > 0);
  const weak = new Set(logins.filter((e) => estimateStrength(e.password).score < 2).map((e) => e.id));
  const byPassword = new Map<string, string[]>();
  for (const e of logins) byPassword.set(e.password, [...(byPassword.get(e.password) ?? []), e.id]);
  const reused = new Set([...byPassword.values()].filter((ids) => ids.length > 1).flat());
  return { weak, reused };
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
