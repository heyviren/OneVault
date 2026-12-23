import { describe, expect, it } from 'vitest';
import type { AssistantItem } from '../assistant';
import { mergeVaults } from '../merge';
import { searchAll } from '../search';
import { emptyEntry, type Entry } from '../types';
import { emptyVault } from '../vault';

const make = (type: Entry['type'], over: object) => ({ ...emptyEntry(type), ...over }) as Entry;
const login = make('login', { title: 'Netflix', username: 'asha', password: 'hunter-secret' });
const note = make('note', { title: 'Trip', notes: 'Netflix list for Goa' });
const hidden = make('note', { title: 'Diary', notes: 'goa secret', concealed: true });
const person = make('record', { title: 'Ravi Goa', kind: 'person', fields: {} });
const expense = make('record', { title: 'Swiggy', kind: 'expense', fields: { amount: '450.50', currency: 'INR', day: '2026-12-20', category: 'Food', account: 'HDFC 1234' } });
const trashed = make('login', { title: 'Netflix old', deletedAt: 1 });
const item = { id: 'r', kind: 'reminder', title: 'Pay Netflix', body: '', due_at: null, done: false, deleted_at: null } as unknown as AssistantItem;
const all = [login, note, hidden, person, expense, trashed];
const names = (q: string) => searchAll(q, all, [item]).map((g) => [g.name, g.found.map((f) => f.title)]);

describe('searchAll', () => {
  it('finds everything at once, best name match first, without the trash', () => {
    expect(names('netflix')).toEqual([['Vault', ['Netflix']], ['Reminders and shared notes', ['Pay Netflix']], ['Notes', ['Trip']]]);
  });
  it('needs every word, in any order', () => {
    expect(names('goa trip')).toEqual([['Notes', ['Trip']]]);
  });
  it('never matches passwords or the text of hidden notes', () => {
    expect(names('hunter')).toEqual([]);
    expect(names('goa').flat(2)).not.toContain('Diary');
    expect(names('diary')).toEqual([['Notes', ['Diary']]]);
  });
  it('finds expenses by shop, category, account and amount', () => {
    for (const q of ['swig', 'food', '1234', '450.5']) expect(names(q).flat(2)).toContain('Swiggy');
  });
  it('finds places by other words for them', () => {
    expect(names('dark mode')).toEqual([['Go to', ['Appearance']]]);
  });
  it('says how many there are when it lists fewer', () => {
    const [g] = searchAll('site', Array.from({ length: 8 }, (_, i) => make('login', { title: `Site ${i}` })), null);
    expect([g.found.length, g.total]).toEqual([5, 8]);
  });
  it('is empty for an empty search', () => expect(searchAll('  ', all, [item])).toEqual([]));
});

it('keeps finished setup steps from both devices', () => {
  const a = emptyVault();
  const b = emptyVault();
  a.settings = { ...a.settings, setup: { kit: true } };
  b.settings = { ...b.settings, setup: { hidden: true }, updatedAt: 5 };
  expect(mergeVaults(a, b).settings.setup).toEqual({ kit: true, hidden: true });
  expect(mergeVaults(emptyVault(), emptyVault()).settings).not.toHaveProperty('setup');
});
