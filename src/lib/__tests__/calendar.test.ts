import { describe, expect, it } from 'vitest';
import { encryptFor, fromB64u, identify, newSenderKeys, toB64u } from '../../../supabase/functions/send-reminders/webpush';
import type { AssistantItem } from '../assistant';
import { changedSince, missingFrom, restoreBackup } from '../backups';
import { byDay, dayKey, monthDays, toIso, weekStart } from '../calendar';
import { deleteForever } from '../entries';
import { mergeVaults } from '../merge';
import { emptyEntry, type Entry, type VaultData } from '../types';
import { emptyVault } from '../vault';

const item = (due_at: string | null, x: Partial<AssistantItem> = {}): AssistantItem => ({
  id: 'i', kind: 'reminder', title: 't', body: '', due_at, done: false, changed_by: null, updated_at: '', deleted_at: null, notify_minutes: 0, assigned_link: null, repeat: null, ...x,
});
const entry = (id: string, title: string, updatedAt = 1): Entry => ({ ...emptyEntry('note'), id, title, updatedAt, createdAt: 1 }) as Entry;
const vault = (...entries: Entry[]): VaultData => ({ ...emptyVault(), entries });

describe('calendar', () => {
  it('shows whole weeks that contain every day of the month', () => {
    for (const first of [0, 1, 6]) {
      for (let m = 0; m < 24; m++) {
        const cells = monthDays(2027, m, first);
        const inMonth = cells.filter((d) => d.getMonth() === m % 12);
        expect(cells.length % 7).toBe(0);
        expect(cells[0].getDay()).toBe(first);
        expect(inMonth.map((d) => d.getDate())).toEqual(Array.from({ length: new Date(2027, m + 1, 0).getDate() }, (_, i) => i + 1));
      }
    }
  });
  it('knows where weeks start', () => {
    expect(weekStart('en-US')).toBe(0);
    expect(weekStart('de-DE')).toBe(1);
    expect(weekStart('not a language')).toBe(0);
  });
  it('puts items on their local day in time order, without deleted ones', () => {
    const at = (h: number) => new Date(2027, 0, 5, h).toISOString();
    const days = byDay([item(at(23), { id: 'b' }), item(at(0), { id: 'a' }), item(at(5), { id: 'x', deleted_at: at(6) }), item(null)]);
    expect([...days.keys()]).toEqual(['2027-01-05']);
    expect(days.get('2027-01-05')!.map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('turns a local date and time into the right moment', () => {
    expect(toIso('2027-01-05', '18:30')).toBe(new Date(2027, 0, 5, 18, 30).toISOString());
    expect(dayKey(new Date(toIso('2027-03-28', '')!))).toBe('2027-03-28');
    expect(toIso('', '10:00')).toBeNull();
  });
});

describe('restoring a backup', () => {
  it('brings back what is missing or trashed and leaves the rest alone', () => {
    const backup = vault(entry('a', 'A'), entry('b', 'B'), entry('c', 'C'));
    const now = deleteForever(vault({ ...entry('a', 'A'), deletedAt: 5, updatedAt: 5 } as Entry, entry('b', 'B'), entry('c', 'C edited', 9), entry('d', 'new')), ['b'], 6);
    expect(missingFrom(now, backup).map((e) => e.id)).toEqual(['a', 'b']);
    const next = restoreBackup(now, backup, false, 100);
    expect(next.entries.filter((e) => !e.deletedAt).map((e) => e.title).sort()).toEqual(['A', 'B', 'C edited', 'new']);
    // Another device that still has the deletion must not delete them again.
    expect(mergeVaults(now, next).entries.filter((e) => !e.deletedAt)).toHaveLength(4);
  });
  it('can go back completely, keeping the replaced version in the trash', () => {
    const backup = vault(entry('c', 'C'));
    const now = vault(entry('c', 'blank', 9), entry('d', 'new'));
    expect(changedSince(now, backup)).toHaveLength(1);
    const next = restoreBackup(now, backup, true, 100);
    expect(next.entries.filter((e) => !e.deletedAt).map((e) => e.title).sort()).toEqual(['C', 'new']);
    expect(next.entries.find((e) => e.deletedAt)!.title).toBe('blank (before restoring a backup)');
  });
  it('recovers a vault that a bug emptied', () => {
    expect(restoreBackup(emptyVault(), vault(entry('a', 'A'), entry('b', 'B')), false).entries).toHaveLength(2);
  });
});

describe('web push', () => {
  it('matches the worked example in RFC 8291', async () => {
    const pub = fromB64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', x: toB64u(pub.slice(1, 33)), y: toB64u(pub.slice(33)) };
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const keys = {
      publicKey: await crypto.subtle.importKey('jwk', jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']),
    };
    const device = { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
    const body = await encryptFor(device, 'When I grow up, I want to be a watermelon', { salt: fromB64u('DGv6ra1nlYgDCS1FRnbzlw'), keys });
    expect(toB64u(body)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });
  it('signs who is sending, for that push service only', async () => {
    const sender = await newSenderKeys();
    const header = await identify('https://web.push.apple.com/abc', sender, 'https://example.test', 0);
    const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    const [h, c, s] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(fromB64u(c)))).toEqual({ aud: 'https://web.push.apple.com', exp: 43_200, sub: 'https://example.test' });
    const key = await crypto.subtle.importKey('raw', fromB64u(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64u(s), new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });
});
