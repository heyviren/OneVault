import { randomBytes, toBase64 } from './crypto';

const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const text = (s: string) => new TextEncoder().encode(s);
const str = (b: Uint8Array | string) => { const v = typeof b === 'string' ? text(b) : b; return join(u32(v.length), v); };

/** A new Ed25519 key in the format OpenSSH uses, made on this device. */
export async function newSshKey(comment: string): Promise<{ publicKey: string; privateKey: string; fingerprint: string }> {
  const name = comment.replace(/[\r\n]+/g, ' ').trim();
  const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const seed = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).slice(-32);
  const blob = join(str('ssh-ed25519'), str(pub));
  const check = randomBytes(4);
  let secret = join(check, check, str('ssh-ed25519'), str(pub), str(join(seed, pub)), str(name));
  for (let i = 1; secret.length % 8; i++) secret = join(secret, new Uint8Array([i]));
  const file = join(text('openssh-key-v1\0'), str('none'), str('none'), str(''), u32(1), str(blob), str(secret));
  return {
    publicKey: `ssh-ed25519 ${toBase64(blob)}${name && ` ${name}`}`,
    privateKey: `-----BEGIN OPENSSH PRIVATE KEY-----\n${toBase64(file).match(/.{1,70}/g)!.join('\n')}\n-----END OPENSSH PRIVATE KEY-----\n`,
    fingerprint: `SHA256:${toBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', blob))).replace(/=+$/, '')}`,
  };
}
