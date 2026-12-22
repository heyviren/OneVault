import type { VaultData } from '../src/lib/types';

/** Only what filling needs. Held in memory by the browser (storage.session), never written to disk. */
export interface FillLogin {
  id: string;
  title: string;
  url: string;
  username: string;
  password: string;
  totp: string;
}

export interface OpenVault {
  email: string;
  logins: FillLogin[];
  lockMinutes: number;
  expires: number;
}

export const LOCK_ALARM = 'lock';
const KEY = 'open';
/** "Never" in the app's settings still locks the extension eventually. */
const MAX_MINUTES = 12 * 60;

export async function openSession(email: string, data: VaultData): Promise<OpenVault> {
  const logins = data.entries.flatMap((e) =>
    e.type === 'login' && !e.deletedAt && !e.archivedAt
      ? [{ id: e.id, title: e.title, url: e.url, username: e.username, password: e.password, totp: e.totp }]
      : [],
  );
  return keepOpen({ email, logins, lockMinutes: data.settings.autoLockMinutes || MAX_MINUTES, expires: 0 });
}

/** Restart the auto-lock countdown. */
export async function keepOpen(vault: OpenVault): Promise<OpenVault> {
  const next = { ...vault, expires: Date.now() + vault.lockMinutes * 60_000 };
  await chrome.storage.session.set({ [KEY]: next });
  await chrome.alarms.create(LOCK_ALARM, { when: next.expires });
  return next;
}

export async function lockSession(): Promise<void> {
  await chrome.storage.session.remove(KEY);
  await chrome.alarms.clear(LOCK_ALARM);
}

export async function currentSession(): Promise<OpenVault | null> {
  const vault = (await chrome.storage.session.get(KEY))[KEY] as OpenVault | undefined;
  if (!vault) return null;
  if (Date.now() >= vault.expires) {
    await lockSession();
    return null;
  }
  return keepOpen(vault);
}
