import { describe, expect, it } from 'vitest';
import { entryFromDrop, isOverdue, mergeDropKeys, newLinkToken, type AssistantItem } from '../assistant';
import { newDropKey, openNote, sealNote } from '../dropbox';
import { mergeVaults } from '../merge';
import { emptyVault, newSession, openWithSession, sealVault } from '../vault';

const note = { title: 'Wifi', body: 'Router is upstairs', from: 'Claude' };

describe('private delivery', () => {
  it('opens with the right key only', async () => {
    const mine = await newDropKey();
    const other = await newDropKey();
    const sealed = await sealNote(mine.publicKey, note);
    expect(JSON.stringify(sealed)).not.toContain('Router');
    expect(await openNote([mine], sealed)).toEqual(note);
    expect(await openNote([other, mine], sealed)).toEqual(note);
    expect(await openNote([other], sealed)).toBeNull();
  });

  it('never exposes the private key in the public part or the sealed note', async () => {
    const key = await newDropKey();
    expect(key.publicKey.d).toBeUndefined();
    expect((await sealNote(key.privateKey, note)).epk.d).toBeUndefined();
  });

  it('refuses a tampered note', async () => {
    const key = await newDropKey();
    const sealed = await sealNote(key.publicKey, note);
    const flipped = (sealed.data[0] === 'A' ? 'B' : 'A') + sealed.data.slice(1);
    expect(await openNote([key], { ...sealed, data: flipped })).toBeNull();
  });

  it('gives the same entry id on every device', () => {
    const a = entryFromDrop('id-1', note, 5);
    expect(a).toMatchObject({ id: 'id-1', type: 'note', title: 'Wifi', notes: note.body, tags: ['Assistant'] });
    expect(mergeVaults({ ...emptyVault(), entries: [a] }, { ...emptyVault(), entries: [entryFromDrop('id-1', note, 6)] }).entries).toHaveLength(1);
    expect(entryFromDrop('id-2', null).title).toMatch(/could not be opened/);
  });
});

describe('delivery keys', () => {
  it('survive saving, and merging keeps the keys of both devices', async () => {
    const [a, b] = [{ ...(await newDropKey()), createdAt: 1 }, { ...(await newDropKey()), createdAt: 2 }];
    expect(mergeDropKeys([a], [b, a]).map((k) => k.createdAt)).toEqual([2, 1]);
    const merged = mergeVaults({ ...emptyVault(), dropKeys: [a] }, { ...emptyVault(), dropKeys: [b] });
    const session = await newSession('pw');
    expect((await openWithSession(session, await sealVault(session, merged))).dropKeys).toEqual([b, a]);
    expect('dropKeys' in mergeVaults(emptyVault(), emptyVault())).toBe(false);
  });
});

it('makes a link token the server only knows by its hash', async () => {
  const { token, hash } = await newLinkToken();
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect((await newLinkToken()).token).not.toBe(token);
});

it('marks reminders overdue only while they are open', () => {
  const item: AssistantItem = { id: '1', kind: 'reminder', title: 't', body: '', due_at: '2026-01-01T00:00:00Z', done: false, changed_by: null, updated_at: '', deleted_at: null, notify_minutes: 0, assigned_link: null, repeat: null };
  expect(isOverdue(item)).toBe(true);
  expect(isOverdue({ ...item, done: true })).toBe(false);
  expect(isOverdue({ ...item, due_at: null })).toBe(false);
  expect(isOverdue(item, 0)).toBe(false);
});
