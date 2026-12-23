import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newKdfParams } from '../crypto';
import { newDropKey, openNote, openSealed, sealNote } from '../dropbox';
import { mergeVaults } from '../merge';
import { emptyVault } from '../vault';

const server = vi.hoisted(() => ({ row: null as null | Record<string, unknown>, token: '' }));
vi.mock('../cloud', async (original) => ({
  ...(await original<typeof import('../cloud')>()),
  openRecovery: async (token: string) => { server.token = token; return server.row; },
}));
import { accessFor, carryRecovery, lockRecovery, newRecoveryCode, openRecoveryCode, parseRecoveryCode } from '../recovery';

const kdf = newKdfParams(1000);
const access = { email: 'a@b.c', auth: ['secret-1'], keys: ['key-1'] };
const store = ({ p_id, p_locked_key, p_sealed }: Awaited<ReturnType<typeof lockRecovery>>['row']) => { server.row = { id: p_id, locked_key: p_locked_key, sealed: p_sealed }; };
beforeEach(() => { server.row = null; });

describe('recovery code', () => {
  it('is long, random and forgiving about how it is typed', async () => {
    const code = await newRecoveryCode();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){5}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(await newRecoveryCode()).not.toBe(code);
    const plain = code.replaceAll('-', '');
    expect(await parseRecoveryCode(` ${code.toLowerCase().replaceAll('-', '  ')}\n`)).toBe(plain);
    expect(await parseRecoveryCode(code.replaceAll('0', 'o').replaceAll('1', 'l'))).toBe(plain);
  });
  it('notices typing mistakes', async () => {
    const plain = (await newRecoveryCode()).replaceAll('-', '');
    await expect(parseRecoveryCode(plain.slice(1))).rejects.toThrow('has 29');
    let missed = 0;
    for (let i = 0; i < 28; i++) {
      const wrong = plain.slice(0, i) + (plain[i] === 'A' ? 'B' : 'A') + plain.slice(i + 1);
      await parseRecoveryCode(wrong).then(() => missed++, () => {});
    }
    expect(missed).toBeLessThan(3); // 1 in 1024 each
  });
  it('opens what was locked, and what is stored gives nothing away', async () => {
    const code = await newRecoveryCode();
    const { row, key } = await lockRecovery(code, access, kdf);
    store(row);
    expect((await openRecoveryCode(code)).access).toEqual(access);
    const stored = JSON.stringify([row, key]);
    for (const secret of [code, code.replaceAll('-', ''), 'secret-1', 'key-1', server.token]) expect(stored).not.toContain(secret);
    expect(key.publicKey).not.toHaveProperty('d');
  });
  it('another code cannot open it', async () => {
    store((await lockRecovery(await newRecoveryCode(), access, kdf)).row);
    await expect(openRecoveryCode(await newRecoveryCode())).rejects.toThrow('could not be opened');
  });
  it('covers both passwords during a change, then only the new one', async () => {
    const code = await newRecoveryCode();
    const { row, key } = await lockRecovery(code, access, kdf);
    store(row);
    const cloud = { resealRecovery: async (_: string, sealed: unknown) => { server.row!.sealed = sealed; } } as never;
    const next = { email: 'a@b.c', auth: ['secret-2'], keys: ['key-2'] };
    const finish = await carryRecovery(cloud, key, access, next, 'old', 'new');
    expect((await openRecoveryCode(code)).access).toEqual({ email: 'a@b.c', auth: ['secret-1', 'secret-2'], keys: ['key-1', 'key-2'] });
    await finish();
    expect((await openRecoveryCode(code)).access).toEqual(next);
  });
  it('sealed things of one kind do not open as another', async () => {
    const key = await newDropKey();
    const sealed = await sealNote(key.publicKey, { title: 't', body: '', from: '' });
    expect((await openNote([key], sealed))?.title).toBe('t');
    await expect(openSealed(key.privateKey, sealed, 'onevault-recovery')).rejects.toThrow();
  });
  it('gives the server a different secret from the vault key', async () => {
    const a = await accessFor('A@b.c ', 'master', kdf);
    expect(a.email).toBe('a@b.c');
    expect(a.auth[0]).not.toBe(a.keys[0]);
  });
});

it('the newest code wins when devices merge, also when it was turned off', () => {
  const vault = (changedAt: number, extra = {}, updatedAt = 0) => ({ ...emptyVault(), settings: { ...emptyVault().settings, updatedAt, recovery: { id: `r${changedAt}`, publicKey: {}, changedAt, ...extra } } });
  expect(mergeVaults(vault(1, {}, 99), vault(2, { off: true })).settings.recovery).toMatchObject({ id: 'r2', off: true });
  expect(mergeVaults(vault(3), { ...emptyVault(), settings: { ...emptyVault().settings, updatedAt: 99 } }).settings.recovery?.id).toBe('r3');
});
