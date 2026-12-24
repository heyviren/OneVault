import { describe, expect, it } from 'vitest';
import type { AssistantItem } from '../assistant';
import { runTool, toolList, type AiContext } from '../aiTools';
import { mergeVaults } from '../merge';
import { emptyEntry, type AiAccess, type Entry, type EntryType } from '../types';
import { emptyVault } from '../vault';

const make = (type: EntryType, change: object) => ({ ...emptyEntry(type), ...change }) as Entry;
const entries = [
  make('login', { id: 'l', title: 'Netflix', username: 'SECRET-user', password: 'SECRET-pass', totp: 'SECRET-totp', notes: 'SECRET-note' }),
  make('card', { id: 'c', title: 'HDFC card', number: 'SECRET-4111', cvv: 'SECRET-cvv', pin: 'SECRET-pin' }),
  make('bank', { id: 'b', title: 'Bank', accountNumber: 'SECRET-acc' }),
  make('record', { id: 'w', title: 'Home', kind: 'wifi', fields: { password: 'SECRET-wifi' } }),
  make('record', { id: 'p', title: 'Priya', kind: 'person', notes: 'SECRET-about', fields: { phone: 'SECRET-phone', address: 'SECRET-addr', birthday: '1990-05-04' } }),
  make('record', { id: 's', title: 'Music', kind: 'subscription', notes: 'SECRET-sub', fields: { price: '₹199', website: 'SECRET-site' } }),
  make('note', { id: 'n', title: 'Trip', notes: 'Goa in May' }),
  make('note', { id: 'h', title: 'SECRET-hidden title', notes: 'SECRET-hidden', concealed: true }),
  make('note', { id: 'd', title: 'SECRET-deleted', notes: 'x', deletedAt: 1 }),
  make('record', { id: 'e', title: 'Swiggy', kind: 'expense', fields: { amount: '450', currency: 'INR', day: '2026-12-03', category: 'Food', ref: 'SECRET-ref', account: 'SECRET-card' } }),
];
const items = [{ id: 'r', kind: 'reminder', title: 'Rent', body: '', due_at: new Date('2026-12-28T09:30').toISOString(), done: false, deleted_at: null, repeat: null }] as AssistantItem[];
const all: AiAccess = { spending: true, notes: true, people: true, names: true };
const context = (can: AiAccess = all): AiContext => ({ data: { ...emptyVault(), entries }, items, can, read: new Map(), now: new Date('2026-12-24T10:00') });
const say = (name: string, input: object = {}, c = context()) => { const o = runTool(name, input, c); return 'say' in o ? JSON.stringify(o.say) : 'a change'; };
const change = (name: string, input: object, c = context()) => { const o = runTool(name, input, c); if (!('change' in o)) throw new Error('no change'); return o.change; };

describe('what the chat can read', () => {
  it('never includes secrets, even with everything allowed', () => {
    const c = context();
    const text = ['list_reminders', 'list_expenses', 'list_subscriptions', 'search_notes', 'list_people', 'list_item_names'].map((n) => say(n, {}, c)).join() + say('spending_report', { month: '2026-12' }, c);
    for (const seen of ['Netflix', 'HDFC card', 'Priya', '₹199', 'Goa', 'Swiggy', 'Rent']) expect(text).toContain(seen);
    expect(text).not.toContain('SECRET');
  });
  it('searching for a secret does not reveal that it is there', () => {
    expect(say('list_item_names', { query: 'SECRET-pass' })).toContain('"total":0');
    expect(say('list_people', { query: 'SECRET-phone' })).toContain('"total":0');
    expect(say('search_notes', { query: 'SECRET-hidden' })).toContain('"total":0');
    for (const id of ['h', 'd', 'l']) expect(() => say('read_note', { id })).toThrow('no note');
  });
  it('needs permission for each kind, whatever Claude asks for', () => {
    expect(toolList({}).map((t) => t.name)).toEqual(['list_reminders', 'add_reminder', 'update_reminder', 'add_note', 'add_expense']);
    for (const [n, i] of [['search_notes', {}], ['read_note', { id: 'n' }], ['edit_note', { id: 'n', text: '' }], ['list_expenses', {}], ['spending_report', { month: '2026-12' }], ['list_people', {}], ['list_item_names', {}], ['delete_everything', {}]] as const) expect(() => say(n, i, context({}))).toThrow('not allowed');
  });
  it('describes its tools in plain JSON', () => {
    for (const t of toolList(all)) expect(t.input_schema).toMatchObject({ type: 'object' });
    expect(toolList(all)).toHaveLength(13);
  });
});

describe('what the chat can propose', () => {
  it('reads local times as the user means them', () => {
    const c = change('add_reminder', { title: 'Call', date: '2027-01-05', time: '18:00', repeat: 'month' });
    expect(c.kind === 'reminder' && c.draft).toMatchObject({ due_at: new Date('2027-01-05T18:00').toISOString(), notify_minutes: 0, repeat: 'month' });
    const u = change('update_reminder', { id: 'r', date: '2026-12-30' });
    expect(u.kind === 'update' && u.change).toEqual({ due_at: new Date('2026-12-30T09:30').toISOString() });
  });
  it('refuses input that makes no sense', () => {
    expect(() => change('add_reminder', { title: 'x', date: '2026-02-30' })).toThrow('Wrong input');
    expect(() => change('add_reminder', { title: 'x', repeat: 'day' })).toThrow('needs a date');
    expect(() => change('add_expense', { merchant: 'x', amount: -5, date: '2026-12-01' })).toThrow('Wrong input');
    expect(() => change('update_reminder', { id: 'nope', done: true })).toThrow('no reminder');
    expect(() => change('update_reminder', { id: 'r' })).toThrow('what to change');
    expect(() => change('update_reminder', { id: 'r', trash: false })).toThrow('Wrong input');
  });
  it('uses the main currency and hides long numbers', () => {
    const c = change('add_expense', { merchant: 'Shop 4111 1111 1111 1111', amount: 99.5, date: '2026-12-01' });
    expect(c.kind === 'expense' && c.expense).toMatchObject({ currency: 'INR', amount: 99.5, merchant: 'Shop ••1111' });
  });
  it('only edits a note it has read, and only if nothing changed since', () => {
    const c = context();
    expect(() => change('edit_note', { id: 'n', text: 'new' }, c)).toThrow('Read the note first');
    say('read_note', { id: 'n' }, c);
    expect(change('edit_note', { id: 'n', text: 'new' }, c)).toMatchObject({ kind: 'edit', base: 'Goa in May', title: 'Trip' });
    const later = { ...c, data: { ...c.data, entries: entries.map((e) => (e.id === 'n' ? { ...e, notes: 'changed' } : e)) } };
    expect(() => change('edit_note', { id: 'n', text: 'new' }, later)).toThrow('Read the note first');
  });
});

it('a removed key does not come back from another device', () => {
  const v = (key: string, changedAt: number, updatedAt: number) => ({ ...emptyVault(), settings: { ...emptyVault().settings, updatedAt, ai: { key, model: 'm', can: {}, changedAt } } });
  expect(mergeVaults(v('sk', 1, 99), v('', 2, 0)).settings.ai?.key).toBe('');
  expect(mergeVaults(v('', 2, 0), v('sk', 1, 99)).settings.ai?.key).toBe('');
});
