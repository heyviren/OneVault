import { normalizeEmail } from './accounts';
import { disableBiometric } from './biometric';
import { ConflictError, deriveAuthSecret, openCloud, openRecovery, type Cloud, type RecoveryRow } from './cloud';
import { decryptJson, deriveKeyBytes, encryptJson, randomBytes, toBase64, fromBase64, type EncryptedPayload, type KdfParams } from './crypto';
import { newDropKey, openSealed, sealTo } from './dropbox';
import { hashToken, wrapVaultKey } from './emergency';
import { clearPending, loadPending, saveCache } from './localVault';
import { mergeVaults } from './merge';
import type { RecoveryKey, VaultData } from './types';
import { newSession, openWithSession, sealVault, type Session, type VaultFile } from './vault';

// Recovery code. The code gives a token, which finds the user's row on the server, and a key, which never
// leaves the device. The key opens a private key, and that opens the sealed sign-in secret and vault key.
// The matching public key is kept in the vault, so a password change can seal the new secrets for the same
// code without the code being stored anywhere, not even in the vault, where an emergency contact could read it.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, which are easily misread
const BODY = 28; // 140 random bits: far too many to guess, so no slow key derivation is needed
const CHECK = 2;
const INFO = 'onevault-recovery';

async function checkChars(body: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`onevault-recovery-check|${body}`)));
  return [...hash.slice(0, CHECK)].map((b) => ALPHABET[b & 31]).join('');
}

export async function newRecoveryCode(): Promise<string> {
  const body = [...randomBytes(BODY)].map((b) => ALPHABET[b & 31]).join('');
  return (body + (await checkChars(body))).match(/.{5}/g)!.join('-');
}

/** Tidy up what was typed. Throws a helpful message when it can't be a code. */
export async function parseRecoveryCode(text: string): Promise<string> {
  const code = text.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== BODY + CHECK) throw new Error(`A recovery code has ${BODY + CHECK} letters and numbers. This one has ${code.length}.`);
  if ((await checkChars(code.slice(0, BODY))) !== code.slice(BODY)) throw new Error('There is a typing mistake in the code. Check it against your copy.');
  return code;
}

