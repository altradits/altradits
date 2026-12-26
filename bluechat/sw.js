// BlueChat service worker: opens and runs offline with no internet and no SIM.
// App shell code (page, SDK, app UI, core) goes network-first so a cached
// page never mixes with stale script; offline, the last cached shell opens
// immediately. Fonts, icons and static assets stay cache-first.
// Bump CACHE whenever any cached shell file changes.
const CACHE = "bluechat-v3";
const SHELL = [
  "/bluechat/",
  "/bluechat/index.html",
  "/bluechat/sdk.js",
  "/bluechat/app.js",
  "/bluechat/manifest.webmanifest",
  "/bluechat/icons/icon.svg",
  "/bluechat/icons/icon-192.png",
  "/bluechat/icons/icon-512.png",
  "/assets/bluechat-core.js",
  "/assets/report.js",
  "/ktown/qrcode-generator-1.4.4.js",
  "/assets/logo.png",
  "/assets/figtree-latin.woff2",
  "/assets/figtree-latin-ext.woff2",
  "/assets/bricolage-grotesque-latin.woff2",
  "/assets/bricolage-grotesque-latin-ext.woff2",
];
const SHELL_CODE = new Set([
  "/bluechat",
  "/bluechat/",
  "/bluechat/index.html",
  "/bluechat/sdk.js",
  "/bluechat/app.js",
  "/assets/bluechat-core.js",
  "/ktown/qrcode-generator-1.4.4.js",
]);

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith("bluechat-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (ev) => {
  const u = new URL(ev.request.url);
  if (ev.request.method !== "GET" || u.origin !== self.location.origin) return;
  if (u.pathname.startsWith("/api/")) return;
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
        .catch(() => caches.match(ev.request).then((hit) => hit || caches.match("/bluechat/index.html"))),
    );
    return;
  }
  ev.respondWith(
    caches.match(ev.request).then(
      (hit) => hit || fetch(ev.request)
        .then((res) => {
          if (res.ok && (u.pathname.startsWith("/bluechat/") || u.pathname.startsWith("/assets/") || u.pathname === "/ktown/qrcode-generator-1.4.4.js")) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(ev.request, copy));
          }
          return res;
        })
        .catch(() => caches.match("/bluechat/index.html")),
    ),
  );
});
