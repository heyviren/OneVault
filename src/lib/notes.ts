import { parseNoteLines } from './entries';
import { plainText } from './markdown';
import { emptyEntry, type Entry, type NoteEntry, type NoteVersion } from './types';

const MAX_VERSIONS = 20;
const MAX_VERSION_CHARS = 100_000;
const VERSION_GAP = 10 * 60_000;

export interface NoteText {
  title: string;
  notes: string;
}

/** Keep the note as it is now as an earlier version. */
export function keepVersion(note: NoteEntry, now: number): NoteVersion[] {
  const kept = note.versions ?? [];
  if (!note.notes.trim() || kept[0]?.notes === note.notes) return kept;
  let size = 0;
  return [{ title: note.title, notes: note.notes, savedAt: note.updatedAt, replacedAt: now }, ...kept]
    .slice(0, MAX_VERSIONS)
    .filter((v, i) => (size += v.notes.length) <= MAX_VERSION_CHARS || i === 0);
}

/** The title, or the first line with text when there is none. */
export const titleFor = ({ title, notes }: NoteText) =>
  title.trim() || (notes.split('\n').map(plainText).find((l) => l.trim()) ?? '').trim().slice(0, 80) || 'Untitled';

/**
 * Save text typed into a note. `base` is the text the typing started from: if the note has changed since
 * (another device, an assistant), that change is kept as a version instead of being lost.
 */
export function editNote(current: NoteEntry, text: NoteText, base: NoteText, firstSave: boolean, now = Date.now()): NoteEntry {
  if (text.title === base.title && text.notes === base.notes) return current;
  const title = titleFor(text);
  if (title === current.title && text.notes === current.notes) return current;
  const changedElsewhere = current.notes !== base.notes;
  const stale = now - (current.versions?.[0]?.replacedAt ?? now) > VERSION_GAP;
  const versions = text.notes !== current.notes && (firstSave || changedElsewhere || stale) ? keepVersion(current, now) : current.versions;
  return { ...current, title, notes: text.notes, ...(versions?.length && { versions }), updatedAt: Math.max(now, current.updatedAt + 1) };
}

export const openChecks = (e: Entry) => parseNoteLines(e.notes).filter((l) => l.checked === false).length;

/** The line that matches the search, or the first line that is not just the title. */
export function preview(note: NoteEntry, query = ''): string {
  if (note.concealed) return 'Hidden note';
  const lines = note.notes.split('\n');
  const text = (l: string) => (note.rich ? plainText(l) : parseNoteLines(l)[0].text).trim();
  const q = query.trim().toLowerCase();
  const hit = q && lines.map(text).find((l) => l.toLowerCase().includes(q));
  return hit || (lines.map(text).find((l) => l && l !== note.title && !/^[-|:\s`*_]+$/.test(l)) ?? '');
}

/** Headings like the ones in Apple Notes. */
export function groupByDate<T>(items: T[], time: (item: T) => number, now = new Date()): { label: string; items: T[] }[] {
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n).getTime();
  const label = (t: number) => {
    if (t >= day(0)) return 'Today';
    if (t >= day(1)) return 'Yesterday';
    if (t >= day(7)) return 'Previous 7 days';
    if (t >= day(30)) return 'Previous 30 days';
    const d = new Date(t);
    return d.getFullYear() === now.getFullYear() ? d.toLocaleString(undefined, { month: 'long' }) : String(d.getFullYear());
  };
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const name = label(time(item));
    if (groups.at(-1)?.label === name) groups.at(-1)!.items.push(item);
    else groups.push({ label: name, items: [item] });
  }
  return groups;
}

/** Notes that link to this one. */
export const linksTo = (notes: NoteEntry[], id: string) => notes.filter((n) => n.rich && n.id !== id && !n.deletedAt && !n.concealed && n.notes.includes(`](note:${id})`));

export const TEMPLATES: { name: string; notes: string }[] = [
  { name: 'Checklist', notes: '- [ ] ' },
  { name: 'Meeting', notes: '## Attending\n- \n\n## Discussed\n- \n\n## To do\n- [ ] ' },
  { name: 'Trip', notes: '## Bookings\n| What | When | Reference |\n| --- | --- | --- |\n|  |  |  |\n\n## Pack\n- [ ] Passport\n- [ ] Charger\n- [ ] ' },
  { name: 'Wi-Fi', notes: '**Network:** \n**Password:** ``\n**Router page:** ' },
  { name: 'Medical', notes: '**Blood group:** \n**Allergies:** \n**Doctor:** \n\n## Medicines\n| Name | Dose | When |\n| --- | --- | --- |\n|  |  |  |' },
];

/** A note from a .md or .txt file. A first heading becomes the title. */
export function parseMarkdownFile(name: string, source: string): NoteEntry {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const heading = /^\s*# +(.+)\n*/.exec(text);
  const title = (heading ? plainText(heading[1]) : name.replace(/\.[^.]+$/, '')).trim().slice(0, 200) || 'Untitled';
  return { ...(emptyEntry('note') as NoteEntry), title, notes: (heading ? text.slice(heading[0].length) : text).trimEnd(), rich: !/\.txt$/i.test(name) };
}
