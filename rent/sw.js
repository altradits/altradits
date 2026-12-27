// Altradits Rent service worker: caches the app shell for fast startup and
// offline statement viewing. API calls always hit the network so payments,
// receipts and statements are never served stale.
const CACHE = "rent-v1";
const SHELL = [
  "/rent/",
  "/rent/index.html",
  "/rent/style.css",
  "/rent/app.js",
  "/rent/manifest.webmanifest",
  "/rent/icons/icon-192.png",
  "/rent/icons/icon-512.png",
  "/rent/icons/icon.svg",
  "/assets/logo.png",
  "/assets/figtree-latin.woff2",
  "/assets/figtree-latin-ext.woff2",
  "/assets/bricolage-grotesque-latin.woff2",
  "/assets/bricolage-grotesque-latin-ext.woff2",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith("rent-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (ev) => {
  const u = new URL(ev.request.url);
  if (ev.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (u.pathname.startsWith("/api/")) return;
  if (u.pathname === "/rent/app.js" || u.pathname === "/rent/style.css" || u.pathname === "/rent/" || u.pathname === "/rent/index.html") {
    ev.respondWith(
      fetch(ev.request)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(ev.request, copy)); }
          return res;
        })
        .catch(() => caches.match(ev.request).then((hit) => hit || caches.match("/rent/index.html"))),
    );
    return;
  }
  ev.respondWith(
    caches.match(ev.request).then(
      (hit) => hit || fetch(ev.request)
        .then((res) => {
          if (res.ok && (u.pathname.startsWith("/rent/") || u.pathname.startsWith("/assets/"))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(ev.request, copy));
          }
          return res;
        })
        .catch(() => caches.match("/rent/index.html")),
    ),
  );
});
