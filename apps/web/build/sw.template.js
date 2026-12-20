// Precaches the app's own files only. It never caches at run time and never touches other origins.
const PREFIX = 'aakar-shell-';
const CACHE = PREFIX + '__VERSION__';
const PRECACHE = __PRECACHE__;

// `reload` skips the HTTP cache, so a new version can never precache a stale file.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

// A new version waits until the user asks for it, so a session is never reloaded midway.
self.addEventListener('message', (event) => {
  if (event.origin !== self.location.origin) return;
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const key = request.mode === 'navigate' ? './' : request;
  event.respondWith(
    caches
      .open(CACHE)
      .then(async (cache) => (await cache.match(key, { ignoreVary: true })) ?? fetch(request)),
  );
});
