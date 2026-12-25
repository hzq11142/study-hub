const CACHE_NAME = 'study-hub-v1';
const PRECACHE_URLS = [
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './christmas/index.html',
  './chem/index.html',
  './physics/index.html',
  './physics-15d/index.html',
  './xigai/index.html'
];

const ROUTE_DIRS = ['/christmas', '/chem', '/physics', '/physics-15d', '/xigai'];

function normalizeToCacheUrl(requestUrl) {
  const url = new URL(requestUrl);
  const scopePath = new URL(self.registration.scope).pathname.replace(/\/$/, '');
  let rel = url.pathname;
  if (scopePath && rel.startsWith(scopePath)) {
    rel = rel.slice(scopePath.length);
  }
  if (rel === '' || rel === '/') {
    return new URL('./index.html', self.registration.scope).href;
  }
  const cleanNoSlash = rel.replace(/\/$/, '');
  if (ROUTE_DIRS.indexOf(cleanNoSlash) !== -1 && !rel.endsWith('/index.html')) {
    return new URL('.' + cleanNoSlash + '/index.html', self.registration.scope).href;
  }
  if (rel.endsWith('/')) {
    return new URL('.' + rel + 'index.html', self.registration.scope).href;
  }
  return new URL('.' + rel, self.registration.scope).href;
}

async function getCacheStatus() {
  const cache = await caches.open(CACHE_NAME);
  let cached = 0;
  for (const u of PRECACHE_URLS) {
    const abs = new URL(u, self.registration.scope).href;
    const hit = await cache.match(abs, { ignoreSearch: true });
    if (hit) cached += 1;
  }
  return {
    type: 'CACHE_STATUS',
    version: CACHE_NAME,
    cached: cached,
    total: PRECACHE_URLS.length,
    ready: cached === PRECACHE_URLS.length
  };
}

async function ensureAllCached(forceRefresh) {
  const cache = await caches.open(CACHE_NAME);
  let errors = 0;
  for (const u of PRECACHE_URLS) {
    const abs = new URL(u, self.registration.scope).href;
    if (!forceRefresh) {
      const hit = await cache.match(abs, { ignoreSearch: true });
      if (hit) continue;
    }
    try {
      const req = new Request(abs, { cache: forceRefresh ? 'reload' : 'default' });
      const res = await fetch(req);
      if (res && res.ok) {
        await cache.put(abs, res.clone());
      } else {
        errors += 1;
      }
    } catch (err) {
      errors += 1;
    }
  }
  const status = await getCacheStatus();
  status.errors = errors;
  return status;
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(PRECACHE_URLS);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE_NAME; })
            .map(function (k) { return caches.delete(k); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  const data = event.data || {};
  if (data.type === 'GET_STATUS') {
    event.waitUntil(
      getCacheStatus().then(function (status) {
        if (event.source && event.source.postMessage) {
          event.source.postMessage(status);
        }
      })
    );
  } else if (data.type === 'CACHE_ALL') {
    event.waitUntil(
      ensureAllCached(Boolean(data.force)).then(function (status) {
        if (event.source && event.source.postMessage) {
          event.source.postMessage(status);
        }
      })
    );
  } else if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const cacheKey = normalizeToCacheUrl(req.url);
  const isNav = req.mode === 'navigate';

  event.respondWith(
    caches.open(CACHE_NAME).then(async function (cache) {
      const cached = await cache.match(cacheKey, { ignoreSearch: true });
      if (cached) {
        // Silent background update when online
        event.waitUntil(
          fetch(cacheKey).then(function (res) {
            if (res && res.ok) {
              return cache.put(cacheKey, res.clone());
            }
          }).catch(function () {})
        );
        return cached;
      }
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          await cache.put(cacheKey, res.clone());
        }
        return res;
      } catch (err) {
        if (isNav) {
          const fallback = await cache.match(new URL('./index.html', self.registration.scope).href);
          if (fallback) return fallback;
        }
        return new Response('Offline resource unavailable', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })
  );
});