async function codeKeys(code: string): Promise<{ token: string; key: CryptoKey }> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code.slice(0, BODY)), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (use: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(`${INFO}-${use}`) });
  return {
    token: toBase64(new Uint8Array(await crypto.subtle.deriveBits(from('token'), base, 256))),
    key: await crypto.subtle.deriveKey(from('key'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  };
}

/** What the code opens. While a password change is under way there are two of each, and either may be the right one. */
export interface Access {
  email: string;
  auth: string[];
  keys: string[];
}

export async function accessFor(email: string, password: string, kdf: KdfParams): Promise<Access> {
  const [auth, key] = await Promise.all([deriveAuthSecret(email, password), deriveKeyBytes(password, kdf)]);
  return { email: normalizeEmail(email), auth: [auth], keys: [toBase64(key)] };
}
const both = (a: Access, b: Access): Access => ({ email: a.email, auth: [...a.auth, ...b.auth], keys: [...a.keys, ...b.keys] });

/** Everything to store for a new code. Nothing in it reveals the code. */
export async function lockRecovery(code: string, access: Access, kdf: KdfParams): Promise<{ row: RecoveryRow; key: RecoveryKey }> {
  const { token, key } = await codeKeys(await parseRecoveryCode(code));
  const pair = await newDropKey();
  const id = crypto.randomUUID();
  return {
    row: { p_id: id, p_token_hash: await hashToken(token), p_locked_key: await encryptJson(key, pair.privateKey), p_sealed: await sealTo(pair.publicKey, access, INFO), p_key_salt: kdf.salt },
    key: { id, publicKey: pair.publicKey, changedAt: Date.now() },
  };
}

/**
 * Keep the code working across a password change. Call the returned function once the change is complete.
 * Throws, before anything has changed, if the server can't be reached.
 */
export async function carryRecovery(cloud: Cloud, recovery: { id: string; publicKey: JsonWebKey }, before: Access, after: Access, oldSalt: string, newSalt: string): Promise<() => Promise<void>> {
  await cloud.resealRecovery(recovery.id, await sealTo(recovery.publicKey, both(before, after), INFO), oldSalt);
  return async () => {
    await cloud.resealRecovery(recovery.id, await sealTo(recovery.publicKey, after, INFO), newSalt).catch(() => {});
  };
}

export interface Recovery {
  id: string;
  publicKey: JsonWebKey;
  access: Access;
}

export async function openRecoveryCode(text: string): Promise<Recovery> {
  const { token, key } = await codeKeys(await parseRecoveryCode(text));
  const row = await openRecovery(token);
  const damaged = () => { throw new Error('This code could not be opened. Make sure you use your newest one.'); };
  const privateKey = await decryptJson<JsonWebKey>(key, row.locked_key as EncryptedPayload).catch(damaged);
  const access = await openSealed<Access>(privateKey, row.sealed, INFO).catch(damaged);
  return { id: row.id, publicKey: privateKey, access };
}

async function openWithAny(keys: string[], file: VaultFile): Promise<{ raw: string; data: VaultData } | null> {
  for (const raw of keys) {
    const key = await crypto.subtle.importKey('raw', fromBase64(raw), 'AES-GCM', false, ['decrypt']);
    const data = await openWithSession({ key, kdf: file.kdf }, file).catch(() => null);
    if (data) return { raw, data };
  }
  return null;
}

/** Set a new master password. If it stops halfway, the same code works again. */
export async function resetPassword({ id, publicKey, access }: Recovery, newPassword: string): Promise<Cloud> {
  const { email } = access;
  const cloud = openCloud(email);
  let auth = '';
  for (const secret of access.auth) if (!auth && (await cloud.signInWithSecret(secret))) auth = secret;
  if (!auth) throw new Error('This code is out of date. Your master password was changed after it was made.');

  let revision = 0;
  let oldKey = '';
  let salt = '';
  const pull = async (): Promise<VaultData> => {
    const remote = await cloud.fetchVault();
    if (!remote) throw new Error('This account has no vault to recover.');
    const opened = await openWithAny(access.keys, remote.file);
    if (!opened) throw new Error('This code can no longer open your vault.');
    revision = remote.revision;
    oldKey = opened.raw;
    salt = remote.file.kdf.salt;
    return opened.data;
  };
  let data = await pull();
  // Edits this device could not sync before it was locked.
  const pending = await loadPending(email);
  const edits = pending && (await openWithAny(access.keys, pending));

  const session: Session = await newSession(newPassword);
  const after = await accessFor(email, newPassword, session.kdf);
  const finish = await carryRecovery(cloud, { id, publicKey }, { email, auth: [auth], keys: [oldKey] }, after, salt, session.kdf.salt);
  await cloud.changeSecret(newPassword);
  for (let attempt = 0; ; attempt++) {
    if (edits) data = mergeVaults(edits.data, data);
    // An older version of the app may have dropped the public key.
    if (data.settings.recovery?.id !== id) data = { ...data, settings: { ...data.settings, recovery: { id, publicKey: publicOnly(publicKey), changedAt: Date.now() } } };
    try {
      const file = await sealVault(session, data);
      await saveCache(email, { file, revision: await cloud.pushVault(file, revision) });
      break;
    } catch (err) {
      if (err instanceof ConflictError && attempt < 4) data = await pull();
      else throw new Error('The connection dropped before this was finished. Your items are safe: use the same code again.');
    }
  }
  await finish();
  if (edits) await clearPending(email); // edits that could not be opened are left alone
  disableBiometric(email); // it holds the old password
  for (const contact of data.emergency ?? []) {
    await wrapVaultKey(contact, newPassword, session.kdf).then((w) => cloud.rewrapEmergencyKey(contact.id, w, session.kdf.salt)).catch(() => {});
  }
  return cloud;
}

const publicOnly = ({ kty, crv, x, y }: JsonWebKey): JsonWebKey => ({ kty, crv, x, y });
