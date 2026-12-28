// The shell installs up front. Map art is saved the first time a map is played,
 // so the first match never waits for places the player has not visited.
-const cache = 'cow-web-0120-1';
+const cache = 'cow-web-0120-2';
 const assets = [
  '/',
  '/style.css',
  '/chat.css',
  '/armory.css',
  '/rankings.css',
  '/app.js',
  '/offline.js',
  '/radio-capture.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/Barlow.woff2',
  '/foley.mp3',
  '/strides.mp3',
  '/crosswind.mp3',
  '/tide.mp3',
  '/reports.mp3',
  '/front.webp',
  '/field.webp',
];
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(cache)
      .then((c) => c.addAll(assets.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('cow-web-') && k !== cache).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  ),
);
const art = /^\\/[a-z0-9_-]+\\.(webp|glb|bin)$/;
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (!assets.includes(u.pathname) && !art.test(u.pathname)) return;
  e.respondWith(
    (async () => {
      if (u.pathname === '/' || u.pathname.endsWith('.js') || u.pathname.endsWith('.css')) {
        try {
          const response = await fetch(e.request);
          if (response.ok) return response;
        } catch {}
      }
      const store = await caches.open(cache);
      const saved = await store.match(u.pathname);
      if (saved) return saved;
      const response = await fetch(e.request);
      if (response.ok && art.test(u.pathname)) e.waitUntil(store.put(u.pathname, response.clone()));
      return response;
    })(),
  );
});
