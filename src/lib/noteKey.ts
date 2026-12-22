import { decryptJson, encryptJson, fromBase64, toBase64, type EncryptedPayload } from './crypto.js';
import type { DropKey } from './dropbox.js';

// The key for notes shared with assistants. It opens those copies only, never the vault: it is derived
// one-way from the vault's delivery key, and each link carries it encrypted with the link's token.

export interface SharedNote {
  /** Repeated inside the ciphertext so stored notes can't be swapped for one another. */
  id: string;
  title: string;
  body: string;
}

async function derive(secret: Uint8Array<ArrayBuffer>, info: string): Promise<Uint8Array<ArrayBuffer>> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(info) };
  return new Uint8Array(await crypto.subtle.deriveBits(params, base, 256));
}

const aesKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const rawNotesKey = (key: DropKey) => derive(new TextEncoder().encode(key.privateKey.d), 'onevault-shared-notes');
const linkKey = async (token: string) => aesKey(await derive(new TextEncoder().encode(token), 'onevault-link'));

export const notesKey = async (key: DropKey) => aesKey(await rawNotesKey(key));

export const wrapNotesKey = async (token: string, key: DropKey): Promise<EncryptedPayload> =>
  encryptJson(await linkKey(token), toBase64(await rawNotesKey(key)));

export const unwrapNotesKey = async (token: string, wrapped: EncryptedPayload): Promise<CryptoKey> =>
  aesKey(fromBase64(await decryptJson<string>(await linkKey(token), wrapped)));

export const lockNote = (key: CryptoKey, note: SharedNote) => encryptJson(key, note);

/** Throws if the key is wrong or the note is not the one asked for. */
export async function unlockNote(key: CryptoKey, id: string, payload: EncryptedPayload): Promise<SharedNote> {
  const note = await decryptJson<SharedNote>(key, payload);
  if (note.id !== id) throw new Error('Note does not match its id.');
  return { id, title: String(note.title ?? ''), body: String(note.body ?? '') };
}
