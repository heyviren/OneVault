import { decryptJson, encryptJson, fromBase64, randomBytes, toBase64, type EncryptedPayload } from './crypto';

// Face ID, Touch ID, Android fingerprint/face and Windows Hello, through a passkey.
//
// The passkey's PRF extension returns a secret that only exists after the device has verified the
// person. That secret encrypts the master password on this device. There is no stored flag to
// flip: without the passkey, what is saved here is useless.

interface Saved {
  credentialId: string;
  salt: string;
  payload: EncryptedPayload;
}

const storageKey = (email: string) => `onevault-biometric:${email}`;

export class BiometricUnsupported extends Error {
  constructor() {
    super('This device or browser is too old for secure biometric unlock. It needs iOS 18, macOS 15, an up-to-date Windows 11, or Chrome on Android.');
  }
}

export function biometricName(ua = navigator.userAgent, touchPoints = navigator.maxTouchPoints): string {
  if (/iPhone/.test(ua)) return 'Face ID';
  // iPadOS reports itself as a Mac, but has a touch screen.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return 'Face ID or Touch ID';
  if (/Macintosh/.test(ua)) return 'Touch ID';
  if (/Android/.test(ua)) return 'fingerprint';
  if (/Windows/.test(ua)) return 'Windows Hello';
  return 'biometrics';
}

export async function biometricAvailable(): Promise<boolean> {
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export const biometricEnabled = (email: string) => localStorage.getItem(storageKey(email)) !== null;
export const disableBiometric = (email: string) => localStorage.removeItem(storageKey(email));

async function wrappingKey(secret: BufferSource, email: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const info = new TextEncoder().encode(`onevault-biometric|${email}`);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function readSecret(credentialId: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<BufferSource> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [{ type: 'public-key', id: credentialId, transports: ['internal'] }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salt } } },
    },
  })) as PublicKeyCredential | null;
  const secret = assertion?.getClientExtensionResults().prf?.results?.first;
  if (!secret) throw new BiometricUnsupported();
  return secret;
}

/** Call straight from a click: browsers only show the prompt in response to one. */
export async function enableBiometric(email: string, masterPassword: string): Promise<void> {
  const salt = randomBytes(32);
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'OneVault' },
      user: { id: randomBytes(16), name: email, displayName: email },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      extensions: { prf: { eval: { first: salt } } },
    },
  })) as PublicKeyCredential | null;
  if (!credential) throw new Error('Setup was cancelled.');
  const prf = credential.getClientExtensionResults().prf;
  if (!prf?.enabled && !prf?.results) throw new BiometricUnsupported();
  const id = new Uint8Array(credential.rawId);
  // Some platforms only return the secret when signing in, which takes a second prompt.
  const secret = prf.results?.first ?? (await readSecret(id, salt));
  const saved: Saved = { credentialId: toBase64(id), salt: toBase64(salt), payload: await encryptJson(await wrappingKey(secret, email), masterPassword) };
  localStorage.setItem(storageKey(email), JSON.stringify(saved));
}

/** Prompt for the face or fingerprint and return the master password. */
export async function unlockWithBiometric(email: string): Promise<string> {
  const saved = JSON.parse(localStorage.getItem(storageKey(email)) ?? 'null') as Saved | null;
  if (!saved) throw new Error('Biometric unlock is not set up on this device.');
  const secret = await readSecret(fromBase64(saved.credentialId), fromBase64(saved.salt));
  return decryptJson<string>(await wrappingKey(secret, email), saved.payload);
}

/** Turn WebAuthn's cryptic errors into something readable. */
export function biometricError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') return 'Cancelled. Try again, or use your master password.';
  // Decryption failures come with an empty message.
  if (err instanceof DOMException && err.name === 'OperationError') return 'That did not match this user. Use your master password, then turn biometric unlock off and on again in Settings.';
  return err instanceof Error && err.message ? err.message : 'Biometric unlock failed.';
}
