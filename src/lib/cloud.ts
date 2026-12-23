import { createClient, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { normalizeEmail } from './accounts';
import type { AssistantItem, AssistantLink, ItemDraft, LinkPermission } from './assistant';
import { toBase64, type EncryptedPayload } from './crypto';
import type { Sealed } from './dropbox';
import type { NoteRow } from './noteSync';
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

export interface ShareStatus {
  id: string;
  views: number;
  max_views: number | null;
  expires_at: string;
}

export interface EmergencyContact {
  id: string;
  name: string;
  key_salt: string;
  wait_days: number;
  created_at: string;
  requested_at: string | null;
  opened_at: string | null;
}

export interface EmergencyStatus {
  wait_days: number;
  requested_at: string | null;
  available_at: string | null;
  ready: boolean;
}

/** Used by an emergency contact, without an account. */
export async function emergencyCall<T>(fn: 'emergency_status' | 'emergency_request' | 'emergency_open', token: string): Promise<T> {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: key ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({ p_token: token }),
  }).catch(() => null);
  if (res?.status === 404) throw new Error('This link does not work. The owner may have removed it.');
  if (res?.status === 403) throw new Error('The waiting time is not over, or the owner refused. Reload this page to see where things stand.');
  if (!res?.ok) throw new OfflineError();
  return res.json();
}

export interface RecoveryRow {
  p_id: string;
  p_token_hash: string;
  p_locked_key: EncryptedPayload;
  p_sealed: Sealed;
  p_key_salt: string;
}

export interface RecoveryStatus {
  id: string;
  key_salt: string;
  created_at: string;
  opened_at: string | null;
}

