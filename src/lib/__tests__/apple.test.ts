import { describe, expect, it } from 'vitest';
import { biometricName } from '../biometric';
import { loginsToCsv } from '../exportCsv';
import { decryptImage, encryptImage } from '../images';
import { entriesFromCsv, parseCsv } from '../importCsv';
import { matchesSite } from '../match';
import { generateEmailAlias } from '../password';
import { missingTwoFactor } from '../twofa';
import { emptyEntry, type LoginEntry } from '../types';

const login = (patch: Partial<LoginEntry>): LoginEntry => ({ ...(emptyEntry('login') as LoginEntry), title: 'Site', password: 'p', ...patch });

describe('autofill site matching', () => {
  it.each([
    ['github.com', 'https://github.com/login', true],
    ['https://www.github.com/x', 'https://github.com/', true],
    ['github.com', 'https://gist.github.com/', true],
    ['http://old.test', 'http://old.test/', true],
    ['http://localhost:3000', 'http://localhost:5173/', true],
    ['github.com', 'https://github.com.evil.io/', false],
    ['github.com', 'https://evilgithub.com/', false],
    ['github.com', 'https://evil.io/?u=https://github.com', false],
    ['github.com', 'https://github.com@evil.io/', false],
    ['gist.github.com', 'https://github.com/', false],
    ['github.com', 'http://github.com/', false],
    ['com', 'https://github.com/', false],
    ['1.1.1.1', 'https://9.1.1.1.1.evil/', false],
    ['', 'https://github.com/', false],
    ['github.com', 'chrome://settings', false],
  ])('%s on %s → %s', (saved, page, expected) => expect(matchesSite(saved, page)).toBe(expected));
});

describe('exports', () => {
  it('writes the columns Apple Passwords expects and survives awkward values', () => {
    const e = login({ url: 'a.com', username: 'u', password: 'p,"q"\nr', totp: 'jbsw y3dp ehpk 3pxp', notes: 'n' });
    const rows = parseCsv(loginsToCsv([e, login({ deletedAt: 1 }), emptyEntry('note')], 'apple'));
    expect(rows).toEqual([
      ['Title', 'URL', 'Username', 'Password', 'Notes', 'OTPAuth'],
      ['Site', 'https://a.com/', 'u', 'p,"q"\nr', 'n', 'otpauth://totp/Site?secret=JBSWY3DPEHPK3PXP'],
    ]);
    expect(entriesFromCsv(loginsToCsv([e], 'google'))[0]).toMatchObject({ username: 'u', password: 'p,"q"\nr' });
  });
});

describe('images', () => {
  it('round-trips with its own key and rejects another', async () => {
    const bytes = new Uint8Array([1, 2, 3, 250]);
    const a = await encryptImage(bytes);
    const b = await encryptImage(bytes);
    expect(new Uint8Array(await decryptImage(a.key, a.image))).toEqual(bytes);
    expect(a.key).not.toBe(b.key);
    await expect(decryptImage(b.key, a.image)).rejects.toThrow();
  });
});

describe('device names and suggestions', () => {
  it('names the unlock method people know', () => {
    expect(biometricName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', 5)).toBe('Face ID');
    expect(biometricName('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 5)).toBe('Face ID or Touch ID');
    expect(biometricName('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 0)).toBe('Touch ID');
    expect(biometricName('Mozilla/5.0 (Linux; Android 16)', 5)).toBe('fingerprint');
    expect(biometricName('Mozilla/5.0 (Windows NT 10.0)', 0)).toBe('Windows Hello');
  });
  it('makes email aliases and finds logins without two-factor codes', () => {
    expect(generateEmailAlias('me+old@mail.com')).toMatch(/^me\+[a-z0-9]{8}@mail\.com$/);
    const gh = login({ url: 'https://github.com' });
    expect(missingTwoFactor([gh, login({ url: 'github.com', totp: 'X' }), login({ url: 'notgithub.com' })])).toEqual(new Set([gh.id]));
  });
});
