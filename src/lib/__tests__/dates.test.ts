import { describe, expect, it } from 'vitest';
import type { AssistantItem } from '../assistant';
import { keyDates, keyDatesBetween, keyDatesOn, nextRenewal, repeatsOn } from '../dates';
import { analyzeHealth, expiryTime } from '../health';
import { emptyEntry, type Entry, type RecordEntry } from '../types';

const item = (repeat: AssistantItem['repeat'], day: string, repeat_day?: number) => ({ repeat, repeat_day, due_at: new Date(`${day}T09:00`).toISOString(), deleted_at: null, done: false }) as AssistantItem;
const record = (kind: string, fields: Record<string, string>, more: Partial<RecordEntry> = {}): Entry => ({ ...(emptyEntry('record') as RecordEntry), kind, title: kind, fields, ...more });

describe('repeating reminders on the calendar', () => {
  it('shows only days after the one it is due', () => {
    expect(repeatsOn(item('day', '2027-01-05'), '2027-01-05')).toBe(false);
    expect(repeatsOn(item('day', '2027-01-05'), '2027-01-04')).toBe(false);
    expect(repeatsOn(item('day', '2027-01-05'), '2027-01-06')).toBe(true);
    expect(repeatsOn(item(null, '2027-01-05'), '2027-01-06')).toBe(false);
  });
  it('follows weeks, months and years', () => {
    expect(repeatsOn(item('week', '2027-01-05'), '2027-01-19')).toBe(true);
    expect(repeatsOn(item('week', '2027-01-05'), '2027-01-18')).toBe(false);
    expect(repeatsOn(item('month', '2027-01-31', 31), '2027-02-28')).toBe(true);
    expect(repeatsOn(item('month', '2027-02-28', 31), '2027-03-31')).toBe(true);
    expect(repeatsOn(item('month', '2027-02-28', 31), '2027-03-28')).toBe(false);
    expect(repeatsOn(item('month', '2027-02-28', 28), '2027-03-28')).toBe(true);
    expect(repeatsOn(item('year', '2027-01-05'), '2028-01-05')).toBe(true);
    expect(repeatsOn(item('year', '2027-01-05'), '2027-02-05')).toBe(false);
    expect(repeatsOn(item('year', '2028-02-29', 29), '2029-02-28')).toBe(true);
  });
});

describe('renewals', () => {
  it('moves to the next date, keeping the day of the month', () => {
    expect(nextRenewal('2027-01-31', 'Every month', '2027-02-10')).toBe('2027-02-28');
    expect(nextRenewal('2027-01-31', 'Every month', '2027-03-01')).toBe('2027-03-31');
    expect(nextRenewal('2027-01-10', 'Every month', '2027-02-10')).toBe('2027-02-10');
    expect(nextRenewal('2027-01-10', 'Every month', '2027-02-11')).toBe('2027-03-10');
    expect(nextRenewal('2025-11-10', 'Every 3 months', '2027-01-01')).toBe('2027-02-10');
    expect(nextRenewal('2024-02-29', 'Every year', '2027-01-01')).toBe('2027-02-28');
    expect(nextRenewal('2027-01-01', 'Every week', '2027-01-09')).toBe('2027-01-15');
    expect(nextRenewal('2027-01-01', 'Does not repeat', '2028-01-01')).toBe('2027-01-01');
    expect(nextRenewal('2027-01-01', undefined, '2028-01-01')).toBe('2027-01-01');
    expect(nextRenewal('2029-01-01', 'Every week', '2027-01-01')).toBe('2029-01-01');
  });
  it('collects dates from every kind of item, without the trash and archive', () => {
    const entries = [
      record('subscription', { renews: '2027-01-10', cycle: 'Every month' }), record('insurance', { expires: '2027-03-05' }), record('vehicle', { serviceDue: '2027-03-06', expires: '2027-03-07' }),
      record('subscription', { renews: '2027-03-10' }, { archivedAt: 1 }), record('subscription', { renews: '2027-03-10' }, { deletedAt: 1 }), record('subscription', { renews: 'soon' }),
      { ...emptyEntry('card'), title: 'card', expiry: '03/27' } as Entry, { ...emptyEntry('identity'), title: 'passport', documentExpiry: '2027-03-08' } as Entry,
    ];
    const found = keyDatesBetween(keyDates(entries), '2027-03-01', '2027-03-31').map((d) => `${d.entry.title} ${d.what} ${d.day}`);
    expect(found).toEqual(['insurance Expires 2027-03-05', 'vehicle Service due 2027-03-06', 'vehicle Expires 2027-03-07', 'passport Expires 2027-03-08', 'subscription Renews 2027-03-10', 'card Expires 2027-03-31']);
    expect(keyDatesOn(keyDates(entries), '2027-04-10')).toHaveLength(1);
    expect(keyDatesOn(keyDates(entries), '2026-12-10')).toHaveLength(0);
  });
  it('does not warn about subscriptions that renew by themselves', () => {
    const now = new Date('2027-03-01').getTime();
    const auto = record('subscription', { renews: '2027-01-10', cycle: 'Every month' });
    const once = record('subscription', { renews: '2027-03-10', cycle: 'Does not repeat' });
    expect(expiryTime(auto)).toBeNull();
    expect([...analyzeHealth([auto, once], now).expiring]).toEqual([once.id]);
  });
});
