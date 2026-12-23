import { dayKey } from './calendar';
import { parseTags } from './entries';
import { RECORD_KINDS } from './records';
import { emptyEntry, type Entry, type Moment, type RecordEntry } from './types';

/** People are record entries, so they sync, merge, archive and go to the trash like everything else. */
export type PersonEntry = RecordEntry & { kind: 'person' };
export const isPerson = (e: Entry): e is PersonEntry => e.type === 'record' && e.kind === 'person';

export const CADENCES = RECORD_KINDS.person.fields.find((f) => f.key === 'every')!.options!;
export const STEPS: Record<string, [days: number, months: number]> = {
  'Every week': [7, 0], 'Every 2 weeks': [14, 0], 'Every month': [0, 1], 'Every 3 months': [0, 3], 'Every 6 months': [0, 6], 'Every year': [0, 12],
};
export const MOMENT_KINDS: Record<Moment['kind'], string> = { call: 'Call', message: 'Message', met: 'Met', email: 'Email', note: 'Note' };

const DAY = 86_400_000;
const atNoon = (day: string) => new Date(`${day}T12:00:00`);
export const daysBetween = (from: string, to: string) => Math.round((atNoon(to).getTime() - atNoon(from).getTime()) / DAY);

export function addDays(day: string, days: number): string {
  const d = atNoon(day);
  d.setDate(d.getDate() + days);
  return dayKey(d);
}

/** Months later, on the last day of a shorter month: 31 January becomes 28 February. */
export function addMonths(day: string, months: number): string {
  const d = atNoon(day);
  const date = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return dayKey(d);
}

/** The last day the user was in touch. Plain notes do not count. */
export const lastContact = (p: PersonEntry): string | null =>
  (p.moments ?? []).filter((m) => m.kind !== 'note').reduce<string | null>((last, m) => (!last || m.day > last ? m.day : last), null);

/** The day to get in touch again, or null when the user did not ask to be prompted. */
export function catchUpDay(p: PersonEntry): string | null {
  const step = STEPS[p.fields.every];
  if (!step) return null;
  const from = lastContact(p) ?? dayKey(new Date(p.createdAt));
  const due = step[1] ? addMonths(from, step[1]) : addDays(from, step[0]);
  return p.fields.later && p.fields.later > due ? p.fields.later : due;
}

/** Phones save a birthday without a year as 1604. */
export const knownYear = (birthday: string) => Number(birthday.slice(0, 4)) > 1604;

export function nextBirthday(birthday: string | undefined, today: string): { day: string; age: number | null } | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(birthday ?? '');
  if (!m) return null;
  const inYear = (y: number) => dayKey(new Date(y, Number(m[2]) - 1, Math.min(Number(m[3]), new Date(y, Number(m[2]), 0).getDate()), 12));
  const year = Number(today.slice(0, 4));
  const day = inYear(year) >= today ? inYear(year) : inYear(year + 1);
  return { day, age: knownYear(birthday!) ? Number(day.slice(0, 4)) - Number(m[1]) : null };
}

/** Everyone whose birthday falls on a day, whatever the year. */
export const birthdaysOn = (people: PersonEntry[], day: string) =>
  people.filter((p) => p.fields.birthday && p.fields.birthday <= day && nextBirthday(p.fields.birthday, day)?.day === day);

// --- contact files

