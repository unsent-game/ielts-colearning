/* Service worker: versioned shell cache + network-first content (cloud updates).
   Bump CACHE_VERSION whenever the app shell changes; content updates only need
   content/version.json + the changed content JSON on the host. */
const CACHE_VERSION = "shuo-yingyu-v1.2.10";
const SHELL = [
  ".", "index.html", "manifest.json",
  "assets/app.css?v=1.2.10", "assets/logic.js?v=1.2.10", "assets/sync.js?v=1.2.10",
  "assets/config.js?v=1.2.10", "assets/account.js?v=1.2.10", "assets/app.js?v=1.2.10",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
  "content/lessons.json", "content/quiz.json", "content/version.json"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_VERSION).then(cache => cache.addAll(SHELL)));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;

  /* Content + version: network-first so cloud updates land without reinstall. */
  if (url.pathname.includes("/content/")) {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(event.request, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(event.request)) ||
          new Response("{}", { headers: { "Content-Type": "application/json" } }))
    );
    return;
  }
  /* Navigations: network-first, fall back to cached shell offline. */
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("index.html")));
    return;
  }
  /* Shell assets: cache-first. */
  event.respondWith(
    caches.match(event.request).then(hit => hit || fetch(event.request).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then(cache => cache.put(event.request, copy));
      }
      return res;
    }))
  );
});
