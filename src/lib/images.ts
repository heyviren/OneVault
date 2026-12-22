import type { Cloud, EncryptedImage } from './cloud';
import { fromBase64, randomBytes, toBase64 } from './crypto';
import { downloadBlob } from './download';
import type { ImageRef } from './types';

const MAX_SIDE = 2000;
export const MAX_IMAGES = 20;

/** Shrink a picture and re-encode it as JPEG, which also strips hidden data such as the photo's location. */
export async function compressImage(file: Blob): Promise<{ bytes: Uint8Array<ArrayBuffer>; width: number; height: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('That picture could not be read. Try a JPEG, PNG or WebP file.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('That picture could not be processed.');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

const importKey = (raw: Uint8Array<ArrayBuffer>, use: KeyUsage) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);

/** Each image has its own random key, kept inside the vault, so changing the master password doesn't touch images. */
export async function encryptImage(bytes: Uint8Array<ArrayBuffer>): Promise<{ key: string; image: EncryptedImage }> {
  const raw = randomBytes(32);
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(raw, 'encrypt'), bytes);
  return { key: toBase64(raw), image: { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) } };
}

export async function decryptImage(key: string, image: EncryptedImage): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(image.iv) }, await importKey(fromBase64(key), 'decrypt'), fromBase64(image.data));
}

// Decrypted pictures for the unlocked vault, dropped when it locks.
const shown = new Map<string, string>();

export function forgetImages(): void {
  for (const url of shown.values()) URL.revokeObjectURL(url);
  shown.clear();
}

export async function addImage(cloud: Cloud, file: File): Promise<ImageRef> {
  const { bytes, width, height } = await compressImage(file);
  const { key, image } = await encryptImage(bytes);
  const id = crypto.randomUUID();
  await cloud.putImage(id, image);
  shown.set(id, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
  return { id, key, name: file.name || 'Photo', width, height };
}

const MAX_FILE = 2_800_000;

/** Files are stored like images, but exactly as they are. */
export async function addFile(cloud: Cloud, file: File): Promise<ImageRef> {
  if (file.size > MAX_FILE) throw new Error(`“${file.name}” is too big. Files can be up to 2.8 MB.`);
  const { key, image } = await encryptImage(new Uint8Array(await file.arrayBuffer()));
  const id = crypto.randomUUID();
  await cloud.putImage(id, image);
  return { id, key, name: file.name || 'File', width: 0, height: 0, file: { size: file.size } };
}

/** Always saved, never opened here: a page or drawing inside a file must not run as part of OneVault. */
export async function saveFile(cloud: Cloud, ref: ImageRef): Promise<void> {
  downloadBlob(ref.name, new Blob([await decryptImage(ref.key, await cloud.getImage(ref.id))], { type: 'application/octet-stream' }));
}

export async function imageUrl(cloud: Cloud, ref: ImageRef): Promise<string> {
  const known = shown.get(ref.id);
  if (known) return known;
  const url = URL.createObjectURL(new Blob([await decryptImage(ref.key, await cloud.getImage(ref.id))], { type: 'image/jpeg' }));
  shown.set(ref.id, url);
  return url;
}
