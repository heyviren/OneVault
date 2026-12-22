import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { normalizeEmail } from './accounts';
import { toBase64 } from './crypto';
import { isVaultFile, type VaultFile } from './vault';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const cloudConfigured = !!url && !!key;

export class ConflictError extends Error {
  constructor() {
    super('The vault was changed on another device.');
  }
}

export class OfflineError extends Error {
  constructor() {
    super('Could not connect. Check your internet connection and try again.');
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
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`onevault-auth|${normalizeEmail(email)}`)));
  const base = await crypto.subtle.importKey('raw', enc.encode(masterPassword), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: AUTH_ITERATIONS, salt }, base, 256);
  return toBase64(new Uint8Array(bits));
}

export interface RemoteVault {
  file: VaultFile;
  revision: number;
}

export interface EncryptedImage {
  iv: string; // base64
  data: string; // base64 ciphertext (AES-256-GCM)
}

export type Cloud = ReturnType<typeof openCloud>;

const clients = new Map<string, ReturnType<typeof makeClient>>();
const makeClient = (email: string, persist: boolean) =>
  createClient(url ?? 'http://localhost', key ?? 'missing', {
    auth: { persistSession: persist, autoRefreshToken: persist, detectSessionInUrl: false, storageKey: `onevault-session:${email}` },
  });

/**
 * One user's connection. Every user gets a separate client and session, and callers hold on to the
 * connection they started with, so a request can never run as a different user after a switch.
 */
export function openCloud(rawEmail: string, { persist = true } = {}) {
  const email = normalizeEmail(rawEmail);
  const supabase = clients.get(email) ?? makeClient(email, persist);
  clients.set(email, supabase);

  return {
    async signUp(masterPassword: string): Promise<{ needsConfirmation: boolean }> {
      const { data, error } = await supabase.auth.signUp({
        email,
        password: await deriveAuthSecret(email, masterPassword),
        options: { emailRedirectTo: window.location.origin },
      });
      if (isAuthRetryableFetchError(error)) throw new OfflineError();
      if (error) throw new Error(error.message);
      // Supabase returns a user with no identities when the email is already registered.
      if (data.user && data.user.identities?.length === 0) throw new Error('An account with this email already exists. Sign in instead.');
      return { needsConfirmation: !data.session };
    },

    async signIn(masterPassword: string): Promise<void> {
      const { error } = await supabase.auth.signInWithPassword({ email, password: await deriveAuthSecret(email, masterPassword) });
      if (!error) return;
      if (isAuthRetryableFetchError(error)) throw new OfflineError();
      if (/confirm/i.test(error.message)) throw new Error('Please confirm your email address first — check your inbox.');
      if (/invalid/i.test(error.message)) throw new Error('Incorrect email or master password.');
      throw new Error(error.message);
    },

    /** Ends the session on this device only. */
    async signOut(): Promise<void> {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      // signOut keeps the session when the server can't be reached, so drop it here too.
      if (persist) localStorage.removeItem(`onevault-session:${email}`);
      await supabase.auth.stopAutoRefresh();
      clients.delete(email);
    },

    async fetchVault(): Promise<RemoteVault | null> {
      const { data, error } = await supabase.from('vaults').select('kdf, payload, revision').maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      const file = { format: 'onevault', version: 1, kdf: data.kdf, payload: data.payload };
      if (!isVaultFile(file)) throw new Error('Stored vault is malformed.');
      return { file, revision: Number(data.revision) };
    },

    /** Save with optimistic concurrency. `expectedRevision` 0 means "create". Returns the new revision. */
    async pushVault(file: VaultFile, expectedRevision: number): Promise<number> {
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
    },

    async changeSecret(newMasterPassword: string): Promise<void> {
      const { error } = await supabase.auth.updateUser({ password: await deriveAuthSecret(email, newMasterPassword) });
      if (error) throw new Error(error.message);
    },

    async deleteAccount(): Promise<void> {
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw new Error(error.message);
      await supabase.auth.signOut({ scope: 'local' });
    },

    /** Adding an image that is already there is not an error, so backups can be restored twice. */
    async putImage(id: string, image: EncryptedImage): Promise<void> {
      const { error } = await supabase
        .from('vault_images')
        .upsert({ id, iv: image.iv, data: image.data }, { onConflict: 'user_id,id', ignoreDuplicates: true });
      if (error) {
        throw new Error(error.message.includes('image_quota') ? 'Your image storage is full. Delete some images first.' : 'The image could not be uploaded. Check your connection and try again.');
      }
    },

    async getImage(id: string): Promise<EncryptedImage> {
      const { data, error } = await supabase.from('vault_images').select('iv, data').eq('id', id).maybeSingle();
      if (error) throw new Error('Connect to the internet to see this image.');
      if (!data) throw new Error('This image is no longer available.');
      return data as EncryptedImage;
    },

    /**
     * Delete images nothing in the vault points to any more. Recent ones are left alone, because
     * another device may have added them to an edit it has not synced yet.
     */
    async deleteUnusedImages(used: Set<string>): Promise<void> {
      const before = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data } = await supabase.from('vault_images').select('id').lt('created_at', before);
      const unused = (data ?? []).map((r) => r.id as string).filter((id) => !used.has(id));
      if (unused.length) await supabase.from('vault_images').delete().in('id', unused.slice(0, 100));
    },
  };
}
