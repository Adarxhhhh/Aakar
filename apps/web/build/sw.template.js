// Precaches the app's own files only. It never caches at run time and never touches other origins.
const PREFIX = 'aakar-shell-';
const CACHE = PREFIX + '__VERSION__';
const PRECACHE = __PRECACHE__;
// The meaning judge's model, runtime and vectors: large, rarely changed, and kept apart from the shell.
const MEANING_PREFIX = 'aakar-meaning-';
const MEANING_CACHE = MEANING_PREFIX + '__MEANING_VERSION__';
const MEANING = __MEANING__;

// `reload` skips the HTTP cache, so a new version can never precache a stale file.
self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches
        .open(CACHE)
        .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' })))),
      // The app works without these, by words alone, so the install does not fail if they cannot be had now.
      caches
        .open(MEANING_CACHE)
        .then(async (cache) => {
          for (const url of MEANING) {
            if (!(await cache.match(url))) await cache.add(new Request(url, { cache: 'reload' }));
          }
        })
        .catch(() => {}),
    ]),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) =>
                (k.startsWith(PREFIX) && k !== CACHE) ||
                (k.startsWith(MEANING_PREFIX) && k !== MEANING_CACHE),
            )
            .map((k) => caches.delete(k)),
        ),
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
    caches.open(CACHE).then(async (cache) => {
      const found = await cache.match(key, { ignoreVary: true });
      if (found) return found;
      const meaning = await caches.open(MEANING_CACHE);
      return (await meaning.match(request, { ignoreVary: true })) ?? fetch(request);
    }),
  );
});
