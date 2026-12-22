import { describe, expect, it } from 'vitest';
import { newDropKey } from '../dropbox';
import { mergeVaults } from '../merge';
import { lockNote, notesKey, unlockNote, unwrapNotesKey, wrapNotesKey } from '../noteKey';
import { applyAssistantChange, planNoteSync, type NoteRow } from '../noteSync';
import { emptyEntry, type Entry, type EntryType, type NoteEntry } from '../types';
import { emptyVault } from '../vault';

const entry = (id: string, updatedAt: number, change: Partial<NoteEntry> = {}, type: EntryType = 'note') =>
  ({ ...emptyEntry(type), id, title: id, notes: 'old', updatedAt, ...change }) as Entry;
const vault = (...entries: Entry[]) => ({ ...emptyVault(), entries });
const row = (id: string, edited_at: number, changed_by: string | null = null, deleted = false): NoteRow => ({ id, edited_at, changed_by, deleted });
const ids = (list: { id: string }[]) => list.map((r) => r.id);

describe('notes-only key', () => {
  it('reaches the assistant only through its own link', async () => {
    const drop = await newDropKey();
    const wrapped = await wrapNotesKey('token-a', drop);
    const locked = await lockNote(await notesKey(drop), { id: 'n', title: 'T', body: 'B' });
    expect(await unlockNote(await unwrapNotesKey('token-a', wrapped), 'n', locked)).toEqual({ id: 'n', title: 'T', body: 'B' });
    await expect(unwrapNotesKey('token-b', wrapped)).rejects.toThrow();
    await expect(notesKey(await newDropKey()).then((k) => unlockNote(k, 'n', locked))).rejects.toThrow();
  });

  it('refuses a note stored under another id', async () => {
    const key = await notesKey(await newDropKey());
    await expect(unlockNote(key, 'other', await lockNote(key, { id: 'n', title: '', body: '' }))).rejects.toThrow();
  });
});

describe('planning', () => {
  it('shares only visible notes, never other types', () => {
    const types: EntryType[] = ['login', 'card', 'identity', 'bank'];
    const plan = planNoteSync(vault(entry('ok', 1), entry('hidden', 1, { concealed: true }), entry('trash', 1, { deletedAt: 1 }), ...types.map((t) => entry(t, 1, {}, t))), []);
    expect(plan.push.map((p) => p.note.id)).toEqual(['ok']);
  });

  it('takes back a note that was hidden, trashed or deleted for good', () => {
    const data = { ...vault(entry('hidden', 1, { concealed: true }), entry('trash', 1, { deletedAt: 1 })), deleted: { gone: 5 } };
    expect(planNoteSync(data, [row('hidden', 9, 'Claude'), row('trash', 1), row('gone', 1)]).erase).toEqual(['hidden', 'trash', 'gone']);
  });

  it('lets the newest change win and leaves equal versions alone', () => {
    const plan = planNoteSync(vault(entry('a', 5), entry('b', 5), entry('c', 5), entry('d', 5)), [row('a', 5), row('b', 9, 'Claude'), row('c', 3, 'Claude'), row('d', 9)]);
    expect(ids(plan.pull)).toEqual(['b']);
    expect(plan.push).toEqual([{ note: expect.objectContaining({ id: 'c' }), replaces: 3 }]);
    expect(plan.erase).toEqual([]);
  });

  it('collects new assistant notes but ignores ones another device just shared', () => {
    const plan = planNoteSync(vault(), [row('new', 1, 'Claude'), row('elsewhere', 1), row('made-and-deleted', 1, 'Claude', true)]);
    expect([ids(plan.pull), plan.erase]).toEqual([['new'], ['made-and-deleted']]);
  });
});

describe('applying assistant changes', () => {
  const change = { id: 'a', title: 'a', body: 'new' };

  it('edits the note and keeps the old version in the trash, once per device', () => {
    const start = vault(entry('a', 5));
    const [x, y] = [applyAssistantChange(start, row('a', 9, 'Claude'), change), applyAssistantChange(start, row('a', 9, 'Claude'), change)];
    expect(x.entries.find((e) => e.id === 'a')).toMatchObject({ notes: 'new', updatedAt: 9 });
    const merged = mergeVaults(x, y).entries;
    expect(merged).toHaveLength(2);
    expect(merged.find((e) => e.deletedAt)).toMatchObject({ notes: 'old', title: 'a (before Claude changed it)' });
    expect(planNoteSync(x, [row('a', 9, 'Claude')])).toEqual({ push: [], pull: [], erase: [] });
  });

  it('turns a deletion into a move to the trash', () => {
    const next = applyAssistantChange(vault(entry('a', 5)), row('a', 9, 'Claude', true), null, 100);
    expect(next.entries).toEqual([expect.objectContaining({ id: 'a', deletedAt: 100, notes: 'old' })]);
  });

  it('never touches passwords, hidden notes, newer edits or notes deleted for good', () => {
    const start = { ...vault(entry('login', 1, {}, 'login'), entry('hidden', 1, { concealed: true }), entry('newer', 50)), deleted: { gone: 5 } };
    for (const id of ['login', 'hidden', 'newer', 'gone']) expect(applyAssistantChange(start, row(id, 9, 'Claude'), { ...change, id })).toBe(start);
  });
});
