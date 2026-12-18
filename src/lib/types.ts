export type EntryType = 'login' | 'card' | 'note';

interface BaseEntry {
  id: string;
  type: EntryType;
  title: string;
  notes: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface LoginEntry extends BaseEntry {
  type: 'login';
  username: string;
  password: string;
  url: string;
}

export interface CardEntry extends BaseEntry {
  type: 'card';
  cardholder: string;
  number: string;
  expiry: string;
  cvv: string;
}

export interface NoteEntry extends BaseEntry {
  type: 'note';
}

export type Entry = LoginEntry | CardEntry | NoteEntry;

export interface VaultSettings {
  autoLockMinutes: number; // 0 = never
  clipboardClearSeconds: number; // 0 = never
}

export interface VaultData {
  entries: Entry[];
  settings: VaultSettings;
  /** Tombstones: entry id -> deletion time, so deletions survive multi-device merges. */
  deleted: Record<string, number>;
}

export const DEFAULT_SETTINGS: VaultSettings = { autoLockMinutes: 5, clipboardClearSeconds: 30 };

export function emptyEntry(type: EntryType): Entry {
  const now = Date.now();
  const base = { id: crypto.randomUUID(), title: '', notes: '', favorite: false, createdAt: now, updatedAt: now };
  switch (type) {
    case 'login':
      return { ...base, type, username: '', password: '', url: '' };
    case 'card':
      return { ...base, type, cardholder: '', number: '', expiry: '', cvv: '' };
    case 'note':
      return { ...base, type };
  }
}
