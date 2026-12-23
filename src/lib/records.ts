import type { RecordEntry } from './types';

export interface RecordField {
  key: string;
  label: string;
  kind?: 'secret' | 'date' | 'long' | 'secret-long' | 'url' | 'choice';
  options?: string[];
  placeholder?: string;
  /** This date is when the item runs out, so the security check can warn about it. */
  expires?: boolean;
}

/** Kinds of item that are only a list of fields. A new kind needs nothing more than an entry here. */
export const RECORD_KINDS: Record<string, { label: string; example: string; subtitle: string; fields: RecordField[] }> = {
  person: { label: 'Person', example: 'Priya Sharma', subtitle: 'company', fields: [
    { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'birthday', label: 'Birthday', kind: 'date' },
    { key: 'every', label: 'Keep in touch', kind: 'choice', options: ['Never', 'Every week', 'Every 2 weeks', 'Every month', 'Every 3 months', 'Every 6 months', 'Every year'] },
    { key: 'company', label: 'Company' }, { key: 'role', label: 'Job' }, { key: 'met', label: 'How you met' }, { key: 'address', label: 'Address' }, { key: 'website', label: 'Website', kind: 'url' }] },
  expense: { label: 'Expense', example: 'Groceries', subtitle: 'day', fields: [
    { key: 'amount', label: 'Amount' }, { key: 'currency', label: 'Currency' }, { key: 'day', label: 'Date', kind: 'date' }, { key: 'category', label: 'Category' }, { key: 'account', label: 'Paid with' }] },
  wifi: { label: 'Wi-Fi', example: 'Home Wi-Fi', subtitle: 'network', fields: [
    { key: 'network', label: 'Network name' }, { key: 'password', label: 'Password', kind: 'secret' },
    { key: 'security', label: 'Security', kind: 'choice', options: ['WPA / WPA2 / WPA3', 'WEP', 'None'] }, { key: 'hidden', label: 'Hidden network', kind: 'choice', options: ['No', 'Yes'] },
    { key: 'router', label: 'Router page', kind: 'url' }, { key: 'routerPassword', label: 'Router password', kind: 'secret' }] },
  software: { label: 'Software licence', example: 'Photo editor', subtitle: 'product', fields: [
    { key: 'product', label: 'Product' }, { key: 'version', label: 'Version' }, { key: 'licenseKey', label: 'Licence key', kind: 'secret-long' }, { key: 'licensedTo', label: 'Licensed to' },
    { key: 'email', label: 'Registered email' }, { key: 'website', label: 'Download page', kind: 'url' }, { key: 'bought', label: 'Bought on', kind: 'date' }, { key: 'expires', label: 'Expires', kind: 'date', expires: true }] },
  subscription: { label: 'Subscription', example: 'Music streaming', subtitle: 'price', fields: [
    { key: 'service', label: 'Service' }, { key: 'plan', label: 'Plan' }, { key: 'price', label: 'Price', placeholder: '₹199 a month' }, { key: 'cycle', label: 'Repeats', kind: 'choice', options: ['Does not repeat', 'Every week', 'Every month', 'Every 3 months', 'Every 6 months', 'Every year'] }, { key: 'account', label: 'Account' },
    { key: 'website', label: 'Manage or cancel at', kind: 'url' }, { key: 'renews', label: 'Renews', kind: 'date', expires: true }] },
  membership: { label: 'Membership', example: 'Gym', subtitle: 'organisation', fields: [
    { key: 'organisation', label: 'Organisation' }, { key: 'member', label: 'Member name' }, { key: 'number', label: 'Member number' }, { key: 'level', label: 'Level' },
    { key: 'phone', label: 'Phone' }, { key: 'website', label: 'Website', kind: 'url' }, { key: 'expires', label: 'Expires', kind: 'date', expires: true }] },
  insurance: { label: 'Insurance', example: 'Health insurance', subtitle: 'company', fields: [
    { key: 'company', label: 'Company' }, { key: 'policy', label: 'Policy number', kind: 'secret' }, { key: 'holder', label: 'Policy holder' }, { key: 'covers', label: 'Covers' },
    { key: 'phone', label: 'Claims phone' }, { key: 'website', label: 'Website', kind: 'url' }, { key: 'expires', label: 'Expires', kind: 'date', expires: true }] },
  vehicle: { label: 'Vehicle', example: 'My car', subtitle: 'registration', fields: [
    { key: 'model', label: 'Make and model' }, { key: 'registration', label: 'Registration number' }, { key: 'vin', label: 'Chassis number (VIN)', kind: 'secret' }, { key: 'engine', label: 'Engine number', kind: 'secret' },
    { key: 'serviceDue', label: 'Next service', kind: 'date' }, { key: 'expires', label: 'Registration or test expires', kind: 'date', expires: true }] },
  medical: { label: 'Medical record', example: 'My medical details', subtitle: 'person', fields: [
    { key: 'person', label: 'Person' }, { key: 'blood', label: 'Blood group' }, { key: 'allergies', label: 'Allergies', kind: 'long' }, { key: 'medicines', label: 'Medicines', kind: 'long' },
    { key: 'conditions', label: 'Conditions', kind: 'long' }, { key: 'doctor', label: 'Doctor' }, { key: 'phone', label: 'Doctor phone' }] },
  crypto: { label: 'Crypto wallet', example: 'Hardware wallet', subtitle: 'wallet', fields: [
    { key: 'wallet', label: 'Wallet' }, { key: 'address', label: 'Address' }, { key: 'phrase', label: 'Recovery phrase', kind: 'secret-long' }, { key: 'pin', label: 'PIN', kind: 'secret' }] },
  server: { label: 'Server or database', example: 'Web server', subtitle: 'host', fields: [
    { key: 'host', label: 'Address' }, { key: 'port', label: 'Port' }, { key: 'database', label: 'Database' }, { key: 'username', label: 'Username' }, { key: 'password', label: 'Password', kind: 'secret' }] },
  api: { label: 'API key', example: 'Payment API', subtitle: 'service', fields: [
    { key: 'service', label: 'Service' }, { key: 'keyId', label: 'Key ID' }, { key: 'secret', label: 'Key', kind: 'secret-long' }, { key: 'website', label: 'Website', kind: 'url' }, { key: 'expires', label: 'Expires', kind: 'date', expires: true }] },
  ssh: { label: 'SSH key', example: 'Laptop key', subtitle: 'fingerprint', fields: [
    { key: 'publicKey', label: 'Public key', kind: 'long' }, { key: 'privateKey', label: 'Private key', kind: 'secret-long' }, { key: 'fingerprint', label: 'Fingerprint' }, { key: 'passphrase', label: 'Passphrase', kind: 'secret' }, { key: 'usedFor', label: 'Used for' }] },
};

