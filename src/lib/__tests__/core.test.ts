import { describe, expect, it } from 'vitest';
import { decryptJson, deriveKey, encryptJson, newKdfParams } from '../crypto';
import { estimateStrength, generatePassword, DEFAULT_GENERATOR } from '../password';
import { analyzeHealth, hostOf, safeHref } from '../health';
import { emptyEntry, type LoginEntry } from '../types';

const fastKdf = () => newKdfParams(1000);

describe('crypto', () => {
  it('round-trips JSON with the right password', async () => {
    const kdf = fastKdf();
    const key = await deriveKey('correct horse', kdf);
    const payload = await encryptJson(key, { hello: 'world' });
    expect(payload.data).not.toContain('world');
    expect(await decryptJson(await deriveKey('correct horse', kdf), payload)).toEqual({ hello: 'world' });
  });

  it('rejects the wrong password', async () => {
    const kdf = fastKdf();
    const payload = await encryptJson(await deriveKey('right', kdf), { a: 1 });
    await expect(decryptJson(await deriveKey('wrong', kdf), payload)).rejects.toThrow();
  });

  it('uses a fresh IV for every encryption', async () => {
    const key = await deriveKey('pw', fastKdf());
    const a = await encryptJson(key, 1);
    const b = await encryptJson(key, 1);
    expect(a.iv).not.toBe(b.iv);
  });
});

describe('password generator', () => {
  it('honours length and character sets', () => {
    const pw = generatePassword({ ...DEFAULT_GENERATOR, length: 32, symbols: false });
    expect(pw).toHaveLength(32);
    expect(pw).toMatch(/^[a-zA-Z0-9]+$/);
    expect(pw).toMatch(/[a-z]/);
    expect(pw).toMatch(/[A-Z]/);
    expect(pw).toMatch(/[0-9]/);
  });

  it('avoids ambiguous characters when asked', () => {
    for (let i = 0; i < 50; i++) expect(generatePassword({ ...DEFAULT_GENERATOR, length: 64 })).not.toMatch(/[Il1O0o]/);
  });

  it('returns empty string with no sets selected', () => {
    expect(generatePassword({ ...DEFAULT_GENERATOR, lower: false, upper: false, digits: false, symbols: false })).toBe('');
  });

  it('rates strength sensibly', () => {
    expect(estimateStrength('password').score).toBeLessThan(2);
    expect(estimateStrength('aaaaaaaaaaaaaaaaaaaa').score).toBeLessThan(2);
    expect(estimateStrength(generatePassword(DEFAULT_GENERATOR)).score).toBe(4);
  });
});

describe('health', () => {
  const login = (password: string): LoginEntry => ({ ...(emptyEntry('login') as LoginEntry), password });

  it('flags weak and reused passwords', () => {
    const a = login('hunter2');
    const b = login('Xk9#mP2$vL8@qR5!');
    const c = login('Xk9#mP2$vL8@qR5!');
    const h = analyzeHealth([a, b, c]);
    expect([...h.weak]).toEqual([a.id]);
    expect(h.reused).toEqual(new Set([b.id, c.id]));
  });

  it('parses hosts and only allows http(s) links', () => {
    expect(hostOf('www.github.com/login')).toBe('github.com');
    expect(safeHref('example.com')).toBe('https://example.com/');
    expect(safeHref('javascript:alert(1)')).toBeNull();
  });
});
