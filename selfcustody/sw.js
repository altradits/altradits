var CACHE_NAME = "wavelength-v8";
var SHELL = ["/self-custody/", "/self-custody/assets/logo.png", "/self-custody/assets/altradits-wordmark.png", "/self-custody/icons/icon-192.png", "/self-custody/manifest.webmanifest", "/self-custody/assets/wavelength.svg", "/self-custody/fonts/BananaYeti-Extrabold.woff2"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(SHELL);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key.startsWith("wavelength-") && key !== CACHE_NAME ? caches.delete(key) : null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  if (url.pathname.indexOf("/bridge/") === 0 || url.pathname.indexOf("/relay/") === 0 || url.pathname.indexOf("/api/") === 0 || url.pathname === "/healthz") return;

  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).catch(function () {
        return caches.match("/self-custody/");
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(function (cached) {
      if (cached) return cached;
      return fetch(event.request).then(function (response) {
        if (response.ok && url.pathname.indexOf("/bridge/") !== 0 && url.pathname.indexOf("/relay/") !== 0 && url.pathname.indexOf("/api/") !== 0) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, copy);
          });
        }
        return response;
      });
    })
  );
});
