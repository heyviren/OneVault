export function cardBrand(number: string): string {
  const n = number.replace(/\D/g, '');
  if (/^4/.test(n)) return 'Visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(n)) return 'Mastercard';
  if (/^3[47]/.test(n)) return 'American Express';
  if (/^(60|65|81|82|508)/.test(n)) return /^(6011|65|64[4-9])/.test(n) ? 'Discover / RuPay' : 'RuPay';
  if (/^35/.test(n)) return 'JCB';
  if (/^3(0[0-5]|[689])/.test(n)) return 'Diners Club';
  return '';
}

/** Luhn checksum: catches most typing mistakes. */
export function isValidCardNumber(number: string): boolean {
  const n = number.replace(/[\s-]/g, '');
  if (!/^\d{12,19}$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < n.length; i++) {
    let d = Number(n[n.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** End of the MM/YY (or MM/YYYY) expiry month as a timestamp, or null if it can't be read. */
export function cardExpiryTime(expiry: string): number | null {
  const m = /^\s*(\d{1,2})\s*[/-]\s*(\d{2}|\d{4})\s*$/.exec(expiry);
  if (!m) return null;
  const month = Number(m[1]);
  if (month < 1 || month > 12) return null;
  const year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
  return new Date(year, month, 1).getTime() - 1;
}
