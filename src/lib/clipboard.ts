let clearTimer: number | undefined;

/** Copy text, then wipe the clipboard after `clearAfterSeconds` if it still holds our value. */
export async function copySecret(text: string, clearAfterSeconds: number): Promise<void> {
  await navigator.clipboard.writeText(text);
  window.clearTimeout(clearTimer);
  if (clearAfterSeconds > 0) {
    clearTimer = window.setTimeout(async () => {
      try {
        if ((await navigator.clipboard.readText()) === text) await navigator.clipboard.writeText('');
      } catch {
        // Reading the clipboard may be denied; clear unconditionally instead.
        await navigator.clipboard.writeText('').catch(() => {});
      }
    }, clearAfterSeconds * 1000);
  }
}
