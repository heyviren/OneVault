import { safeHref } from './health';
import { parseTotp } from './totp';
import type { Entry, LoginEntry } from './types';

const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

function otpauth(e: LoginEntry): string {
  const text = e.totp.trim();
  if (!text || !parseTotp(text)) return '';
  return /^otpauth:/i.test(text) ? text : `otpauth://totp/${encodeURIComponent(e.title)}?secret=${text.replace(/[\s-]/g, '').toUpperCase()}`;
}

/** Logins as an unencrypted CSV in the layout Apple Passwords or Google Password Manager imports. */
export function loginsToCsv(entries: Entry[], target: 'apple' | 'google'): string {
  const logins = entries.filter((e): e is LoginEntry => e.type === 'login' && !e.deletedAt && !!e.password);
  const rows = logins.map((e) => {
    const url = safeHref(e.url) ?? '';
    return target === 'apple' ? [e.title, url, e.username, e.password, e.notes, otpauth(e)] : [e.title, url, e.username, e.password, e.notes];
  });
  const header = target === 'apple' ? ['Title', 'URL', 'Username', 'Password', 'Notes', 'OTPAuth'] : ['name', 'url', 'username', 'password', 'note'];
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