/** A kind added by a newer version of the app still shows its fields here. */
export const recordKind = (e: RecordEntry) =>
  RECORD_KINDS[e.kind] ?? { label: 'Item', example: '', subtitle: '', fields: Object.keys(e.fields).map((key): RecordField => ({ key, label: key, kind: 'secret-long' })) };
/** A subscription that repeats moves to its next renewal date by itself. */
export const renewsItself = (e: RecordEntry) => e.kind === 'subscription' && !!e.fields.cycle && e.fields.cycle !== 'Does not repeat' && !!e.fields.renews;
export const isSecret = (f: RecordField) => f.kind === 'secret' || f.kind === 'secret-long';

const escape = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');

/** The text phones understand in a Wi-Fi QR code. */
export function wifiCode(f: Record<string, string>): string {
  const type = f.security === 'None' || !f.password ? 'nopass' : f.security === 'WEP' ? 'WEP' : 'WPA';
  return `WIFI:T:${type};S:${escape(f.network)};${type === 'nopass' ? '' : `P:${escape(f.password)};`}${f.hidden === 'Yes' ? 'H:true;' : ''};`;
}

export function parseWifiCode(text: string): Record<string, string> | null {
  if (!/^WIFI:/i.test(text)) return null;
  const parts: Record<string, string> = {};
  for (const m of text.slice(5).matchAll(/([A-Z]+):((?:\\.|[^\\;])*);/gi)) parts[m[1].toUpperCase()] = m[2].replace(/\\(.)/g, '$1');
  if (!parts.S) return null;
  const type = (parts.T ?? 'nopass').toUpperCase();
  return { network: parts.S, password: parts.P ?? '', security: type === 'WEP' ? 'WEP' : type === 'NOPASS' ? 'None' : 'WPA / WPA2 / WPA3', hidden: /^true$/i.test(parts.H ?? '') ? 'Yes' : 'No' };
}
