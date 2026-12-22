import { storeDelete, storeGet, storeSet } from './store';
import { isVaultFile, type VaultFile } from './vault';

// Encrypted copies kept on this device, separately for each user:
//   cache:   the last synced vault, so it opens without internet
//   pending: edits that could not reach the server before the vault locked
const cacheKey = (email: string) => `cache:${email}`;
const pendingKey = (email: string) => `pending:${email}`;

export interface CachedVault {
  file: VaultFile;
  revision: number;
}

export async function saveCache(email: string, cached: CachedVault): Promise<void> {
  // Offline access is a convenience: never let a full disk or private mode break syncing.
  await storeSet(cacheKey(email), cached).catch(() => {});
}

export async function loadCache(email: string): Promise<CachedVault | null> {
  const c = (await storeGet(cacheKey(email)).catch(() => null)) as CachedVault | null;
  return c && isVaultFile(c.file) ? c : null;
}

export const savePending = (email: string, file: VaultFile) => storeSet(pendingKey(email), file);

export async function loadPending(email: string): Promise<VaultFile | null> {
  const file = await storeGet(pendingKey(email)).catch(() => null);
  return isVaultFile(file) ? file : null;
}

export const clearPending = (email: string) => storeDelete(pendingKey(email)).catch(() => {});
export const clearCache = (email: string) => storeDelete(cacheKey(email)).catch(() => {});
