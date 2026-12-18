import { decryptJson, deriveKey, encryptJson, newKdfParams, type EncryptedPayload, type KdfParams } from './crypto';
import { DEFAULT_SETTINGS, type VaultData } from './types';

const STORAGE_KEY = 'onevault:v1';

export interface VaultFile {
  format: 'onevault';
  version: 1;
  kdf: KdfParams;
  payload: EncryptedPayload;
}

export interface Session {
  key: CryptoKey;
  kdf: KdfParams;
}

export function isVaultFile(x: unknown): x is VaultFile {
  const v = x as VaultFile;
  return !!v && v.format === 'onevault' && v.version === 1 && !!v.kdf?.salt && !!v.payload?.iv && !!v.payload?.data;
}

export function loadVaultFile(): VaultFile | null {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return isVaultFile(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function hasVault(): boolean {
  return loadVaultFile() !== null;
}

export async function sealVault(session: Session, data: VaultData): Promise<VaultFile> {
  return { format: 'onevault', version: 1, kdf: session.kdf, payload: await encryptJson(session.key, data) };
}

export async function saveVault(session: Session, data: VaultData): Promise<void> {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(await sealVault(session, data)));
}

export async function createVault(password: string): Promise<{ session: Session; data: VaultData }> {
  const kdf = newKdfParams();
  const session = { key: await deriveKey(password, kdf), kdf };
  const data: VaultData = { entries: [], settings: { ...DEFAULT_SETTINGS } };
  await saveVault(session, data);
  return { session, data };
}

/** Throws if the password is wrong (AES-GCM authentication fails). */
export async function openVaultFile(file: VaultFile, password: string): Promise<{ session: Session; data: VaultData }> {
  const key = await deriveKey(password, file.kdf);
  const data = await decryptJson<VaultData>(key, file.payload);
  data.settings = { ...DEFAULT_SETTINGS, ...data.settings };
  data.entries ??= [];
  return { session: { key, kdf: file.kdf }, data };
}

export async function changeMasterPassword(newPassword: string, data: VaultData): Promise<Session> {
  const kdf = newKdfParams();
  const session = { key: await deriveKey(newPassword, kdf), kdf };
  await saveVault(session, data);
  return session;
}

export function deleteVault(): void {
  localStorage.removeItem(STORAGE_KEY);
}
