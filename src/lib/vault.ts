import { decryptJson, deriveKey, encryptJson, newKdfParams, type EncryptedPayload, type KdfParams } from './crypto';
import { DEFAULT_SETTINGS, emptyEntry, type Entry, type VaultData } from './types';

/** Portable encrypted vault: what is stored in Supabase and in backup files. */
export interface VaultFile {
  format: 'onevault';
  version: 1;
  kdf: KdfParams;
  payload: EncryptedPayload;
}

/** The in-memory unlocked key. Never persisted. */
export interface Session {
  key: CryptoKey;
  kdf: KdfParams;
}

export function isVaultFile(x: unknown): x is VaultFile {
  const v = x as VaultFile;
  return !!v && v.format === 'onevault' && v.version === 1 && !!v.kdf?.salt && !!v.payload?.iv && !!v.payload?.data;
}

export function emptyVault(): VaultData {
  return { entries: [], settings: { ...DEFAULT_SETTINGS }, deleted: {} };
}

export async function newSession(password: string): Promise<Session> {
  const kdf = newKdfParams();
  return { key: await deriveKey(password, kdf), kdf };
}

/** Expenses add up to thousands, so they are stored without their empty parts. normalize() puts those back. */
const slim = (e: Entry) => (e.type === 'record' && e.kind === 'expense' ? Object.fromEntries(Object.entries(e).filter(([, v]) => v !== '' && v !== false && !(Array.isArray(v) && !v.length))) : e);

export async function sealVault(session: Session, data: VaultData): Promise<VaultFile> {
  return { format: 'onevault', version: 1, kdf: session.kdf, payload: await encryptJson(session.key, { ...data, entries: data.entries.map(slim) }) };
}

/** Decrypt with an existing key; throws if the key doesn't match. */
export async function openWithSession(session: Session, file: VaultFile): Promise<VaultData> {
  return normalize(await decryptJson<VaultData>(session.key, file.payload));
}

/** Throws if the password is wrong (AES-GCM authentication fails). */
export async function openVaultFile(file: VaultFile, password: string): Promise<{ session: Session; data: VaultData }> {
  const session = { key: await deriveKey(password, file.kdf), kdf: file.kdf };
  return { session, data: await openWithSession(session, file) };
}

function normalize(data: VaultData): VaultData {
  return {
    // Fill in fields that did not exist when an older version saved the entry.
    entries: (data.entries ?? []).map((e) => ({ ...emptyEntry(e.type), ...(e.type === 'note' && { rich: false }), ...e }) as Entry),
    settings: { ...DEFAULT_SETTINGS, ...data.settings },
    deleted: data.deleted ?? {},
    ...(data.dropKeys && { dropKeys: data.dropKeys }),
    ...(data.emergency && { emergency: data.emergency }),
  };
}
