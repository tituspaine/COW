// A new cache installs atomically before the previous shell is discarded.
const cache = 'cow-web-070-1';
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
  ...[
    'front',
    'rooms',
    'facades',
    'field',
    'metal_trash_can',
    'trashbag',
    'concrete_road_barrier_02',
    'cobblestone_pavement',
    'concrete_debris',
    'quay',
    'interior',
    'market',
    'fittings',
    'alpine-sky',
    'harbor-sky',
    'crossing-sky',
    'asphalt_02',
    'concrete_wall_007',
    'concrete_slab_wall_02',
    'painted_metal_shutter',
    'plywood',
    'rusty_painted_metal',
    'snow_02',
    'snow_04',
  ].map((n) => '/' + n + '.webp'),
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
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !assets.includes(u.pathname)) return;
  e.respondWith(
    (async () => {
      if (u.pathname === '/' || u.pathname.endsWith('.js') || u.pathname.endsWith('.css')) {
        try {
          const response = await fetch(e.request);
          if (response.ok) return response;
        } catch {}
      }
      const saved = await caches.open(cache);
      return (await saved.match(u.pathname)) || fetch(e.request);
    })(),
  );
});
