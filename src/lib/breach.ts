/**
 * How many times a password appears in known breaches (Have I Been Pwned).
 * Only the first 5 characters of its SHA-1 hash are sent; the match is done here.
 */
export async function breachCount(password: string): Promise<number> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const res = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, { headers: { 'Add-Padding': 'true' } });
  if (!res.ok) throw new Error('The breach service is unavailable. Try again later.');
  return countInRange(await res.text(), hash.slice(5));
}

export function countInRange(body: string, suffix: string): number {
  for (const line of body.split('\n')) {
    const [s, n] = line.trim().split(':');
    if (s === suffix) return Number(n) || 0;
  }
  return 0;
}
