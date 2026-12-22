import { describe, expect, it } from 'vitest';
import { countInRange } from '../breach';
import { cardBrand, cardExpiryTime, isValidCardNumber } from '../cards';
import { deleteForever, duplicateEntry, parseNoteLines, parseTags, prepareForSave, purgeTrash, searchText, toggleNoteLine } from '../entries';
import { analyzeHealth } from '../health';
import { entriesFromCsv, parseCsv, withoutDuplicates } from '../importCsv';
import { mergeVaults } from '../merge';
import { generatePassphrase, passphraseBits } from '../password';
import { parseTotp, totpCode } from '../totp';
import { emptyEntry, type CardEntry, type Entry, type LoginEntry, type NoteEntry } from '../types';
import { emptyVault, newSession, openWithSession, sealVault } from '../vault';

const DAY = 86_400_000;
const login = (patch: Partial<LoginEntry> = {}): LoginEntry => ({ ...(emptyEntry('login') as LoginEntry), title: 'Site', ...patch });
const base32 = (s: string) => {
  const bits = [...s].map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join('');
  return (bits.match(/.{1,5}/g) ?? []).map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(b.padEnd(5, '0'), 2)]).join('');
};

describe('two-factor codes', () => {
  // RFC 6238 appendix B
  const seed = '1234567890';
  it.each([
    ['SHA1', seed.repeat(2), 59, '94287082'],
    ['SHA256', seed.repeat(4).slice(0, 32), 1111111109, '68084774'],
    ['SHA512', seed.repeat(7).slice(0, 64), 20000000000, '47863826'],
  ])('matches the RFC vector for %s', async (alg, key, seconds, code) => {
    const config = parseTotp(`otpauth://totp/x?secret=${base32(key)}&algorithm=${alg}&digits=8`)!;
    expect(await totpCode(config, seconds * 1000)).toBe(code);
  });

  it('accepts spaced keys and rejects unusable ones', () => {
    expect(parseTotp('jbsw y3dp ehpk 3pxp')?.digits).toBe(6);
    expect(parseTotp('not a key!')).toBeNull();
    expect(parseTotp('otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP')).toBeNull();
    expect(parseTotp('otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&period=0')).toBeNull();
  });
});

describe('saving entries', () => {
  it('keeps the replaced password and limits the history', () => {
    let e = prepareForSave(login({ password: 'p0' }), undefined, 1) as LoginEntry;
    expect(e.history).toEqual([]);
    for (let i = 1; i <= 12; i++) e = prepareForSave({ ...e, password: `p${i}` }, e, i + 1) as LoginEntry;
    expect(e.history).toHaveLength(10);
    expect(e.history[0]).toEqual({ password: 'p11', replacedAt: 13 });
    expect(e.passwordChangedAt).toBe(13);
  });

  it('leaves the password age alone when something else changes', () => {
    const e = prepareForSave(login({ password: 'x' }), undefined, 1) as LoginEntry;
    const edited = prepareForSave({ ...e, title: 'New' }, e, 99) as LoginEntry;
    expect([edited.passwordChangedAt, edited.history.length, edited.updatedAt]).toEqual([1, 0, 99]);
  });

  it('cleans up tags and does not copy history to duplicates', () => {
    expect(parseTags(' work, Work,, home ')).toEqual(['work', 'home']);
    const d = duplicateEntry(login({ history: [{ password: 'old', replacedAt: 1 }] })) as LoginEntry;
    expect(d.history).toEqual([]);
  });

  it('never searches secrets or hidden notes', () => {
    const custom = [{ id: '1', label: 'PIN', value: 'topsecret', secret: true }];
    expect(searchText(login({ password: 'hunter2', customFields: custom }))).not.toMatch(/hunter2|topsecret/);
    expect(searchText({ ...(emptyEntry('note') as NoteEntry), notes: 'body', concealed: true })).not.toContain('body');
  });
});

describe('trash', () => {
  it('purges only what has been there over 30 days, with a tombstone', () => {
    const now = Date.now();
    const stale = login({ deletedAt: now - 31 * DAY });
    const recent = login({ deletedAt: now - 2 * DAY });
    const out = purgeTrash({ ...emptyVault(), entries: [stale, recent, login()] }, now);
    expect(out.entries).toHaveLength(2);
    expect(out.deleted[stale.id]).toBe(now);
  });

  it('stays deleted after merging with a device that still has it', () => {
    const e = login();
    const local = deleteForever({ ...emptyVault(), entries: [e] }, [e.id]);
    expect(mergeVaults(local, { ...emptyVault(), entries: [e] }).entries).toHaveLength(0);
  });

  it('is ignored by the security check', () => {
    expect(analyzeHealth([login({ password: 'abc', deletedAt: 1 })]).weak.size).toBe(0);
  });
});

