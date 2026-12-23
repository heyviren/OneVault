/** Kept on this device only, because it also colours the sign-in screen. public/theme.js does the switching. */
export const THEMES = {
  auto: { label: 'Automatic', about: 'Changes with this device. If your phone turns dark in the evening, OneVault does too.' },
  light: { label: 'Light', about: 'Always light on this device.' },
  dark: { label: 'Dark', about: 'Always dark on this device.' },
  night: { label: 'Night', about: 'Dark from 7 pm to 7 am, light during the day.' },
} as const;
export type Theme = keyof typeof THEMES;

const KEY = 'onevault-theme';

export function savedTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved && Object.hasOwn(THEMES, saved) ? (saved as Theme) : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Storage is blocked, so it stays automatic.
  }
  window.dispatchEvent(new Event(KEY));
}
