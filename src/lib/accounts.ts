// The users who have opened a vault on this device. Only their emails are stored here; each one has
// a separate account, encryption key, session, offline copy and Face ID / fingerprint unlock.
const KEY = 'onevault-users';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function listUsers(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember a user, most recent first. */
export function rememberUser(email: string): void {
  localStorage.setItem(KEY, JSON.stringify([email, ...listUsers().filter((e) => e !== email)]));
}

export function forgetUser(email: string): void {
  localStorage.setItem(KEY, JSON.stringify(listUsers().filter((e) => e !== email)));
}
