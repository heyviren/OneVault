import { decryptJson, encryptJson, fromBase64, randomBytes, toBase64, type EncryptedPayload, type KdfParams } from './crypto';
import type { EmergencyKey, VaultData } from './types';
import { openWithSession } from './vault';

// Emergency access. A contact's link holds two secrets: a token, which the server uses to find the request,
// and a key, which stays after the "#" and never reaches it. The server gives out the wrapped vault key only
// after the waiting time, and it is useless without the link's key.

const toUrl = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const fromUrl = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/'));
const linkKey = (key: string) => crypto.subtle.importKey('raw', fromUrl(key), 'AES-GCM', false, ['encrypt', 'decrypt']);

export const newEmergencyKey = (): EmergencyKey => ({ id: crypto.randomUUID(), token: toUrl(randomBytes(32)), key: toUrl(randomBytes(32)) });

export async function hashToken(token: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Encrypt the vault key for one contact. This is the vault key only: it can't sign in or change anything. */
export async function wrapVaultKey(contact: EmergencyKey, masterPassword: string, kdf: KdfParams): Promise<EncryptedPayload> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(masterPassword), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: kdf.hash, iterations: kdf.iterations, salt: fromBase64(kdf.salt) }, base, 256);
  return encryptJson(await linkKey(contact.key), toBase64(new Uint8Array(bits)));
}

export async function openEmergencyVault(link: EmergencyLink, wrapped: EncryptedPayload, payload: EncryptedPayload): Promise<VaultData> {
  const raw = fromBase64(await decryptJson<string>(await linkKey(link.key), wrapped));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  const kdf: KdfParams = { name: 'PBKDF2', hash: 'SHA-256', iterations: 0, salt: '' }; // not needed to read
  return openWithSession({ key, kdf }, { format: 'onevault', version: 1, kdf, payload });
}

export type EmergencyLink = Pick<EmergencyKey, 'token' | 'key'>;
export const emergencyUrl = (origin: string, l: EmergencyLink) => `${origin}/#emergency/${l.token}/${l.key}`;

export function parseEmergencyUrl(hash: string): EmergencyLink | null {
  const m = /^#emergency\/([\w-]{43})\/([\w-]{43})$/.exec(hash);
  return m && { token: m[1], key: m[2] };
}

/** When a contact who asked gets in, or null if nobody asked. */
export const opensAt = (c: { requested_at: string | null; wait_days: number }) => (c.requested_at ? Date.parse(c.requested_at) + c.wait_days * 86_400_000 : null);
