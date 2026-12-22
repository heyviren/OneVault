import { cardBrand } from './cards';
import { decryptJson, encryptJson, fromBase64, KDF_ITERATIONS, randomBytes, toBase64, type EncryptedPayload } from './crypto';
import { isSecret, recordKind } from './records';
import type { Entry } from './types';

// Share links. The item is encrypted on this device with a key that exists only in the part of the link
// after "#", which browsers never send to a server.

export interface SharedField {
  label: string;
  value: string;
  secret: boolean;
}

export interface SharedItem {
  title: string;
  fields: SharedField[];
  notes: string;
  rich: boolean;
}

export interface ShareLink {
  id: string;
  key: string;
  needsPassword: boolean;
}

const toUrl = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const fromUrl = (s: string) => fromBase64(s.replace(/-/g, '+').replace(/_/g, '/'));

/** Everything about an item that can be shared. Two-factor keys, old passwords and files never are. */
export function shareable(e: Entry): SharedField[] {
  const f = (label: string, value: string, secret = false): SharedField => ({ label, value, secret });
  const own: SharedField[] =
    e.type === 'login' ? [f('Username', e.username), f('Password', e.password, true), f('Website', e.url)]
    : e.type === 'card' ? [f('Cardholder', e.cardholder), f(cardBrand(e.number) || 'Card number', e.number, true), f('Expiry', e.expiry), f('Security code', e.cvv, true), f('PIN', e.pin, true)]
    : e.type === 'identity' ? [f('Full name', e.fullName), f('Email', e.email), f('Phone', e.phone), f('Date of birth', e.birthDate), f('Address', e.address), f('Document type', e.documentType), f('Document number', e.documentNumber, true), f('Document expiry', e.documentExpiry)]
    : e.type === 'bank' ? [f('Bank', e.bankName), f('Account holder', e.accountHolder), f('Account number', e.accountNumber, true), f('IFSC / routing / sort code', e.routingCode), f('SWIFT / BIC', e.swift), f('PIN', e.pin, true)]
    : e.type === 'record' ? recordKind(e).fields.map((x) => f(x.label, e.fields[x.key] ?? '', isSecret(x)))
    : [];
  return [...own, ...e.customFields.map((c) => f(c.label || 'Custom field', c.value, c.secret))].filter((x) => x.value);
}

async function shareKey(raw: Uint8Array<ArrayBuffer>, password: string): Promise<CryptoKey> {
  if (!password) return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  // Both the link and the password are needed: the link's key is the salt.
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: raw }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function sealShare(item: SharedItem, password = ''): Promise<{ link: ShareLink; payload: EncryptedPayload }> {
  const raw = randomBytes(32);
  const payload = await encryptJson(await shareKey(raw, password), item);
  return { link: { id: toUrl(randomBytes(16)), key: toUrl(raw), needsPassword: !!password }, payload };
}

/** Throws if the link or the password is wrong. */
export async function openSealedShare(link: ShareLink, payload: EncryptedPayload, password = ''): Promise<SharedItem> {
  return decryptJson<SharedItem>(await shareKey(fromUrl(link.key), password), payload);
}

export const shareUrl = (origin: string, l: ShareLink) => `${origin}/#share/${l.id}/${l.key}${l.needsPassword ? '/p' : ''}`;

export function parseShareUrl(hash: string): ShareLink | null {
  const m = /^#share\/([\w-]{22})\/([\w-]{43})(\/p)?$/.exec(hash);
  return m && { id: m[1], key: m[2], needsPassword: !!m[3] };
}
