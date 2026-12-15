// Offline support for the Tonus web app.
// The page itself is fetched fresh when online (so plan edits show up right away)
// and served from cache when offline. Fonts and icons are served from cache.
const CACHE = "tuner-v1";
const ASSETS = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "fonts/EBGaramond.ttf",
  "fonts/EBGaramond-Italic.ttf",
  "fonts/CinzelDecorative-Regular.ttf",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req.url, { cache: "no-cache" })   // skip the browser's 10-minute page cache: always the newest version when online
        .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put("index.html", copy)); return res; })
        .catch(() => caches.match("index.html"))
    );
    return;
  }
  // everything else from the cache; the instrument recordings are cached the first time they're used
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok && req.url.includes("/samples/")) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
