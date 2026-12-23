import { keepVersion, titleFor } from './notes';
import { isSecret, recordKind } from './records';
import type { Entry, VaultData } from './types';

export const TRASH_DAYS = 30;
export const MAX_HISTORY = 10;
const DAY = 86_400_000;

/**
 * Prepare an edited entry for saving: stamp it, tidy its fields, and keep the replaced password.
 * `previous` is the copy currently in the vault, if any.
 */
export function prepareForSave(entry: Entry, previous: Entry | undefined, now = Date.now()): Entry {
  const base = {
    title: entry.title.trim() || 'Untitled',
    updatedAt: now,
    tags: parseTags(entry.tags.join(',')),
    customFields: entry.customFields.filter((f) => f.label.trim() || f.value),
  };
  if (entry.type === 'note') {
    const versions = previous?.type === 'note' && previous.notes !== entry.notes ? keepVersion(previous, now) : entry.versions;
    return { ...entry, ...base, title: titleFor(entry), folder: entry.folder.trim(), ...(versions?.length && { versions }) };
  }
  if (entry.type !== 'login') return { ...entry, ...base };

  const old = previous?.type === 'login' ? previous : undefined;
  if (old && old.password === entry.password) {
    return { ...entry, ...base, history: old.history, passwordChangedAt: old.passwordChangedAt };
  }
  const history = old?.password
    ? [{ password: old.password, replacedAt: now }, ...old.history].slice(0, MAX_HISTORY)
    : (old?.history ?? entry.history);
  return { ...entry, ...base, history, passwordChangedAt: now };
}

export function duplicateEntry(entry: Entry, now = Date.now()): Entry {
  const copy = {
    ...entry, id: crypto.randomUUID(), title: `${entry.title} (copy)`, favorite: false, createdAt: now, updatedAt: now, shares: undefined, archivedAt: undefined,
    customFields: entry.customFields.map((f) => ({ ...f, id: crypto.randomUUID() })),
  };
  return copy.type === 'login' ? { ...copy, history: [] } : copy.type === 'note' ? { ...copy, versions: undefined } : copy;
}

/** Split comma-separated tags, dropping blanks and case-insensitive duplicates. */
export function parseTags(text: string): string[] {
  const seen = new Map<string, string>();
  for (const raw of text.split(',')) {
    const tag = raw.trim();
    if (tag && !seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
  }
  return [...seen.values()];
}

/** Remove entries for good, leaving tombstones so other devices drop them too. */
export function deleteForever(data: VaultData, ids: string[], now = Date.now()): VaultData {
  const gone = new Set(ids);
  const deleted = { ...data.deleted };
  for (const id of ids) deleted[id] = now;
  return { ...data, entries: data.entries.filter((e) => !gone.has(e.id)), deleted };
}

/** Permanently delete anything that has been in the trash for more than TRASH_DAYS. */
export function purgeTrash(data: VaultData, now = Date.now()): VaultData {
  const expired = data.entries.filter((e) => e.deletedAt && now - e.deletedAt > TRASH_DAYS * DAY).map((e) => e.id);
  return expired.length ? deleteForever(data, expired, now) : data;
}

/** Everything searchable about an entry. Secrets are deliberately left out. */
export function searchText(e: Entry): string {
  const parts = [e.title, ...e.tags, ...e.images.filter((i) => i.file).map((i) => i.name), ...e.customFields.map((f) => (f.secret ? f.label : `${f.label} ${f.value}`))];
  if (!(e.type === 'note' && e.concealed)) parts.push(e.notes);
  if (e.type === 'note') parts.push(e.folder);
  if (e.type === 'login') parts.push(e.username, e.url);
  if (e.type === 'card') parts.push(e.cardholder);
  if (e.type === 'identity') parts.push(e.fullName, e.email, e.phone, e.documentType);
  if (e.type === 'bank') parts.push(e.bankName, e.accountHolder);
  if (e.type === 'record' && e.moments) parts.push(...e.moments.map((m) => m.text));
  if (e.type === 'record') parts.push(recordKind(e).label, ...recordKind(e).fields.filter((f) => !isSecret(f)).map((f) => e.fields[f.key] ?? ''));
  return parts.join(' ').toLowerCase();
}

const CHECK_LINE = /^(\s*[-*] \[)([ xX])(\] ?)(.*)$/;

export interface NoteLine {
  text: string;
  /** Undefined for ordinary lines. */
  checked?: boolean;
}

export function parseNoteLines(notes: string): NoteLine[] {
  return notes.split('\n').map((line) => {
    const m = CHECK_LINE.exec(line);
    return m ? { text: m[4], checked: m[2] !== ' ' } : { text: line };
  });
}

export function toggleNoteLine(notes: string, index: number): string {
  return notes
    .split('\n')
    .map((line, i) => (i === index ? line.replace(CHECK_LINE, (_, a, c, b, t) => `${a}${c === ' ' ? 'x' : ' '}${b}${t}`) : line))
    .join('\n');
}
