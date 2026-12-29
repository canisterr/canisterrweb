// Bump this whenever the caching strategy below changes so old cache
// contents don't linger across deploys.
const CACHE_VERSION = "v2";
const STATIC_CACHE = `canisterr-static-${CACHE_VERSION}`;
const IMAGE_CACHE = `canisterr-images-${CACHE_VERSION}`;
const API_CACHE = `canisterr-api-${CACHE_VERSION}`;
const CURRENT_CACHES = new Set([STATIC_CACHE, IMAGE_CACHE, API_CACHE]);
const OFFLINE_URL = "/offline";
const MAX_IMAGE_ENTRIES = 250;
const MAX_API_ENTRIES = 200;

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;

  const overflow = keys.length - maxEntries;
  for (let i = 0; i < overflow; i += 1) {
    await cache.delete(keys[i]);
  }
}

function isNextStaticAsset(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
}

function isOptimizedImage(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/_next/image");
}

function isTmdbApiProxy(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/api/tmdb/");
}

function isFreshPublicResponse(response) {
  const control = response.headers.get("cache-control") || "";
  if (/\b(?:private|no-store)\b/i.test(control)) return false;
  const maxAge = control.match(/(?:^|,)\s*max-age=(\d+)/i);
  const created = Date.parse(response.headers.get("date") || "");
  const age = Math.max(Number(response.headers.get("age") || 0), (Date.now() - created) / 1000);
  return Boolean(maxAge && Number.isFinite(age) && age >= 0 && age < Number(maxAge[1]));
}

function canStorePublicResponse(response) {
  return response.ok && !/\b(?:private|no-store)\b/i.test(response.headers.get("cache-control") || "");
}

// Immutable, content-hashed build assets: safe to serve from cache forever
// once fetched, since a changed file always gets a new URL.
async function handleStaticAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

// Transformed images rarely change for a given URL: cache-first keeps
// re-opens instant, with a background refresh so a bad cached response
// doesn't stick around forever.
async function handleImage(request) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request);
  if (cached && isFreshPublicResponse(cached)) return cached;

  const networkFetch = fetch(request)
    .then(async (response) => {
      if (canStorePublicResponse(response)) {
        await cache.put(request, response.clone());
        trimCache(IMAGE_CACHE, MAX_IMAGE_ENTRIES);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    networkFetch.catch(() => {});
    return cached;
  }

  const fresh = await networkFetch;
  return fresh || Response.error();
}

// TMDB JSON responses: stale-while-revalidate so search/movie data renders
// instantly from whatever was last seen, then refreshes in the background.
async function handleApiRequest(request) {
  const cache = await caches.open(API_CACHE);
  const cached = await cache.match(request);
  if (cached && isFreshPublicResponse(cached)) return cached;

  const networkFetch = fetch(request)
    .then(async (response) => {
      if (canStorePublicResponse(response)) {
        await cache.put(request, response.clone());
        trimCache(API_CACHE, MAX_API_ENTRIES);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    networkFetch.catch(() => {});
    return cached;
  }

  const fresh = await networkFetch;
  return fresh || Response.error();
}

// App navigations: always prefer the network (client components need fresh
// auth/data anyway), only falling back to the offline shell when the
// network is unreachable. Deliberately not cached, since cached HTML would
// reference JS chunk hashes from a prior deploy that may no longer exist.
async function handleNavigation(request) {
  try {
    return await fetch(request);
  } catch {
    const cache = await caches.open(STATIC_CACHE);
    const offline = await cache.match(OFFLINE_URL);
    return offline || Response.error();
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(STATIC_CACHE);
        await cache.add(OFFLINE_URL);
      } catch (error) {
        console.warn("Offline shell precache failed:", error);
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const existingCaches = await caches.keys();
      await Promise.all(
        existingCaches
          .filter((name) => name.startsWith("canisterr-") && !CURRENT_CACHES.has(name))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (isNextStaticAsset(url)) {
    event.respondWith(handleStaticAsset(request));
    return;
  }

  if (isOptimizedImage(url)) {
    event.respondWith(handleImage(request));
    return;
  }

  if (isTmdbApiProxy(url)) {
    event.respondWith(handleApiRequest(request));
    return;
  }

  // Everything else (analytics, auth, other API routes) is left
  // untouched so the browser handles it normally.
});

// Web Push payloads are rendered directly by the service worker.
self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { payload = { body: event.data?.text() || "" }; }
  const url = payload.data?.url || "/notifications";
  event.waitUntil(self.registration.showNotification(payload.title || "Canisterr", {
    body: payload.body || "You have a new notification.",
    icon: payload.icon || "/logo.png",
    badge: payload.badge || "/logo.png",
    tag: payload.tag || "canisterr",
    data: { url },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const url = event.notification?.data?.url || "/notifications";
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of allClients) {
        if ("focus" in client && client.url.includes(url)) {
          await client.focus();
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(url);
      }
    })()
  );
});