/** Used by someone who can't sign in, so without an account. */
export async function openRecovery(token: string): Promise<{ id: string; locked_key: EncryptedPayload; sealed: Sealed }> {
  const res = await fetch(`${url}/rest/v1/rpc/recovery_open`, {
    method: 'POST',
    headers: { apikey: key ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({ p_token: token }),
  }).catch(() => null);
  if (res?.status === 404) throw new Error('This code does not work. It may have been replaced by a newer one or turned off.');
  if (!res?.ok) throw new OfflineError();
  return res.json();
}

/** Used by people who open a link, without an account. Null when it is used up, expired or stopped. */
export async function openShare(id: string): Promise<EncryptedPayload | null> {
  const res = await fetch(`${url}/rest/v1/rpc/open_share`, {
    method: 'POST',
    headers: { apikey: key ?? '', 'content-type': 'application/json' },
    body: JSON.stringify({ p_id: id }),
  }).catch(() => null);
  if (!res?.ok) throw new OfflineError();
  return res.json();
}

const ITEM_COLUMNS = 'id, kind, title, body, due_at, done, changed_by, updated_at, deleted_at, notify_minutes, assigned_link, repeat, repeat_day';
const assistantError = () => new Error('Could not reach the assistant list. Check your connection and try again.');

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

    /** Sign in with the derived secret itself, from a recovery code. False if it is no longer the right one. */
    async signInWithSecret(secret: string): Promise<boolean> {
      const { error } = await supabase.auth.signInWithPassword({ email, password: secret });
      if (!error) return true;
      if (isAuthRetryableFetchError(error)) throw new OfflineError();
      if (/invalid/i.test(error.message)) return false;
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

    /** The server only accepts this within a few minutes of a sign-in with the master password. */
    async deleteAccount(masterPassword: string): Promise<void> {
      await this.signIn(masterPassword);
      const { error } = await supabase.rpc('delete_my_account');
      if (error) throw new Error(error.message);
      await supabase.auth.signOut({ scope: 'local' });
    },

    // --- earlier versions of the vault, kept by the server (see supabase/migrations/*_protect_data.sql)

    async listBackups(): Promise<{ id: string; saved_at: string }[]> {
      const { data, error } = await supabase.rpc('list_vault_backups');
      if (error) throw new Error('Could not load your backups. Check your connection and try again.');
      return data as { id: string; saved_at: string }[];
    },

    async getBackup(id: string): Promise<VaultFile> {
      const { data, error } = await supabase.rpc('get_vault_backup', { p_id: id });
      const file = { format: 'onevault', version: 1, ...data };
      if (error || !isVaultFile(file)) throw new Error('Could not open that backup. Check your connection and try again.');
      return file;
    },

    // --- share links (see lib/share.ts)

    async addShare(id: string, payload: EncryptedPayload, maxViews: number | null, expiresAt: Date): Promise<void> {
      const { error } = await supabase.from('shares').insert({ id, iv: payload.iv, data: payload.data, max_views: maxViews, expires_at: expiresAt.toISOString() });
      if (!error) return;
      if (error.message.includes('too_many_shares')) throw new Error('You have 50 share links. Stop some of them first, or try again tomorrow.');
      if (error.code === '23514') throw new Error('This item is too long to share.');
      throw new Error('Could not make the link. Check your connection and try again.');
    },

    async listShares(ids: string[]): Promise<ShareStatus[]> {
      const { data, error } = await supabase.from('shares').select('id, views, max_views, expires_at').in('id', ids);
      if (error) throw new Error('Could not load your share links. Check your connection.');
      return (data as ShareStatus[]).filter((s) => Date.parse(s.expires_at) > Date.now());
    },

    async removeShares(ids: string[]): Promise<void> {
      const { error } = await supabase.from('shares').delete().in('id', ids);
      if (error) throw new Error('Could not stop sharing. Check your connection and try again.');
    },

    // --- recovery code (see lib/recovery.ts)

    async recoveryStatus(): Promise<RecoveryStatus | null> {
      const { data, error } = await supabase.from('recovery_codes').select('id, key_salt, created_at, opened_at');
      if (error) throw new Error('Could not check your recovery code. Check your connection.');
      return (data as RecoveryStatus[])[0] ?? null;
    },

    async setRecovery(row: RecoveryRow): Promise<void> {
      const { error } = await supabase.rpc('set_recovery_code', row);
      if (error) throw new Error('Could not save your recovery code, so it does not work yet. Check your connection and try again.');
    },

    /** Does nothing if this code was replaced or turned off meanwhile. */
    async resealRecovery(id: string, sealed: Sealed, keySalt: string): Promise<void> {
      const { error } = await supabase.rpc('reseal_recovery_code', { p_id: id, p_sealed: sealed, p_key_salt: keySalt });
      if (error) throw new Error('Could not update your recovery code, so your password was not changed. Check your connection and try again.');
    },

    async removeRecovery(id: string): Promise<void> {
      const { error } = await supabase.from('recovery_codes').delete().eq('id', id);
      if (error) throw new Error('Could not turn it off. Check your connection and try again.');
    },

    // --- emergency access (see lib/emergency.ts)

    async listEmergencyContacts(): Promise<EmergencyContact[]> {
      const { data, error } = await supabase.from('emergency_contacts').select('id, name, key_salt, wait_days, created_at, requested_at, opened_at').order('created_at');
      if (error) throw new Error('Could not load your emergency contacts. Check your connection.');
      return data as EmergencyContact[];
    },

    async addEmergencyContact(contact: { id: string; name: string; token_hash: string; wrapped: EncryptedPayload; key_salt: string; wait_days: number }): Promise<void> {
      const { error } = await supabase.from('emergency_contacts').insert(contact);
      if (error) throw new Error(error.message.includes('too_many') ? 'You can have up to 5 emergency contacts.' : 'Could not add this person. Check your connection and try again.');
    },

    async rewrapEmergencyKey(id: string, wrapped: EncryptedPayload, keySalt: string): Promise<void> {
      const { error } = await supabase.from('emergency_contacts').update({ wrapped, key_salt: keySalt }).eq('id', id);
      if (error) throw new Error('Could not update emergency access.');
    },

    async refuseEmergency(id: string): Promise<void> {
      const { error } = await supabase.rpc('emergency_refuse', { p_id: id });
      if (error) throw new Error('Could not refuse the request. Check your connection and try again.');
    },

    async removeEmergencyContact(id: string): Promise<void> {
      const { error } = await supabase.from('emergency_contacts').delete().eq('id', id);
      if (error) throw new Error('Could not remove this person. Check your connection and try again.');
    },

    // --- notifications

    async pushKey(): Promise<string> {
      const { data, error } = await supabase.rpc('push_key');
      if (error || !data) throw new Error('Notifications are not available right now. Try again later.');
      return data as string;
    },

    async addPushDevice(device: { endpoint: string; p256dh: string; auth: string }): Promise<void> {
      const { error } = await supabase.from('push_subscriptions').upsert(device, { onConflict: 'user_id,endpoint', ignoreDuplicates: true });
      if (error) throw new Error('Could not turn on notifications. Check your connection and try again.');
    },

    async removePushDevice(endpoint: string): Promise<void> {
      const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
      if (error) throw new Error('Could not turn off notifications.');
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
     * Put images nothing in the vault points to in the trash, and take back any that are used again. The
     * server removes them 30 days later. Recent ones are left alone, because another device may have
     * added them to an edit it has not synced yet.
     */
    async tidyImages(used: Set<string>): Promise<void> {
      const before = Date.now() - 30 * 86_400_000;
      const { data } = await supabase.from('vault_images').select('id, created_at, deleted_at');
      const rows = (data ?? []) as { id: string; created_at: string; deleted_at: string | null }[];
      const back = rows.filter((r) => r.deleted_at && used.has(r.id)).map((r) => r.id);
      const unused = rows.filter((r) => !r.deleted_at && !used.has(r.id) && Date.parse(r.created_at) < before).map((r) => r.id);
      if (back.length) await supabase.from('vault_images').update({ deleted_at: null }).in('id', back.slice(0, 100));
      if (unused.length) await supabase.from('vault_images').update({ deleted_at: new Date().toISOString() }).in('id', unused.slice(0, 100));
    },

    // --- shared with assistants (see supabase/migrations/*_create_assistants.sql)

    /** Includes items in the trash. The server removes those after 30 days. */
    async listAssistantItems(): Promise<AssistantItem[]> {
      const { data, error } = await supabase
        .from('assistant_items')
        .select(ITEM_COLUMNS)
        .order('done')
        .order('due_at', { nullsFirst: false })
        .order('updated_at', { ascending: false });
      if (error) throw assistantError();
      return data as AssistantItem[];
    },

    async addAssistantItem(item: ItemDraft): Promise<void> {
      const { kind, title, body, due_at, notify_minutes, assigned_link, repeat, time_zone = null } = item;
      const { error } = await supabase.from('assistant_items').insert({ kind, title, body, due_at, notify_minutes, assigned_link, repeat, time_zone });
      if (error) throw assistantError();
    },

    async updateAssistantItem(id: string, change: Partial<Pick<AssistantItem, 'title' | 'body' | 'due_at' | 'done' | 'deleted_at' | 'notify_minutes' | 'assigned_link' | 'repeat'>> & { time_zone?: string | null }): Promise<void> {
      const { error } = await supabase
        .from('assistant_items')
        .update({ ...change, changed_by: null, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw assistantError();
    },

    async restoreAssistantItems(ids: string[]): Promise<void> {
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase.from('assistant_items').update({ deleted_at: null, updated_at: new Date().toISOString() }).in('id', ids.slice(i, i + 100));
        if (error) throw assistantError();
      }
    },

    /** Remove items for good. The server refuses any that are not in the trash. */
    async eraseAssistantItems(ids: string[]): Promise<void> {
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase.rpc('delete_items_forever', { p_ids: ids.slice(i, i + 100) });
        if (error) throw assistantError();
      }
    },

    async listAssistantLinks(): Promise<AssistantLink[]> {
      const { data, error } = await supabase.from('assistant_links').select('id, name, created_at, last_used_at, wrapped_key, can_add, can_edit, can_delete').order('created_at');
      if (error) throw assistantError();
      return data as AssistantLink[];
    },

    async addAssistantLink(name: string, tokenHash: string, wrappedKey: EncryptedPayload): Promise<void> {
      const { error } = await supabase.from('assistant_links').insert({ name, token_hash: tokenHash, wrapped_key: wrappedKey });
      if (error) throw assistantError();
    },

    async setLinkPermission(id: string, permission: LinkPermission, allowed: boolean): Promise<void> {
      const { error } = await supabase.from('assistant_links').update({ [permission]: allowed }).eq('id', id);
      if (error) throw assistantError();
    },

    async removeAssistantLink(id: string): Promise<void> {
      const { error } = await supabase.from('assistant_links').delete().eq('id', id);
      if (error) throw new Error('Could not disconnect. Check your connection and try again.');
    },

    async publishDropKey(publicKey: JsonWebKey): Promise<void> {
      const { error } = await supabase.from('assistant_keys').upsert({ public_key: publicKey }, { onConflict: 'user_id' });
      if (error) throw assistantError();
    },

    // --- notes shared with assistants, encrypted with the notes-only key (see lib/noteKey.ts)

    async setNoteSharing(on: boolean): Promise<void> {
      const { error } = await supabase.from('assistant_keys').update({ share_notes: on }).not('user_id', 'is', null);
      if (error) throw assistantError();
    },

    async listSharedNotes(): Promise<NoteRow[]> {
      const rows: NoteRow[] = [];
      for (;;) {
        const { data, error } = await supabase
          .from('assistant_notes')
          .select('id, edited_at, changed_by, deleted')
          .order('id')
          .range(rows.length, rows.length + 999);
        if (error) throw assistantError();
        rows.push(...(data as NoteRow[]));
        if (data.length < 1000) return rows;
      }
    },

    async getSharedNote(id: string): Promise<(EncryptedPayload & { edited_at: number }) | null> {
      const { data, error } = await supabase.from('assistant_notes').select('iv, data, edited_at').eq('id', id).maybeSingle();
      if (error) throw assistantError();
      return data;
    },

    /** Does nothing if the copy is no longer the version being replaced, so an assistant's edit is never lost. */
    async putSharedNote(id: string, note: EncryptedPayload, editedAt: number, replaces: number | null): Promise<void> {
      const row = { iv: note.iv, data: note.data, edited_at: editedAt };
      const { error } = replaces === null
        ? await supabase.from('assistant_notes').upsert({ id, ...row }, { onConflict: 'user_id,id', ignoreDuplicates: true })
        : await supabase.from('assistant_notes').update({ ...row, changed_by: null, deleted: false }).eq('id', id).eq('edited_at', replaces);
      if (error) throw assistantError();
    },

    async eraseSharedNotes(ids?: string[]): Promise<void> {
      const { error } = await (ids ? supabase.from('assistant_notes').delete().in('id', ids) : supabase.from('assistant_notes').delete().neq('id', ''));
      if (error) throw assistantError();
    },

    async listDrops(): Promise<{ id: string; sealed: Sealed }[]> {
      const { data, error } = await supabase.from('assistant_inbox').select('id, sealed').order('created_at');
      if (error) throw assistantError();
      return data as { id: string; sealed: Sealed }[];
    },

    async deleteDrops(ids: string[]): Promise<void> {
      await supabase.from('assistant_inbox').delete().in('id', ids);
    },
  };
}