describe('notes', () => {
  it('ticks one checklist line and leaves other text untouched', () => {
    const text = '# keep **this**\n- [ ] milk\n- [x] eggs';
    expect(parseNoteLines(text)).toEqual([{ text: '# keep **this**' }, { text: 'milk', checked: false }, { text: 'eggs', checked: true }]);
    expect(toggleNoteLine(text, 1)).toBe('# keep **this**\n- [x] milk\n- [x] eggs');
    expect(toggleNoteLine(toggleNoteLine(text, 1), 1)).toBe(text);
    expect(toggleNoteLine(text, 0)).toBe(text);
  });
});

describe('cards', () => {
  it('checks numbers and recognises brands', () => {
    expect(isValidCardNumber('4111 1111 1111 1111')).toBe(true);
    expect(isValidCardNumber('4111 1111 1111 1112')).toBe(false);
    expect(['4111', '5500', '2221', '3782', '6521', '6070'].map(cardBrand)).toEqual(['Visa', 'Mastercard', 'Mastercard', 'American Express', 'Discover / RuPay', 'RuPay']);
  });

  it('flags cards near expiry', () => {
    const now = new Date(2026, 11, 22).getTime();
    const card = (expiry: string) => ({ ...(emptyEntry('card') as CardEntry), expiry });
    const [soon, past, fine, junk] = [card('01/27'), card('11/2026'), card('12/29'), card('13/27')];
    expect(analyzeHealth([soon, past, fine, junk], now).expiring).toEqual(new Set([soon.id, past.id]));
    expect(cardExpiryTime('12/26')).toBeGreaterThan(now);
  });

  it('flags passwords over a year old', () => {
    const e = login({ password: 'x', createdAt: 0, passwordChangedAt: 1000 });
    expect(analyzeHealth([e], 366 * DAY).old.size).toBe(1);
    expect(analyzeHealth([{ ...e, passwordChangedAt: 300 * DAY }], 366 * DAY).old.size).toBe(0);
  });
});

describe('CSV import', () => {
  it('parses quotes, commas and newlines', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n\r\n')).toEqual([['a', 'b'], ['x, "y"', '1\n2']]);
    expect(() => parseCsv('a\n"open')).toThrow(/damaged/);
  });

  it('reads a Chrome export', () => {
    const [e] = entriesFromCsv('name,url,username,password,note\ngithub.com,https://github.com/login,me,"p,w",hi') as LoginEntry[];
    expect(e).toMatchObject({ type: 'login', title: 'github.com', url: 'https://github.com/login', username: 'me', password: 'p,w', notes: 'hi' });
  });

  it('reads Bitwarden notes, folders and two-factor keys', () => {
    const csv = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nWork,1,login,A,,,0,a.com,u,p,JBSWY3DPEHPK3PXP\n,,note,N,text,,0,,,,';
    const [a, n] = entriesFromCsv(csv);
    expect(a).toMatchObject({ type: 'login', tags: ['Work'], favorite: true, totp: 'JBSWY3DPEHPK3PXP' });
    expect(n).toMatchObject({ type: 'note', title: 'N', notes: 'text' });
  });

  it('rejects other files and skips duplicates', () => {
    expect(() => entriesFromCsv('a,b\n1,2')).toThrow(/password column/);
    const csv = 'name,url,username,password\nA,a.com,u,p\nA,a.com,u,p';
    const first = withoutDuplicates(entriesFromCsv(csv), []);
    expect(first).toHaveLength(1);
    expect(withoutDuplicates(entriesFromCsv(csv), first)).toHaveLength(0);
  });
});

describe('sync', () => {
  it('uses the most recently changed settings', () => {
    const at = (autoLockMinutes: number, updatedAt: number) => ({ ...emptyVault(), settings: { autoLockMinutes, clipboardClearSeconds: 30, updatedAt } });
    expect(mergeVaults(at(1, 5), at(15, 9)).settings.autoLockMinutes).toBe(15);
    expect(mergeVaults(at(1, 9), at(15, 5)).settings.autoLockMinutes).toBe(1);
  });

  it('opens vaults saved before the new fields existed', async () => {
    const session = await newSession('pw');
    const old = { id: 'a', type: 'login', title: 'Old', notes: '', favorite: false, createdAt: 1, updatedAt: 2, username: 'u', password: 'p', url: '' };
    const file = await sealVault(session, { entries: [old as unknown as Entry], settings: emptyVault().settings, deleted: {} });
    expect((await openWithSession(session, file)).entries[0]).toEqual({ ...old, tags: [], customFields: [], images: [], totp: '', history: [] });
  });
});

describe('generator and breach lookup', () => {
  it('builds passphrases', () => {
    expect(generatePassphrase(6)).toMatch(/^[A-Z][a-z]+(-[a-z]+){5}-\d$/);
    expect(passphraseBits(7)).toBe(59);
  });
  it('finds a hash suffix and ignores padding rows', () => {
    expect(countInRange('AAA:3\r\nBBB:0\r\n', 'AAA')).toBe(3);
    expect(countInRange('AAA:3\r\nBBB:0\r\n', 'BBB')).toBe(0);
    expect(countInRange('AAA:3', 'CCC')).toBe(0);
  });
});
