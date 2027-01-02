/* Service worker: versioned shell cache + network-first content (cloud updates).
   Bump CACHE_VERSION whenever the app shell changes; content updates only need
   content/version.json + the changed content JSON on the host. */
const CACHE_VERSION = "shuo-yingyu-v1.3.555";
const CACHE_PREFIX = "shuo-yingyu-";
const CORE = [
  ".", "index.html", "manifest.json", "privacy.html", "terms.html",
  "assets/app.css?v=1.3.555", "assets/logic.js?v=1.3.555", "assets/sync.js?v=1.3.555",
  "assets/config.js?v=1.3.555", "assets/account.js?v=1.3.555", "assets/app.js?v=1.3.555",
  "content/lessons.json", "content/quiz.json", "content/version.json"
];
/* Icons are nice-to-have offline; one missing icon must not kill the whole
   install (cache.addAll is atomic), so they are cached best-effort. */
const ICONS = [
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png"
];
/* Slow-network guard: network-first must not hang the boot screen forever
   when a cached copy exists (flaky signal on the phone). */
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_VERSION).then(async cache => {
    /* cache:"reload" bypasses the HTTP cache: the host sends
       max-age=600, so a plain addAll could precache the STALE
       index.html (pointing at old ?v= assets) into the new cache --
       new version number, old shell. */
    await cache.addAll(CORE.map(u => new Request(u, { cache: "reload" })));
    await Promise.all(ICONS.map(icon =>
      cache.add(new Request(icon, { cache: "reload" })).catch(() => {})));
    /* Take over immediately: shells <=1.3.312 have a broken update
       check (banner never appears), so waiting for a SKIP_WAITING
       message would strand them on old code forever. Activating
       fires controllerchange, and the old shell reloads itself
       onto the new precache. Progress lives in localStorage. */
    await self.skipWaiting();
  }));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      /* Cache Storage is per-origin: only ever delete our own caches,
         never another app's on the same github.io origin. */
      .then(keys => Promise.all(keys
        .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION)
        .map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

/* Network-first with a cached fallback that also covers HTTP errors and
   slow networks, not just outright network failure: a transient 5xx from
   the host used to kill the boot ("课本没打开") even though the lessons
   were already cached on the phone. */
/* A cache lookup can itself reject (corrupt/quota-denied Cache Storage);
   that must read as "nothing cached", never kill a network response that
   already arrived or is still on its way. */
async function safeFallback(fallback) {
  try { return await fallback(); } catch (e) { return undefined; }
}
async function networkFirst(request, fallback, cacheKey, makeError) {
  /* no-cache: revalidate instead of trusting the host's max-age=600
     HTTP cache, which served the previous index.html (old ?v= shell)
     for minutes after each deploy. Older browsers throw synchronously
     when copying a navigate-mode request with a non-empty init
     ("Cannot construct a Request with a Request whose mode is
     'navigate'..."); that throw used to escape before the try below
     and reject respondWith, so the navigation landed on the browser
     error page instead of the cached shell. Fall back to a plain
     fetch of the original request there. */
  let networkPromise;
  try {
    networkPromise = fetch(request, { cache: "no-cache" });
  } catch (e) {
    networkPromise = fetch(request);
  }
  const network = networkPromise.then(res => {
    if (res.ok && cacheKey) {
      const copy = res.clone();
      caches.open(CACHE_VERSION)
        .then(cache => cache.put(cacheKey, copy))
        .catch(() => { /* quota etc.: serving the response matters more */ });
    }
    return res;
  });
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("network timeout")), NETWORK_TIMEOUT_MS);
    if (timer && timer.unref) timer.unref();
  });
  try {
    const res = await Promise.race([network, timeout]);
    if (res.ok) return res;
    return (await safeFallback(fallback)) || res;
  } catch (e) {
    const cached = await safeFallback(fallback);
    if (cached) {
      network.catch(() => {}); /* may still refresh the cache in background */
      return cached;
    }
    /* Nothing cached: a slow network is still better than an error. */
    try {
      return await network;
    } catch (e2) {
      if (makeError) return makeError();
      throw e2;
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  /* Content + version: network-first so cloud updates land without reinstall.
     Cache key drops the query string so a cache-busting fetch still refreshes
     the entry the app later reads offline. */
  if (url.pathname.includes("/content/")) {
    const key = url.origin + url.pathname;
    event.respondWith(networkFirst(event.request,
      () => caches.match(key), key,
      /* No cache and no network: a real error status so the app shows its
         retry card instead of booting on empty "{}" content and crashing. */
      () => new Response("{}", { status: 503,
        headers: { "Content-Type": "application/json" } })));
    return;
  }
  /* Navigations: network-first, fall back to the cached page offline /
     on 5xx. The privacy/terms pages are real documents (the public
     privacy URL), not app routes: falling back to the shell for them
     showed the study home page where the policy should be. Only app
     navigations fall back to index.html. */
  if (event.request.mode === "navigate") {
    const page = url.pathname.split("/").pop();
    const fallbackPage = page === "privacy.html" || page === "terms.html"
      ? page : "index.html";
    event.respondWith(networkFirst(event.request,
      () => caches.match(fallbackPage), null, null));
    return;
  }
  /* Unversioned shell files (manifest, icons): network-first so a
     changed file is not pinned by cache-first forever. Like the
     content branch, the cache key drops the query string and the
     fallback ignores it: a manifest/icon request carrying a stray
     query (cache-bust, shared link) used to miss the precached copy
     exactly and fail offline / on a host error even though the file
     was already on the phone. */
  if (!url.searchParams.has("v")) {
    const key = url.origin + url.pathname;
    event.respondWith(networkFirst(event.request,
      () => caches.match(event.request, { ignoreSearch: true }), key, null));
    return;
  }
  /* Versioned shell assets (?v=x.y.z): immutable per version,
     cache-first is safe because a fresh index references new URLs.
     But navigation is network-first, so a phone can hold the NEW
     index and then lose the network before its ?v=new assets load:
     the exact match misses and a bare fetch rejection left the app
     on the launch screen even though the previous version of the
     same file was cached. Fall back to any cached copy of the same
     pathname (the old shell still boots and updates next time
     online); with nothing cached the error still surfaces. */
  event.respondWith((async () => {
    const hit = await safeFallback(() => caches.match(event.request));
    if (hit) return hit;
    const stale = () => safeFallback(() =>
      caches.match(event.request, { ignoreSearch: true }));
    /* A hung (not failed) network used to strand this branch forever:
       the stale fallback only ran on rejection, so a phone that got
       the new index and then hit a stalled connection sat on the
       launch screen even though the previous shell was cached. Race
       the fetch against the same timeout as networkFirst; the fetch
       keeps running in the background and caches the new asset for
       the next load. With nothing stale cached, a slow network is
       still awaited in full (first load has no other copy). */
    let networkPromise;
    try {
      networkPromise = fetch(event.request);
    } catch (e) {
      networkPromise = Promise.reject(e);
    }
    const network = networkPromise.then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_VERSION)
          .then(cache => cache.put(event.request, copy))
          .catch(() => {});
      }
      return res;
    });
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("network timeout")),
        NETWORK_TIMEOUT_MS);
      if (timer && timer.unref) timer.unref();
    });
    let res;
    try {
      res = await Promise.race([network, timeout]);
    } catch (e) {
      const cached = await stale();
      if (cached) {
        network.catch(() => {}); /* may still refresh the cache */
        return cached;
      }
      res = await network; /* nothing cached: surface the real result */
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.ok) return res;
    return (await stale()) || res;
  })());
});
