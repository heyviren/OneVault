import { entryFromDrop } from './assistant';
import type { SharedNote } from './noteKey';
import type { Entry, NoteEntry, VaultData } from './types';

/** A note copied to the server for assistants, without its content. */
export interface NoteRow {
  id: string;
  edited_at: number;
  changed_by: string | null;
  deleted: boolean;
}

const MAX_BODY = 60_000;

/** Hidden notes and anything in the trash are never shared. */
export const isShareable = (e: Entry): e is NoteEntry => e.type === 'note' && !e.deletedAt && !e.concealed && e.notes.length <= MAX_BODY;

export interface NotePlan {
  /** Notes to copy to the server, with the version being replaced (null: not there yet). */
  push: { note: NoteEntry; replaces: number | null }[];
  /** Assistant changes to bring into the vault. */
  pull: NoteRow[];
  erase: string[];
}

/** Compare the vault with the shared copies. The newest change wins, as between devices. */
export function planNoteSync(data: VaultData, rows: NoteRow[]): NotePlan {
  const plan: NotePlan = { push: [], pull: [], erase: [] };
  const entries = new Map(data.entries.map((e) => [e.id, e]));
  for (const row of rows) {
    const entry = entries.get(row.id);
    if (!entry) {
      if (Object.hasOwn(data.deleted, row.id) || (row.changed_by && row.deleted)) plan.erase.push(row.id);
      else if (row.changed_by) plan.pull.push(row);
      // Otherwise another device just shared it, and this one has not seen the note yet.
    } else if (!isShareable(entry)) plan.erase.push(row.id);
    else if (row.changed_by && row.edited_at > entry.updatedAt) plan.pull.push(row);
    else if (entry.updatedAt > row.edited_at) plan.push.push({ note: entry, replaces: row.edited_at });
  }
  const known = new Set(rows.map((r) => r.id));
  for (const e of data.entries) if (isShareable(e) && !known.has(e.id)) plan.push.push({ note: e, replaces: null });
  return plan;
}

/**
 * Apply one assistant change. The version it replaces is kept in the trash, so nothing an assistant
 * does to a note is final. `note` is null for a deletion.
 */
export function applyAssistantChange(data: VaultData, row: NoteRow, note: SharedNote | null, now = Date.now()): VaultData {
  const old = data.entries.find((e) => e.id === row.id);
  if (!old) {
    if (!note || Object.hasOwn(data.deleted, row.id)) return data;
    const added = { ...entryFromDrop(row.id, { title: note.title, body: note.body, from: row.changed_by ?? '' }, now), updatedAt: row.edited_at };
    return { ...data, entries: [...data.entries, added] };
  }
  if (!isShareable(old) || old.updatedAt >= row.edited_at) return data;
  if (!note) return { ...data, entries: data.entries.map((e) => (e === old ? { ...old, deletedAt: now, updatedAt: row.edited_at } : e)) };

  const changed: NoteEntry = { ...old, title: note.title.slice(0, 200) || 'Untitled', notes: note.body, updatedAt: row.edited_at };
  const entries = data.entries.map((e) => (e === old ? changed : e));
  if (changed.title !== old.title || changed.notes !== old.notes) {
    // The id is the same on every device, so two devices applying this change keep one copy.
    entries.push({ ...old, id: `${old.id}:${old.updatedAt}`.slice(-100), title: `${old.title} (before ${row.changed_by} changed it)`, favorite: false, versions: undefined, shares: undefined, deletedAt: now, updatedAt: now });
  }
  return { ...data, entries };
}