const unescape = (s: string) => s.replace(/\\([\\;,:nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c)).trim();
/** Split on a separator that is not escaped. */
const split = (s: string, by: ';' | ',') => (s.match(by === ';' ? /(?:\\.|[^\\;])+|(?<=^|;)(?=;|$)/gs : /(?:\\.|[^\\,])+/gs) ?? []).map(unescape);

function quotedPrintable(s: string): string {
  const bytes: number[] = [];
  const raw = s.replace(/=\n/g, '');
  for (let i = 0; i < raw.length; i++) {
    const hex = raw[i] === '=' ? /^[0-9a-f]{2}/i.exec(raw.slice(i + 1, i + 3))?.[0] : undefined;
    if (hex) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else bytes.push(...new TextEncoder().encode(raw[i]));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function birthdayFrom(value: string): string {
  const v = value.trim();
  const m = /^(\d{4})-?(\d\d)-?(\d\d)/.exec(v);
  const noYear = /^--(\d\d)-?(\d\d)/.exec(v);
  const day = m ? `${m[1]}-${m[2]}-${m[3]}` : noYear ? `1604-${noYear[1]}-${noYear[2]}` : '';
  return day && dayKey(atNoon(day)) === day ? day : '';
}

export interface NewPerson {
  title: string;
  fields: Record<string, string>;
  notes?: string;
  tags?: string[];
  extra?: [label: string, value: string][];
}

export function makePerson({ title, fields, notes = '', tags = [], extra = [] }: NewPerson): PersonEntry {
  const filled = Object.fromEntries(Object.entries(fields).filter(([, v]) => v).map(([k, v]) => [k, v.slice(0, 500)]));
  return {
    ...(emptyEntry('record') as PersonEntry), kind: 'person', title: title.trim().slice(0, 200) || fields.company || fields.email || fields.phone || 'No name',
    fields: filled, notes: notes.slice(0, 2000), tags: parseTags(tags.join(',')),
    customFields: extra.slice(0, 20).map(([label, value]) => ({ id: crypto.randomUUID(), label, value: value.slice(0, 500), secret: false })),
  };
}

/** Read the .vcf files that iPhone, iCloud, Android, Google and Outlook export. Photos are left out. */
export function parseVcf(text: string): PersonEntry[] {
  // Long lines are folded onto the next line; quoted-printable ones end in "=" instead.
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const people: PersonEntry[] = [];
  let card: { name: string; parts: string; org: string; role: string; bday: string; address: string; url: string; notes: string[]; tags: string[]; phones: string[]; emails: string[] } | null = null;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (/^BEGIN:VCARD/i.test(line)) {
      card = { name: '', parts: '', org: '', role: '', bday: '', address: '', url: '', notes: [], tags: [], phones: [], emails: [] };
      continue;
    }
    if (!card) continue;
    if (/^END:VCARD/i.test(line)) {
      const [phone = '', ...morePhones] = card.phones;
      const [email = '', ...moreEmails] = card.emails;
      if (card.name || card.parts || phone || email || card.org) {
        people.push(makePerson({
          title: card.name || card.parts, notes: card.notes.join('\n'), tags: card.tags,
          fields: { company: card.org, role: card.role, phone, email, birthday: card.bday, address: card.address, website: card.url },
          extra: [...morePhones.map((p): [string, string] => ['Phone', p]), ...moreEmails.map((e): [string, string] => ['Email', e])],
        }));
      }
      card = null;
      continue;
    }
    const m = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^:"])*)?):(.*)$/s.exec(line);
    if (!m) continue;
    let value = m[3];
    if (/QUOTED-PRINTABLE/i.test(m[2])) {
      while (value.endsWith('=') && i + 1 < lines.length) value = `${value.slice(0, -1)}${(line = lines[++i])}`;
      value = quotedPrintable(value);
    }
    const plain = unescape(value);
    if (!plain) continue;
    switch (m[1].toUpperCase()) {
      case 'FN': card.name = plain; break;
      case 'N': {
        const [last = '', first = '', middle = '', prefix = '', suffix = ''] = split(value, ';');
        card.parts = [prefix, first, middle, last, suffix].filter(Boolean).join(' ');
        break;
      }
      case 'ORG': card.org = split(value, ';').filter(Boolean).join(', '); break;
      case 'TITLE': card.role = plain; break;
      case 'TEL': card.phones.push(plain.replace(/^tel:/i, '')); break;
      case 'EMAIL': card.emails.push(plain); break;
      case 'BDAY': card.bday = birthdayFrom(plain); break;
      case 'ADR': card.address ||= split(value, ';').filter(Boolean).join(', ').replace(/\s*\n\s*/g, ', '); break;
      case 'URL': card.url ||= plain; break;
      case 'NOTE': card.notes.push(plain); break;
      case 'CATEGORIES': card.tags.push(...split(value, ',').filter((t) => !/^mycontacts$/i.test(t))); break;
    }
  }
  return people;
}

const escape = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n');

/** A contact card any phone can open. Private notes, groups and history are never in it. */
export function toVcf(p: PersonEntry): string {
  const f = p.fields;
  const words = p.title.trim().split(/\s+/);
  const last = words.length > 1 ? words.pop()! : '';
  const lines: [string, string | undefined][] = [
    ['ORG', f.company], ['TITLE', f.role], ['TEL;TYPE=CELL', f.phone], ['EMAIL', f.email], ['URL', f.website],
  ];
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${escape(last)};${escape(words.join(' '))};;;`, `FN:${escape(p.title)}`, ...lines.filter(([, v]) => v).map(([k, v]) => `${k}:${escape(v!)}`), 'END:VCARD'].join('\r\n');
}

// --- duplicates

/** The last ten digits, so numbers match with and without a country code. */
const digits = (s = '') => { const d = s.replace(/\D/g, ''); return d.length >= 7 ? d.slice(-10) : ''; };
const reach = (p: PersonEntry, label: string, first = '') => [first, ...p.customFields.filter((f) => f.label === label).map((f) => f.value)];
function marks(p: PersonEntry): string[] {
  const name = p.title.trim().toLowerCase().replace(/\s+/g, ' ');
  return [
    ...reach(p, 'Phone', p.fields.phone).map(digits).filter(Boolean).map((d) => `p${d}`),
    ...reach(p, 'Email', p.fields.email).map((e) => e.trim().toLowerCase()).filter(Boolean).map((e) => `e${e}`),
    // One-word names like "Mum" or "Rahul" are too common to mean the same person.
    ...(name.includes(' ') ? [`n${name}`] : []),
  ];
}
const setApart = (a: PersonEntry, b: PersonEntry) => !!a.fields.apart?.split(',').includes(b.id) || !!b.fields.apart?.split(',').includes(a.id);

/** Pairs that look like the same person, unless the user said they are not. Each person is in one pair at most. */
export function findDuplicates(people: PersonEntry[]): [PersonEntry, PersonEntry][] {
  const seen = new Map<string, PersonEntry[]>();
  const used = new Set<string>();
  const pairs: [PersonEntry, PersonEntry][] = [];
  for (const p of people) {
    const mine = marks(p);
    const other = mine.flatMap((m) => seen.get(m) ?? []).find((o) => !used.has(o.id) && !setApart(o, p));
    if (other) {
      pairs.push([other, p]);
      used.add(other.id).add(p.id);
    }
    for (const m of mine) seen.set(m, [...(seen.get(m) ?? []), p]);
  }
  return pairs;
}

/** Keep everything both have. Where they differ, the first wins and the other value becomes an extra field. */
export function mergePeople(a: PersonEntry, b: PersonEntry): PersonEntry {
  const fields = { ...a.fields };
  const extra = [...a.customFields];
  const add = (label: string, value: string, secret = false) => {
    if (!extra.some((x) => x.label === label && x.value === value)) extra.push({ id: crypto.randomUUID(), label, value, secret });
  };
  const hidden = ['every', 'later', 'apart'];
  for (const [k, v] of Object.entries(b.fields)) {
    if (!v) continue;
    if (!fields[k] || (k === 'every' && fields[k] === 'Never')) fields[k] = v;
    else if (fields[k] !== v && !hidden.includes(k) && !(k === 'phone' && digits(v) && digits(v) === digits(fields[k]))) add(k[0].toUpperCase() + k.slice(1), v);
  }
  for (const f of b.customFields) add(f.label, f.value, f.secret);
  if (b.title.trim().toLowerCase() !== a.title.trim().toLowerCase()) add('Also known as', b.title);
  const moments = [...new Map([...(b.moments ?? []), ...(a.moments ?? [])].map((m) => [m.id, m])).values()];
  return {
    ...a, fields, customFields: extra, moments, favorite: a.favorite || b.favorite, createdAt: Math.min(a.createdAt, b.createdAt),
    notes: [a.notes, b.notes === a.notes ? '' : b.notes].filter(Boolean).join('\n\n'), tags: parseTags([...a.tags, ...b.tags].join(',')),
    images: [...a.images, ...b.images.filter((i) => !a.images.some((x) => x.id === i.id))],
  };
}

/** Leave out people who are already saved, with the same name and the same ways to reach them. */
export function onlyNew(incoming: PersonEntry[], existing: PersonEntry[]): PersonEntry[] {
  const key = (p: PersonEntry) => JSON.stringify([p.title.toLowerCase(), digits(p.fields.phone), (p.fields.email ?? '').toLowerCase()]);
  const seen = new Set(existing.map(key));
  return incoming.filter((p) => !seen.has(key(p)) && !!seen.add(key(p)));
}
