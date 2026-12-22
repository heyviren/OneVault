// Keeps the app itself available offline. Vault data never passes through here: it lives on another
// origin (Supabase), and the encrypted offline copy is handled by the app.
const CACHE = 'onevault-app-v1';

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
  event.waitUntil(self.clients.claim());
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
  } else if (/^\/assets\/|\.(png|svg|webmanifest)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then((hit) => hit ?? fetch(request)));
  }
});
