import { describe, expect, it } from 'vitest';
import { receiveDrops } from '../expenses';
import { cleanSubscription } from '../subscriptionData';
import { DEFAULT_SETTINGS, emptyEntry, type RecordEntry, type VaultData } from '../types';

const vault = (entries: VaultData['entries'] = []): VaultData => ({ entries, settings: { ...DEFAULT_SETTINGS }, deleted: {} });
const drop = (id: string, ...subscriptions: unknown[]) => ({ id, note: { title: 'Subscriptions', body: '', from: 'Claude', subscriptions } });
const netflix = { name: 'Netflix', plan: 'Premium', amount: 649, currency: 'INR', cycle: 'Every month', renews: '2027-01-05', account: 'me@example.com', website: 'netflix.com/account' };

describe('subscriptions from assistants', () => {
  it('checks what is sent', () => {
    expect(cleanSubscription(null)).toBeNull();
    expect(cleanSubscription({ name: '  ' })).toBeNull();
    const clean = cleanSubscription({ ...netflix, cycle: 'Every fortnight', renews: '2027-02-30', website: 'javascript:alert(1)', account: 'card 4111 1111 1111 1234' })!;
    expect(clean).toMatchObject({ name: 'Netflix', cycle: '', renews: '', website: '', account: 'card ••1234' });
    expect(cleanSubscription({ name: 'X', amount: 5 })!.price).toBe('');
  });

  it('files them in the Subscriptions section, once', () => {
    const once = receiveDrops(vault(), [drop('d1', netflix, { name: 'iCloud+', amount: 0.99, currency: 'USD', cycle: 'Every month' })]);
    const [a, b] = once.entries as RecordEntry[];
    expect([a.id, a.type, a.kind, a.title]).toEqual(['d1', 'record', 'subscription', 'Netflix']);
    expect(a.fields).toMatchObject({ plan: 'Premium', price: '₹649', cycle: 'Every month', renews: '2027-01-05', website: 'https://netflix.com/account', from: 'Claude' });
    expect(a.notes).toContain('Added by Claude');
    expect([b.id, b.fields.price]).toEqual(['d1-1', '$0.99']);
    expect(receiveDrops(once, [drop('d1', netflix)])).toBe(once);
  });

  it('leaves out one already saved under the same name, and marks the delivery as collected', () => {
    const mine = { ...(emptyEntry('record') as RecordEntry), kind: 'subscription', title: 'netflix', fields: {} };
    const next = receiveDrops(vault([mine]), [drop('d2', netflix)]);
    expect(next.entries).toHaveLength(1);
    expect('d2' in next.deleted).toBe(true);
  });
});
