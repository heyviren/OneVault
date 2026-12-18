import { describe, expect, it } from 'vitest';
import { mergeVaults } from '../merge';
import { emptyVault } from '../vault';
import { emptyEntry, type Entry } from '../types';

const entry = (title: string, updatedAt: number): Entry => ({ ...emptyEntry('note'), title, updatedAt });

describe('mergeVaults', () => {
  it('keeps entries added on either device', () => {
    const a = entry('a', 1), b = entry('b', 1);
    const merged = mergeVaults({ ...emptyVault(), entries: [a] }, { ...emptyVault(), entries: [b] });
    expect(merged.entries.map((e) => e.title).sort()).toEqual(['a', 'b']);
  });

  it('takes the most recent edit of the same entry', () => {
    const old = entry('old', 1);
    const fresh = { ...old, title: 'new', updatedAt: 2 };
    expect(mergeVaults({ ...emptyVault(), entries: [old] }, { ...emptyVault(), entries: [fresh] }).entries[0].title).toBe('new');
    expect(mergeVaults({ ...emptyVault(), entries: [fresh] }, { ...emptyVault(), entries: [old] }).entries[0].title).toBe('new');
  });

  it('applies deletions from the other device', () => {
    const now = Date.now();
    const e = entry('gone', now - 1000);
    const merged = mergeVaults({ ...emptyVault(), entries: [e] }, { ...emptyVault(), deleted: { [e.id]: now } });
    expect(merged.entries).toHaveLength(0);
    expect(merged.deleted[e.id]).toBe(now);
  });

  it('keeps an entry edited after it was deleted elsewhere', () => {
    const now = Date.now();
    const e = entry('revived', now);
    const merged = mergeVaults({ ...emptyVault(), entries: [e] }, { ...emptyVault(), deleted: { [e.id]: now - 1000 } });
    expect(merged.entries).toHaveLength(1);
  });

  it('keeps local settings', () => {
    const local = { ...emptyVault(), settings: { autoLockMinutes: 1, clipboardClearSeconds: 10 } };
    expect(mergeVaults(local, emptyVault()).settings.autoLockMinutes).toBe(1);
  });
});
