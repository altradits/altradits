// Vuka service worker: the installed app opens fast on any screen size.
// Shell code goes network-first so a cached page never mixes with fresh script.
// Offline, the last cached shell still opens and shows the offline banner.
// Fonts, icons and images stay cache-first. Live API calls never touch cache.
// Bump CACHE when any cached file changes.
const CACHE = "vuka-v1";
const SHELL = [
  "/vuka",
  "/vuka/index.html",
  "/vuka/style.css",
  "/vuka/app.js",
  "/vuka/manifest.webmanifest",
  "/vuka/icons/icon-192.png",
  "/vuka/icons/icon-512.png",
  "/vuka/icons/icon-maskable-512.png",
  "/assets/logo.png",
  "/assets/figtree-latin.woff2",
  "/assets/figtree-latin-ext.woff2",
  "/assets/bricolage-grotesque-latin.woff2",
  "/assets/bricolage-grotesque-latin-ext.woff2",
];
const SHELL_CODE = new Set([
  "/vuka",
  "/vuka/",
  "/vuka/index.html",
  "/vuka/style.css",
  "/vuka/app.js",
  "/vuka/manifest.webmanifest",
]);

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith("vuka-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (ev) => {
  const u = new URL(ev.request.url);
  if (ev.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (u.pathname.startsWith("/api/")) return; // live trade data is never cached
  if (SHELL_CODE.has(u.pathname)) {
    ev.respondWith(
      fetch(ev.request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(ev.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(ev.request).then((hit) => hit || caches.match("/vuka/index.html"))),
    );
    return;
  }
  ev.respondWith(
    caches.match(ev.request).then(
      (hit) => hit || fetch(ev.request)
        .then((res) => {
          if (res.ok && (u.pathname.startsWith("/vuka/") || u.pathname.startsWith("/assets/"))) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(ev.request, copy));
          }
          return res;
        })
        .catch(() => caches.match("/vuka/index.html")),
    ),
  );
});
