import { randomBytes, toBase64 } from './crypto';
import type { DropKey, DroppedNote } from './dropbox';
import { emptyEntry, type NoteEntry } from './types';

/** A note or reminder shared with assistants. Stored readable on the server, unlike the vault. */
export interface AssistantItem {
  id: string;
  kind: 'note' | 'reminder';
  title: string;
  body: string;
  due_at: string | null;
  done: boolean;
  /** Which assistant made the last change; null for the user. */
  changed_by: string | null;
  updated_at: string;
  deleted_at: string | null;
  /** How long before due_at to notify; null for no notification. */
  notify_minutes: number | null;
  /** The connected assistant that should bring this up. */
  assigned_link: string | null;
  /** A repeating reminder is never done: ticking it moves it to its next date. */
  repeat: 'day' | 'week' | 'month' | 'year' | null;
  /** The day of the month the series started on. */
  repeat_day?: number | null;
}

export type ItemDraft = Pick<AssistantItem, 'kind' | 'title' | 'body' | 'due_at' | 'notify_minutes' | 'assigned_link' | 'repeat'> & { time_zone?: string | null };

export interface AssistantLink {
  id: string;
  name: string;
  created_at: string;
  last_used_at: string | null;
  /** Missing on links made before notes could be shared. */
  wrapped_key: object | null;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
}

export type LinkPermission = 'can_add' | 'can_edit' | 'can_delete';

/** The token goes into the assistant's link and is shown once. The server only keeps its hash. */
export async function newLinkToken(): Promise<{ token: string; hash: string }> {
  const token = toBase64(randomBytes(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return { token, hash: [...digest].map((b) => b.toString(16).padStart(2, '0')).join('') };
}

export const isOverdue = (item: AssistantItem, now = Date.now()): boolean =>
  !item.done && !item.deleted_at && !!item.due_at && Date.parse(item.due_at) <= now;

/**
 * Turn a delivered note into a vault entry. It reuses the delivery's id, so two devices that collect
 * the same delivery end up with one entry.
 */
export function entryFromDrop(id: string, note: DroppedNote | null, now = Date.now()): NoteEntry {
  const base = { ...(emptyEntry('note') as NoteEntry), id, createdAt: now, updatedAt: now, tags: ['Assistant'] };
  if (!note) return { ...base, title: 'Note that could not be opened', notes: 'An assistant sent this note, but it was locked with a key this vault no longer has. Ask the assistant to send it again.' };
  return { ...base, title: String(note.title ?? '').slice(0, 200) || 'Untitled', notes: String(note.body ?? '') };
}

/** Every device's keys are kept, newest first, so nothing sealed to an older key is lost. */
export function mergeDropKeys(a: DropKey[] = [], b: DropKey[] = []): DropKey[] {
  const byKey = new Map([...a, ...b].map((k) => [k.publicKey.x, k]));
  return [...byKey.values()].sort((x, y) => y.createdAt - x.createdAt);
}
