// Ndalashi service worker: the POS opens offline with no internet and no SIM.
// Shell code (page, app, shared styles, till and stock cores) goes
// network-first so a cached page never mixes with fresh script.
// Offline, the last cached shell still opens. Fonts, icons and images
// stay cache-first. API calls always go to the network. Bump CACHE when
// a cached file changes.
const CACHE = "ndalashi-v55";
const SHELL = [
  "/ndalashi",
  "/ndalashi/index.html",
  "/ktown/style.css",
  "/ktown/qrcode-generator-1.4.4.js",
  "/assets/till-core.js",
  "/assets/stock-core.js",
  "/assets/ndalashi-templates.js",
  "/ndalashi/receipt.js",
  "/ndalashi/wallet.js",
  "/ndalashi/restock.js",
  "/ndalashi/supply.js",
  "/ndalashi/service.js",
  "/ndalashi/brand.js",
  "/ndalashi/team.js",
  "/ndalashi/app.js",
  "/ndalashi/manifest.webmanifest",
  "/ndalashi/icons/icon-192.png",
  "/ndalashi/icons/icon-512.png",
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
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith("ndalashi-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
const SHELL_CODE = new Set(["/ndalashi", "/ndalashi/", "/ndalashi/index.html", "/ndalashi/receipt.js", "/ndalashi/wallet.js", "/ndalashi/restock.js", "/ndalashi/supply.js", "/ndalashi/service.js", "/ndalashi/brand.js", "/ndalashi/team.js", "/ndalashi/app.js",
  "/ktown/style.css", "/ktown/qrcode-generator-1.4.4.js", "/assets/till-core.js", "/assets/stock-core.js", "/assets/ndalashi-templates.js"]);
self.addEventListener("fetch", (ev) => {
  const u = new URL(ev.request.url);
  if (ev.request.method !== "GET" || u.origin !== self.location.origin) return; // same-site reads only
  if (u.pathname.startsWith("/api/")) return; // live data is never cached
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
        .catch(() => caches.match(ev.request).then((hit) => hit || caches.match("/ndalashi/index.html"))),
    );
    return;
  }
  ev.respondWith(
    caches.match(ev.request).then(
      (hit) => hit || fetch(ev.request)
        .then((res) => {
          if (res.ok && (u.pathname.startsWith("/ndalashi/") || u.pathname.startsWith("/assets/") || u.pathname === "/ktown/style.css" || u.pathname === "/ktown/qrcode-generator-1.4.4.js" || u.pathname === "/self-custody/assets/spark-sdk.js" || u.pathname === "/selfcustody/assets/spark-sdk.js")) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(ev.request, copy));
          }
          return res;
        })
        .catch(() => caches.match("/ndalashi/index.html")),
    ),
  );
});
