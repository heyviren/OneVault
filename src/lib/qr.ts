import qrcode from 'qrcode-generator';

qrcode.stringToBytes = (s) => [...new TextEncoder().encode(s)];

/** An SVG path of the dark squares, on a grid of `size` units with the quiet border included. */
export function qrPath(text: string): { size: number; path: string } {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { size: n + 8, path };
}

/** Find a QR code in a photo or screenshot. Read on this device only. Null when there is none. */
export async function readQr(file: Blob): Promise<string | null> {
  const [{ default: jsQR }, bitmap] = await Promise.all([import('jsqr'), createImageBitmap(file)]);
  try {
    // Large photos are often easier to read when smaller; screenshots are best at full size.
    for (const max of [1600, 800, 400]) {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const found = jsQR(image.data, image.width, image.height)?.data;
      if (found) return found;
    }
    return null;
  } finally {
    bitmap.close();
  }
}

/** The site and account named in an otpauth:// link. */
export function otpauthLabel(uri: string): { issuer: string; account: string } {
  const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
  const [, label = '', query = ''] = /^otpauth:\/\/totp\/([^?]*)\??(.*)$/i.exec(uri.trim()) ?? [];
  const text = decode(label);
  const colon = text.indexOf(':');
  return {
    issuer: new URLSearchParams(query).get('issuer') || (colon > 0 ? text.slice(0, colon).trim() : ''),
    account: text.slice(colon + 1).trim(),
  };
}
