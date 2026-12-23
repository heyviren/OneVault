// Keeps the app itself available offline. Vault data never passes through here: it lives on another
// origin (Supabase), and the encrypted offline copy is handled by the app.
const CACHE = 'onevault-app-v3';

const assetsIn = (html) => [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1]);

/** Store the page together with the files it needs, and drop files from older builds. */
async function savePage(response) {
  const cache = await caches.open(CACHE);
  const wanted = new Set(assetsIn(await response.clone().text()));
  await Promise.all([...wanted].map(async (path) => (await cache.match(path)) ?? cache.add(path)));
  await cache.put('/', response);
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (pathname.startsWith('/assets/') && !wanted.has(pathname)) await cache.delete(req);
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(fetch('/', { cache: 'no-cache' }).then((r) => (r.ok ? savePage(r) : undefined)));
});

self.addEventListener('activate', (event) => {
  const old = caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))));
  event.waitUntil(Promise.all([old, self.clients.claim()]));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(
        (response) => {
          if (response.ok) event.waitUntil(savePage(response.clone()).catch(() => {}));
          return response;
        },
        async () => (await caches.match('/')) ?? Response.error(),
      ),
    );
  } else if (/^\/assets\/|^\/theme\.js$|\.(png|svg|webmanifest)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)));
  }
});

// Reminders. The server encrypts them for this device, and iOS requires every push to show something.
self.addEventListener('push', (event) => {
  let reminder = {};
  try {
    reminder = event.data.json();
  } catch {
    // Shown without details.
  }
  const due = new Date(reminder.due_at);
  const text = Number.isNaN(due.getTime()) ? 'Open OneVault to see it.' : `Due ${due.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;
  event.waitUntil(self.registration.showNotification(reminder.title || 'OneVault reminder', { body: text, tag: reminder.id, icon: '/icon-192.png' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((open) => {
      const [app] = open;
      if (!app) return self.clients.openWindow('/#calendar');
      app.postMessage('open-calendar');
      return app.focus();
    }),
  );
});
