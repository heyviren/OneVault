import { describe, expect, it } from 'vitest';
import type { AssistantItem } from '../assistant';
import { analyzeHealth, securityScore } from '../health';
import { mergeVaults } from '../merge';
import { DEFAULT_SETTINGS, emptyEntry, type LoginEntry, type NoteEntry, type VaultData } from '../types';
import { countdown, DEFAULT_WIDGETS, moveWidget, newestChecklist, smartCards, widgetLayout } from '../widgets';

const at = (h: number, m = 0, day = 10) => new Date(2027, 0, day, h, m).getTime();
const item = (title: string, due: number | null, more: Partial<AssistantItem> = {}): AssistantItem => ({
  id: title, kind: 'reminder', title, body: '', due_at: due ? new Date(due).toISOString() : null, done: false, changed_by: null, updated_at: '', deleted_at: null, notify_minutes: null, assigned_link: null, repeat: null, ...more,
});
const none = analyzeHealth([]);

describe('layout', () => {
  it('starts with defaults, and keeps an emptied page empty', () => {
    expect(widgetLayout(undefined)).toEqual(DEFAULT_WIDGETS);
    expect(widgetLayout([])).toEqual([]);
  });
  it('drops repeats and unknown widgets, even names every object has', () => {
    expect(widgetLayout([{ id: 'next', wide: true }, { id: 'next', wide: false }, { id: 'constructor', wide: true }, { id: 'week', wide: false }])).toEqual([{ id: 'next', wide: true }, { id: 'week', wide: true }]);
  });
  it('moves both ways and never off the ends', () => {
    const l = ['a', 'b', 'c'].map((id) => ({ id }));
    expect(moveWidget(l, 'a', 2).map((w) => w.id)).toEqual(['b', 'c', 'a']);
    expect(moveWidget(l, 'c', 0).map((w) => w.id)).toEqual(['c', 'a', 'b']);
    expect(moveWidget(l, 'c', 3)).toBe(l);
    expect(moveWidget(l, 'x', 0)).toBe(l);
  });
  it('merges on its own, so an old device cannot bring back an old setting', () => {
    const vault = (s: Partial<VaultData['settings']>): VaultData => ({ entries: [], deleted: {}, settings: { ...DEFAULT_SETTINGS, ...s } });
    const phone = vault({ shareNotes: true, updatedAt: 1, widgets: [{ id: 'week', wide: true }], widgetsAt: 9 });
    const pc = vault({ shareNotes: false, updatedAt: 5 });
    for (const merged of [mergeVaults(phone, pc), mergeVaults(pc, phone)]) {
      expect(merged.settings.shareNotes).toBe(false);
      expect(merged.settings.widgets).toEqual([{ id: 'week', wide: true }]);
    }
  });
});

describe('countdown', () => {
  const now = at(9);
  it.each([
    [at(9, 5), 'in 5 min'], [at(11, 5), 'in 2 h 5 min'], [at(23), 'in 14 h'], [at(8, 0, 13), 'in 3 days'], [at(9), 'Now'], [at(8, 48), '12 min late'], [at(9, 0, 8), '2 days late'],
  ])('%s', (t, text) => expect(countdown(new Date(t).toISOString(), now)).toBe(text));
});

describe('smart stack', () => {
  const show = (items: AssistantItem[], now: number) => smartCards({ items, entries: [], people: [], health: none, now }).map((c) => `${c.key}:${c.text}`);
  it('changes as the day goes on', () => {
    const items = [item('Pills', at(10))];
    expect(show(items, at(9))).toEqual(['next:in 1 h']);
    expect(show(items, at(10, 30))).toEqual(['late:30 min late']);
  });
  it('leaves out done, deleted and far-off reminders', () => {
    expect(show([item('a', at(8), { done: true }), item('b', at(8), { deleted_at: 'x' }), item('c', at(8, 0, 20))], at(9))).toEqual(['clear:Enjoy your day']);
  });
});

describe('checklist', () => {
  const note = (title: string, notes: string, more: Partial<NoteEntry> = {}) => ({ ...(emptyEntry('note') as NoteEntry), title, notes, updatedAt: 5, ...more });
  it('uses the newest open one with its real line numbers, never a hidden note', () => {
    const found = newestChecklist([note('Old', '- [ ] x', { updatedAt: 1 }), note('Shop', 'Hi\n- [x] milk\n- [ ] **eggs**', { rich: true }), note('Secret', '- [ ] pin', { concealed: true, updatedAt: 9 }), note('Done', '- [x] y', { updatedAt: 8 })]);
    expect(found?.note.title).toBe('Shop');
    expect(found?.open).toEqual([{ text: 'eggs', line: 2 }]);
  });
});

it('scores passwords, and gives none without any', () => {
  const login = (password: string) => ({ ...(emptyEntry('login') as LoginEntry), title: password, password });
  const all = [login('Kx9$mQ2v!LpTz7'), login('123456')];
  expect(securityScore(all, analyzeHealth(all), new Set(), null)).toBe(50);
  expect(securityScore([], none, new Set(), null)).toBeNull();
});
