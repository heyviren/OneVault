/** Round initial for a user, in a colour that stays the same for that email. */
export function Avatar({ email }: { email: string }) {
  let hash = 0;
  for (const ch of email) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return <span className={`user-avatar user-avatar--${hash % 6}`} aria-hidden="true">{(email[0] ?? '?').toUpperCase()}</span>;
}
