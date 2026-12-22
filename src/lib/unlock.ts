import { normalizeEmail, rememberUser } from './accounts';
import { OfflineError, openCloud, type Cloud } from './cloud';
import { clearCache, loadCache, loadPending, saveCache } from './localVault';
import { mergeVaults } from './merge';
import type { VaultData } from './types';
import { emptyVault, newSession, openVaultFile, openWithSession, sealVault, type Session } from './vault';

export interface Unlocked {
  cloud: Cloud;
  session: Session;
  data: VaultData;
  revision: number;
  email: string;
  /** The data holds edits the server does not have yet. */
  unsaved: boolean;
  /** Opened from this device's copy because there is no connection. */
  offline: boolean;
}

/** Bring back edits this device could not sync before it locked. */
async function withPending(email: string, session: Session, data: VaultData) {
  const pending = await loadPending(email);
  // If the master password has changed since, they can no longer be decrypted.
  const edits = pending && (await openWithSession(session, pending).catch(() => null));
  return edits ? { data: mergeVaults(edits, data), unsaved: true } : { data, unsaved: false };
}

/** Sign in and open the user's vault, creating an empty one on first use. Works offline from the saved copy. */
export async function unlockVault(rawEmail: string, password: string, cloud = openCloud(rawEmail)): Promise<Unlocked> {
  const email = normalizeEmail(rawEmail);
  try {
    await cloud.signIn(password);
  } catch (err) {
    if (!(err instanceof OfflineError)) throw err;
    const cached = await loadCache(email);
    if (!cached) throw err;
    const { session, data } = await openVaultFile(cached.file, password).catch(() => {
      throw new Error('Incorrect master password.');
    });
    return { cloud, session, revision: cached.revision, email, offline: true, ...(await withPending(email, session, data)) };
  }

  const remote = await cloud.fetchVault();
  rememberUser(email);
  if (remote) {
    const { session, data } = await openVaultFile(remote.file, password).catch(() => {
      throw new Error('Signed in, but the vault could not be decrypted with this password.');
    });
    await saveCache(email, remote);
    return { cloud, session, revision: remote.revision, email, offline: false, ...(await withPending(email, session, data)) };
  }
  await clearCache(email);
  const session = await newSession(password);
  const data = emptyVault();
  const file = await sealVault(session, data);
  const revision = await cloud.pushVault(file, 0);
  await saveCache(email, { file, revision });
  return { cloud, session, data, revision, email, offline: false, unsaved: false };
}
