import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { emergencyUrl, newEmergencyKey, openEmergencyVault, opensAt, parseEmergencyUrl, wrapVaultKey } from '../emergency';
import { searchText } from '../entries';
import { analyzeHealth, changePasswordUrl } from '../health';
import { mergeVaults } from '../merge';
import { otpauthLabel, qrPath } from '../qr';
import { parseWifiCode, wifiCode } from '../records';
import { shareable } from '../share';
import { newSshKey } from '../ssh';
import { emptyEntry, type Entry, type LoginEntry, type RecordEntry, type VaultData } from '../types';
import { missingTwoFactor } from '../twofa';
import { newSession, openWithSession, sealVault } from '../vault';

const login = (x: Partial<LoginEntry>): LoginEntry => ({ ...(emptyEntry('login') as LoginEntry), title: 'T', ...x });
const record = (kind: string, fields: Record<string, string>): RecordEntry => ({ ...(emptyEntry('record') as RecordEntry), title: 'R', kind, fields });
const vault = (entries: Entry[]): VaultData => ({ entries, settings: { autoLockMinutes: 5, clipboardClearSeconds: 30 }, deleted: {} });

describe('emergency access', () => {
  it('opens the vault with the link, and only with the right link', async () => {
    const session = await newSession('master-pass');
    const file = await sealVault(session, vault([login({ password: 'hunter2' })]));
    const contact = newEmergencyKey();
    const wrapped = await wrapVaultKey(contact, 'master-pass', session.kdf);
    const link = parseEmergencyUrl(new URL(emergencyUrl('https://x.test', contact)).hash)!;
    expect((await openEmergencyVault(link, wrapped, file.payload)).entries).toMatchObject([{ password: 'hunter2' }]);
    await expect(openEmergencyVault(newEmergencyKey(), wrapped, file.payload)).rejects.toThrow();
    const wrong = await wrapVaultKey(contact, 'other-pass', session.kdf);
    await expect(openEmergencyVault(link, wrong, file.payload)).rejects.toThrow();
  });
  it('works out when someone gets in', () => {
    expect(opensAt({ requested_at: null, wait_days: 7 })).toBeNull();
    expect(opensAt({ requested_at: '2026-01-01T00:00:00Z', wait_days: 7 })).toBe(Date.parse('2026-01-08T00:00:00Z'));
  });
  it('keeps every link when devices merge, and through saving', async () => {
    const [a, b] = [newEmergencyKey(), newEmergencyKey()];
    const merged = mergeVaults({ ...vault([]), emergency: [a] }, { ...vault([]), emergency: [a, b] });
    expect(merged.emergency).toHaveLength(2);
    const s = await newSession('p');
    expect((await openWithSession(s, await sealVault(s, merged))).emergency).toEqual(merged.emergency);
  });
});

describe('more item types', () => {
  it('writes and reads Wi-Fi codes, special characters included', () => {
    const f = { network: 'Ca;fé "5G"', password: 'a\\b;c:d,e', security: 'WPA / WPA2 / WPA3', hidden: 'Yes' };
    expect(parseWifiCode(wifiCode(f))).toEqual(f);
    expect(wifiCode({ network: 'Open', password: '', security: 'None' })).toBe('WIFI:T:nopass;S:Open;;');
    expect(parseWifiCode('https://x.test')).toBeNull();
  });
  it('finds and shares records without leaking secrets into search', () => {
    const e = record('software', { product: 'Editor', licenseKey: 'SECRET-1' });
    expect(searchText(e)).toContain('editor');
    expect(searchText(e)).not.toContain('secret-1');
    expect(shareable(e)).toMatchObject([{ value: 'Editor', secret: false }, { value: 'SECRET-1', secret: true }]);
  });
  it('shows kinds from newer versions, with every field treated as secret', () => {
    const e = record('from-the-future', { a: 'b' });
    expect(shareable(e)).toEqual([{ label: 'a', value: 'b', secret: true }]);
    expect(searchText(e)).not.toContain(' b');
  });
  it('makes SSH keys in the OpenSSH layout', async () => {
    const k = await newSshKey('my laptop\nx');
    expect(k.publicKey).toMatch(/^ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[\w+/=]+ my laptop x$/);
    expect(k.privateKey).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----\n/);
  });
});

describe('QR codes', () => {
  it('can be read back', () => {
    for (const text of ['WIFI:T:WPA;S:Café;P:pässwörd;;', `otpauth://totp/x?secret=${'A'.repeat(200)}`]) {
      const { size, path } = qrPath(text);
      const scale = 4;
      const n = size * scale;
      const px = new Uint8ClampedArray(n * n * 4).fill(255);
      for (const m of path.matchAll(/M(\d+) (\d+)/g)) for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) px.fill(0, ((Number(m[2]) * scale + y) * n + Number(m[1]) * scale + x) * 4, ((Number(m[2]) * scale + y) * n + Number(m[1]) * scale + x) * 4 + 3);
      expect(jsQR(px, n, n)?.data).toBe(text);
    }
    expect(qrcode).toBeTypeOf('function');
  });
  it('names the site and account', () => {
    expect(otpauthLabel('otpauth://totp/GitHub:me%40x.test?secret=A&issuer=GitHub')).toEqual({ issuer: 'GitHub', account: 'me@x.test' });
    expect(otpauthLabel('otpauth://totp/me?secret=A')).toEqual({ issuer: '', account: 'me' });
    expect(otpauthLabel('otpauth://totp/100%?secret=A').account).toBe('100%');
  });
});

describe('security check', () => {
  it('spots unsafe sites but not ones at home', () => {
    const urls = ['http://shop.test', 'https://ok.test', 'http://192.168.1.1', 'http://localhost:3000', 'http://nas.local', 'ok.test'];
    const e = urls.map((url) => login({ url, password: crypto.randomUUID() }));
    expect([...analyzeHealth(e).insecure]).toEqual([e[0].id]);
  });
  it('leaves archived items alone and warns about renewals', () => {
    const old = login({ password: '123', archivedAt: 1, url: 'https://github.com' });
    const sub = record('subscription', { renews: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10) });
    const h = analyzeHealth([old, sub]);
    expect([h.weak.size, missingTwoFactor([old]).size, h.expiring.has(sub.id)]).toEqual([0, 0, true]);
  });
  it('links to a password page on the same site only over https', () => {
    expect(changePasswordUrl('github.com/login?x=1')).toBe('https://github.com/.well-known/change-password');
    expect([changePasswordUrl('http://a.test'), changePasswordUrl('javascript:alert(1)'), changePasswordUrl('')]).toEqual([null, null, null]);
  });
});
