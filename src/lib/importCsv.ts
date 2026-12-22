import { parseTags } from './entries';
import { emptyEntry, type Entry, type LoginEntry, type NoteEntry } from './types';

/** RFC 4180 CSV: quoted fields may hold commas, newlines and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c !== '')) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') endRow();
    else if (ch !== '\r') cell += ch;
  }
  if (quoted) throw new Error('This CSV file is damaged: a quoted value is never closed.');
  endRow();
  return rows;
}

// Column names used by Chrome, Edge, Firefox, Safari, Bitwarden, LastPass and 1Password exports.
const COLUMNS = {
  title: ['name', 'title', 'account'],
  url: ['url', 'login_uri', 'website', 'urls', 'login_url'],
  username: ['username', 'login_username', 'user name', 'login', 'email'],
  password: ['password', 'login_password'],
  notes: ['notes', 'note', 'extra', 'notesplain'],
  totp: ['totp', 'login_totp', 'otpauth', 'otp', 'one-time password'],
  tags: ['folder', 'grouping', 'tags'],
  favorite: ['favorite', 'fav', 'favourite'],
  type: ['type'],
} as const;

/** Convert a password manager's CSV export into entries. Cards and identities are not in these files. */
export function entriesFromCsv(text: string): Entry[] {
  const [header, ...rows] = parseCsv(text);
  const names = (header ?? []).map((h) => h.trim().toLowerCase());
  const index = Object.fromEntries(
    Object.entries(COLUMNS).map(([k, options]) => [k, options.map((o) => names.indexOf(o)).find((i) => i >= 0) ?? -1]),
  ) as Record<keyof typeof COLUMNS, number>;
  if (index.password < 0) throw new Error('No password column found. Export your passwords as CSV and try again.');

  return rows.map((row) => {
    const get = (k: keyof typeof COLUMNS) => (index[k] >= 0 ? (row[index[k]] ?? '') : '');
    const url = get('url').trim();
    const shared = {
      title: get('title').trim() || url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] || get('username') || 'Untitled',
      notes: get('notes'),
      tags: parseTags(get('tags')),
      favorite: /^(1|true|yes)$/i.test(get('favorite').trim()),
    };
    // LastPass marks secure notes with the placeholder address http://sn.
    if (/^(secure ?)?note$/i.test(get('type').trim()) || url === 'http://sn') {
      return { ...(emptyEntry('note') as NoteEntry), rich: false, ...shared };
    }
    return { ...(emptyEntry('login') as LoginEntry), ...shared, url, username: get('username'), password: get('password'), totp: get('totp').trim() };
  });
}

const fingerprint = (e: Entry) =>
  JSON.stringify(e.type === 'login' ? [e.type, e.title, e.username, e.password, e.url] : [e.type, e.title, e.notes]);

/** Drop entries that are already in the vault, or repeated in the file. */
export function withoutDuplicates(incoming: Entry[], existing: Entry[]): Entry[] {
  const seen = new Set(existing.filter((e) => !e.deletedAt).map(fingerprint));
  return incoming.filter((e) => {
    const f = fingerprint(e);
    if (seen.has(f)) return false;
    seen.add(f);
    return true;
  });
}
