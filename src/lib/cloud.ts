import { createClient } from '@supabase/supabase-js';
import { toBase64 } from './crypto';
import { isVaultFile, type VaultFile } from './vault';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const cloudConfigured = !!url && !!key;
export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
});

export class ConflictError extends Error {
  constructor() {
    super('The vault was changed on another device.');
  }
}

const AUTH_ITERATIONS = 600_000;

/**
 * Derive the secret sent to Supabase Auth from the master password.
 * It uses a different salt from the vault key, so the server never learns the master password
 * or anything that decrypts the vault.
 */
export async function deriveAuthSecret(email: string, masterPassword: string): Promise<string> {
  const enc = new TextEncoder();
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`onevault-auth|${email.trim().toLowerCase()}`)));
  const base = await crypto.subtle.importKey('raw', enc.encode(masterPassword), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: AUTH_ITERATIONS, salt }, base, 256);
  return toBase64(new Uint8Array(bits));
}

export async function signUp(email: string, masterPassword: string): Promise<{ needsConfirmation: boolean }> {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password: await deriveAuthSecret(email, masterPassword),
    options: { emailRedirectTo: window.location.origin },
  });
  if (error) throw new Error(error.message);
  // Supabase returns a user with no identities when the email is already registered.
  if (data.user && data.user.identities?.length === 0) throw new Error('An account with this email already exists. Sign in instead.');
  return { needsConfirmation: !data.session };
}

export async function signIn(email: string, masterPassword: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password: await deriveAuthSecret(email, masterPassword),
  });
  if (error) {
    if (/confirm/i.test(error.message)) throw new Error('Please confirm your email address first — check your inbox.');
    if (/invalid/i.test(error.message)) throw new Error('Incorrect email or master password.');
    throw new Error(error.message);
  }
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}

export async function currentEmail(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.email ?? null;
}

export interface RemoteVault {
  file: VaultFile;
  revision: number;
}

export async function fetchVault(): Promise<RemoteVault | null> {
  const { data, error } = await supabase.from('vaults').select('kdf, payload, revision').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const file = { format: 'onevault', version: 1, kdf: data.kdf, payload: data.payload };
  if (!isVaultFile(file)) throw new Error('Stored vault is malformed.');
  return { file, revision: Number(data.revision) };
}

/** Save with optimistic concurrency. `expectedRevision` 0 means "create". Returns the new revision. */
export async function pushVault(file: VaultFile, expectedRevision: number): Promise<number> {
  const { data, error } = await supabase.rpc('save_vault', {
    p_kdf: file.kdf,
    p_payload: file.payload,
    p_expected_revision: expectedRevision,
  });
  if (error) {
    if (error.message.includes('revision_conflict')) throw new ConflictError();
    throw new Error(error.message);
  }
  return Number(data);
}

export async function changeAccountSecret(email: string, newMasterPassword: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password: await deriveAuthSecret(email, newMasterPassword) });
  if (error) throw new Error(error.message);
}

export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw new Error(error.message);
  await supabase.auth.signOut({ scope: 'local' });
}
