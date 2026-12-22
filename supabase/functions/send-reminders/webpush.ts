// Web Push: message encryption (RFC 8291, aes128gcm) and sender identification (VAPID, RFC 8292).

export interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface SenderKeys {
  publicKey: string; // base64url, uncompressed point
  privateKey: JsonWebKey;
}

type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder();
const text = (s: string) => enc.encode(s) as Bytes;

export const toB64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const fromB64u = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** `fixed` is only for checking against the example in the standard. */
export async function encryptFor(device: Pick<Device, 'p256dh' | 'auth'>, message: string, fixed?: { salt: Bytes; keys: CryptoKeyPair }): Promise<Bytes> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const theirs = fromB64u(device.p256dh);
  const auth = fromB64u(device.auth);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey(curve, true, ['deriveBits'])) as CryptoKeyPair);
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs, curve, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, keys.privateKey, 256));

  const secret = await hkdf(auth, shared, join(text('WebPush: info\0'), theirs, ours), 32);
  const cek = await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(text(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, sealed);
}

export async function newSenderKeys(): Promise<SenderKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair;
  return {
    publicKey: toB64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
  };
}

export async function identify(endpoint: string, keys: SenderKeys, contact: string, now = Date.now()): Promise<string> {
  const part = (o: object) => toB64u(text(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(unsigned)));
  return `vapid t=${unsigned}.${toB64u(signature)}, k=${keys.publicKey}`;
}

/** 'gone' means the device turned notifications off; 'failed' is worth another try. */
export async function sendPush(device: Device, message: string, keys: SenderKeys, contact: string): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const res = await fetch(device.endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: {
        authorization: await identify(device.endpoint, keys, contact),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: '86400',
        urgency: 'high',
      },
      body: await encryptFor(device, message),
    });
    await res.body?.cancel();
    return res.ok ? 'sent' : res.status === 404 || res.status === 410 ? 'gone' : 'failed';
  } catch {
    return 'failed';
  }
}
