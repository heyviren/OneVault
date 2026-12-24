import type { DropKey } from './dropbox';

export type EntryType = 'login' | 'card' | 'note' | 'identity' | 'bank' | 'record';

export interface CustomField {
  id: string;
  label: string;
  value: string;
  secret: boolean;
}

/** An encrypted image or file stored next to the vault. The key lives here, inside the vault. */
export interface ImageRef {
  id: string;
  key: string;
  name: string;
  width: number;
  height: number;
  /** Set for files, which are downloaded instead of shown. */
  file?: { size: number };
}

export interface ShareRef {
  id: string;
  createdAt: number;
}

interface BaseEntry {
  id: string;
  type: EntryType;
  title: string;
  notes: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  tags: string[];
  customFields: CustomField[];
  images: ImageRef[];
  /** Share links made for this item. */
  shares?: ShareRef[];
  /** Set while the entry is archived: kept, but out of the lists, search, autofill and security check. */
  archivedAt?: number;
  /** Set while the entry is in the trash. */
  deletedAt?: number;
}

export interface PasswordHistoryItem {
  password: string;
  /** When this password was replaced. */
  replacedAt: number;
}

export interface LoginEntry extends BaseEntry {
  type: 'login';
  username: string;
  password: string;
  url: string;
  /** Base32 secret or otpauth:// URI for two-factor codes. */
  totp: string;
  history: PasswordHistoryItem[];
  passwordChangedAt?: number;
}

export interface CardEntry extends BaseEntry {
  type: 'card';
  cardholder: string;
  number: string;
  expiry: string;
  cvv: string;
  pin: string;
}

export interface NoteVersion {
  title: string;
  notes: string;
  /** When this version was written, and when it was replaced. */
  savedAt: number;
  replacedAt: number;
}

export interface NoteEntry extends BaseEntry {
  type: 'note';
  /** Keep the text masked until it is explicitly revealed. */
  concealed: boolean;
  /** Show Markdown as formatting. Off for older and imported notes, whose text may only look like Markdown. */
  rich: boolean;
  folder: string;
  /** Earlier versions, newest first. */
  versions?: NoteVersion[];
}

export interface IdentityEntry extends BaseEntry {
  type: 'identity';
  fullName: string;
  birthDate: string;
  email: string;
  phone: string;
  address: string;
  documentType: string;
  documentNumber: string;
  documentExpiry: string; // YYYY-MM-DD
}

export interface BankEntry extends BaseEntry {
  type: 'bank';
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  routingCode: string;
  swift: string;
  pin: string;
}

/** Wi-Fi, software licences and other items that are a list of fields. See lib/records.ts. */
export interface RecordEntry extends BaseEntry {
  type: 'record';
  kind: string;
  fields: Record<string, string>;
  /** For a person: calls, meetings and other times the user was in touch. */
  moments?: Moment[];
}

export interface Moment {
  id: string;
  /** YYYY-MM-DD in the user's own time zone. */
  day: string;
  kind: 'call' | 'message' | 'met' | 'email' | 'note';
  text: string;
}

export type Entry = LoginEntry | CardEntry | NoteEntry | IdentityEntry | BankEntry | RecordEntry;

/** The secrets in one emergency contact's link. */
export interface EmergencyKey {
  id: string;
  token: string;
  key: string;
}

/** A tile on the Home page. */
export interface Widget {
  id: string;
  wide: boolean;
}

/** Everything the user set up for expenses. Budgets are per month, in hundredths of the main currency. */
export interface MoneySettings {
  currency?: string;
  budget?: number;
  budgets?: Record<string, number>;
  /** Shop name (see merchantKey) -> the category the user always wants for it. */
  rules?: Record<string, string>;
}

/** Lets a password change keep the recovery code working. The code itself is not stored anywhere. */
export interface RecoveryKey {
  id: string;
  publicKey: JsonWebKey;
  changedAt: number;
  /** Turned off. Kept so another device doesn't bring the old one back. */
  off?: boolean;
}

/** What the user lets the chat read. Reminders are always included: they are not end-to-end encrypted anyway. */
export interface AiAccess {
  spending?: boolean;
  notes?: boolean;
  people?: boolean;
  names?: boolean;
}

/** The chat with Claude, using the user's own API key. */
export interface AiSettings {
  /** Empty when turned off. Kept so another device doesn't bring the old key back. */
  key: string;
  model: string;
  can: AiAccess;
  changedAt: number;
}

export interface VaultSettings {
  autoLockMinutes: number; // 0 = never
  clipboardClearSeconds: number; // 0 = never
  /** Connected assistants may read and edit secure notes. */
  shareNotes?: boolean;
  /** The Home page's tiles in order; missing until the user changes them. */
  widgets?: Widget[];
  /** Merged apart from the other settings, so moving a tile never brings back an old setting. */
  widgetsAt?: number;
  /** What the setup guide can't see for itself. Once true, it stays true. */
  setup?: { hidden?: boolean; kit?: boolean };
  /** The newest one wins, apart from the other settings. */
  recovery?: RecoveryKey;
  /** Also merged by itself: the newest one wins. */
  ai?: AiSettings;
  money?: MoneySettings;
  /** Merged apart from the other settings, like widgets. */
  moneyAt?: number;
  /** Last change time, so the newest settings win when devices merge. */
  updatedAt?: number;
}

export interface VaultData {
  entries: Entry[];
  settings: VaultSettings;
  /** Tombstones: entry id -> deletion time, so deletions survive multi-device merges. */
  deleted: Record<string, number>;
  /** Keys that open notes assistants delivered to this vault, newest first. */
  dropKeys?: DropKey[];
  /** Links given to emergency contacts, so they can be shown again and kept working. */
  emergency?: EmergencyKey[];
}

export const DEFAULT_SETTINGS: VaultSettings = { autoLockMinutes: 5, clipboardClearSeconds: 30 };

export function emptyEntry(type: EntryType): Entry {
  const now = Date.now();
  const base = {
    id: crypto.randomUUID(), title: '', notes: '', favorite: false, createdAt: now, updatedAt: now,
    tags: [] as string[], customFields: [] as CustomField[], images: [] as ImageRef[],
  };
  switch (type) {
    case 'login':
      return { ...base, type, username: '', password: '', url: '', totp: '', history: [] };
    case 'card':
      return { ...base, type, cardholder: '', number: '', expiry: '', cvv: '', pin: '' };
    case 'note':
      return { ...base, type, concealed: false, rich: true, folder: '' };
    case 'identity':
      return { ...base, type, fullName: '', birthDate: '', email: '', phone: '', address: '', documentType: '', documentNumber: '', documentExpiry: '' };
    case 'bank':
      return { ...base, type, bankName: '', accountHolder: '', accountNumber: '', routingCode: '', swift: '', pin: '' };
    case 'record':
      return { ...base, type, kind: 'wifi', fields: {} };
  }
}
