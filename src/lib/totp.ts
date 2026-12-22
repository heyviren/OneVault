// Time-based one-time passwords (RFC 6238), computed locally with Web Crypto.

export interface TotpConfig {
  secret: Uint8Array<ArrayBuffer>;
  algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512';
  digits: number;
  period: number;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function decodeBase32(text: string): Uint8Array<ArrayBuffer> | null {
  const clean = text.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase();
  if (!clean) return null;
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) return null;
    value = ((value << 5) | i) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >> bits) & 0xff);
    }
  }
  return out.length ? new Uint8Array(out) : null;
}

/** Accepts a bare Base32 secret or an otpauth://totp/ URI. Returns null if it is not usable. */
export function parseTotp(input: string): TotpConfig | null {
  const text = input.trim();
  if (!/^otpauth:/i.test(text)) {
    const secret = decodeBase32(text);
    return secret && { secret, algorithm: 'SHA-1', digits: 6, period: 30 };
  }
  if (!/^otpauth:\/\/totp\//i.test(text)) return null;
  const query = new URLSearchParams(text.split('?')[1] ?? '');
  const secret = decodeBase32(query.get('secret') ?? '');
  const digits = Number(query.get('digits') ?? 6);
  const period = Number(query.get('period') ?? 30);
  const algorithm = ({ SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' } as const)[
    (query.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '') as 'SHA1'
  ];
  if (!secret || !algorithm || !(digits >= 6 && digits <= 8) || !Number.isInteger(digits) || !Number.isInteger(period) || period < 1) return null;
  return { secret, algorithm, digits, period };
}

export async function totpCode(config: TotpConfig, now = Date.now()): Promise<string> {
  const counter = Math.floor(now / 1000 / config.period);
  const msg = new DataView(new ArrayBuffer(8));
  msg.setUint32(0, Math.floor(counter / 0x1_0000_0000));
  msg.setUint32(4, counter % 0x1_0000_0000);
  const key = await crypto.subtle.importKey('raw', config.secret, { name: 'HMAC', hash: config.algorithm }, false, ['sign']);
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, msg.buffer));
  const offset = mac.getUint8(mac.byteLength - 1) & 0xf;
  const code = (mac.getUint32(offset) & 0x7fffffff) % 10 ** config.digits;
  return String(code).padStart(config.digits, '0');
}
