export type FillResult = 'filled' | 'no-fields' | 'moved';

/**
 * Runs inside the page, so it must not use anything from outside its own body.
 * It checks the address again first, in case the tab moved on since the popup looked.
 */
export function fillPage(origin: string, username: string, password: string, code: string): FillResult {
  if (location.origin !== origin) return 'moved';

  const usable = (el: HTMLInputElement) => !el.disabled && !el.readOnly && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const inputs = [...document.querySelectorAll('input')].filter(usable);
  const set = (el: HTMLInputElement, value: string) => {
    el.focus();
    // Go through the native setter so React and similar frameworks notice the change.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const hint = (el: HTMLInputElement) => `${el.autocomplete} ${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`;

  if (code) {
    const field = inputs.find((el) => el.autocomplete === 'one-time-code') ?? inputs.find((el) => /otp|2fa|totp|one.?time|verification|auth.?code/i.test(hint(el)));
    if (!field) return 'no-fields';
    set(field, code);
    return 'filled';
  }

  // Never put a saved password in a "choose a new password" box.
  const passwordField = inputs.find((el) => el.type === 'password' && el.autocomplete !== 'new-password');
  const textual = (el: HTMLInputElement) => ['text', 'email', 'tel'].includes(el.type) && el.autocomplete !== 'one-time-code';
  let userField: HTMLInputElement | undefined;
  if (passwordField) {
    const before = inputs.slice(0, inputs.indexOf(passwordField)).filter((el) => textual(el) && el.form === passwordField.form);
    userField = before.find((el) => /username|email/.test(el.autocomplete)) ?? before.at(-1);
  } else {
    // Many sites ask for the username on a page of its own.
    userField = inputs.find((el) => textual(el) && /user|e-?mail|login|identifier/i.test(hint(el)));
  }
  if (!passwordField && !userField) return 'no-fields';
  if (userField && username) set(userField, username);
  if (passwordField) set(passwordField, password);
  return 'filled';
}
