import { decryptJson, encryptJson, type EncryptedPayload } from './crypto.js';

// One-way delivery into the vault. Anyone with the public key can seal a note (ephemeral ECDH P-256,
// then AES-256-GCM); only the private key, which never leaves the encrypted vault, can open it.

export interface DropKey {
  publicKey: JsonWebKey;
  privateKey: JsonWebKey;
  createdAt: number;
}

export interface Sealed extends EncryptedPayload {
  epk: JsonWebKey;
}

export interface DroppedNote {
  title: string;
  body: string;
  from: string;
  /** Set when an assistant sent expenses. Checked before use; the title and body say the same for older versions of the app. */
  expenses?: unknown[];
  /** Set when an assistant sent subscriptions. Checked before use, like expenses. */
  subscriptions?: unknown[];
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

// Keep only the public numbers, whatever else the JWK carries.
const publicPart = ({ kty, crv, x, y }: JsonWebKey): JsonWebKey => ({ kty, crv, x, y });

async function sharedKey(privateKey: CryptoKey, publicKey: JsonWebKey, use: KeyUsage, label: string): Promise<CryptoKey> {
  const pub = await crypto.subtle.importKey('jwk', publicPart(publicKey), CURVE, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
  const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const info = new TextEncoder().encode(label);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, base, { name: 'AES-GCM', length: 256 }, false, [use]);
}

export async function newDropKey(): Promise<DropKey> {
  const pair = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    publicKey: publicPart(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
    createdAt: Date.now(),
  };
}

/** Encrypt something that only the holder of the private key can open. The label keeps different uses apart. */
export async function sealTo(publicKey: JsonWebKey, value: unknown, label: string): Promise<Sealed> {
  const once = (await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair;
  const payload = await encryptJson(await sharedKey(once.privateKey, publicKey, 'encrypt', label), value);
  return { ...payload, epk: publicPart(await crypto.subtle.exportKey('jwk', once.publicKey)) };
}

export async function openSealed<T>(privateKey: JsonWebKey, sealed: Sealed, label: string): Promise<T> {
  const priv = await crypto.subtle.importKey('jwk', privateKey, CURVE, false, ['deriveBits']);
  return decryptJson<T>(await sharedKey(priv, sealed.epk, 'decrypt', label), sealed);
}

const DROP = 'onevault-drop';
export const sealNote = (publicKey: JsonWebKey, note: DroppedNote): Promise<Sealed> => sealTo(publicKey, note, DROP);

/** Returns null if none of the keys fit. */
export async function openNote(keys: DropKey[], sealed: Sealed): Promise<DroppedNote | null> {
  for (const key of keys) {
    try {
      return await openSealed<DroppedNote>(key.privateKey, sealed, DROP);
    } catch {
      // Try the next key.
    }
  }
  return null;
}
