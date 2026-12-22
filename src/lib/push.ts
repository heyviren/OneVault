import type { Cloud } from './cloud';
import { isAppleMobile, isInstalled } from './device';

// Notifications for due reminders. They are sent by the server, so they arrive while OneVault is locked or closed.

const flag = (email: string) => `onevault-push:${email}`;

export type PushSupport = 'ok' | 'install' | 'blocked' | 'none';
export function pushSupport(): PushSupport {
  // On iPhone and iPad this only exists in apps added to the Home Screen.
  if (isAppleMobile() && !isInstalled()) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'none';
  return Notification.permission === 'denied' ? 'blocked' : 'ok';
}

export const pushOn = (email: string) => pushSupport() === 'ok' && Notification.permission === 'granted' && localStorage.getItem(flag(email)) === '1';

const device = async (): Promise<ServiceWorkerRegistration> => {
  const ready = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(r, 8000, null))]);
  if (!ready) throw new Error('OneVault is still loading on this device. Reload and try again.');
  return ready;
};

async function subscribe(cloud: Cloud): Promise<void> {
  const key = await cloud.pushKey();
  const registration = await device();
  let sub = await registration.pushManager.getSubscription();
  const used = sub?.options.applicationServerKey;
  const wanted = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  if (sub && used && String(new Uint8Array(used)) !== String(wanted)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  const { endpoint, keys } = sub.toJSON();
  await cloud.addPushDevice({ endpoint: endpoint!, p256dh: keys!.p256dh, auth: keys!.auth });
}

/** Must be called from a tap: browsers only ask for permission then. */
export async function turnOnPush(cloud: Cloud, email: string): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for OneVault in your device settings, then try again.');
  try {
    await subscribe(cloud);
  } catch (err) {
    // Browsers report every subscription problem as one of these, with unhelpful text.
    if (err instanceof DOMException) throw new Error('This browser could not turn on notifications. Check that they are allowed and try again.');
    throw err;
  }
  localStorage.setItem(flag(email), '1');
}

/** Other users of this device keep theirs. */
export async function turnOffPush(cloud: Cloud, email: string): Promise<void> {
  if (localStorage.getItem(flag(email)) !== '1') return;
  localStorage.removeItem(flag(email));
  const sub = await device().then((r) => r.pushManager.getSubscription()).catch(() => null);
  if (!sub) return;
  try {
    await cloud.removePushDevice(sub.endpoint);
  } catch {
    // The server can't be told, so stop them here instead.
    await sub.unsubscribe().catch(() => {});
  }
}

/** Browsers replace subscriptions now and then, so tell the server the current one at each unlock. */
export const refreshPush = (cloud: Cloud, email: string): Promise<void> => (pushOn(email) ? subscribe(cloud).catch(() => {}) : Promise.resolve());
