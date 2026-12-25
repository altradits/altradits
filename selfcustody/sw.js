var CACHE_NAME = "wavelength-v39";
var SHELL = ["/self-custody/", "/self-custody/icons/icon-512.png", "/assets/logo.png", "/self-custody/icons/icon-192.png", "/self-custody/manifest.webmanifest", "/self-custody/assets/wavelength.svg", "/self-custody/fonts/BananaYeti-Extrabold.woff2"];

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

  if (url.pathname === "/self-custody/assets/spark-sdk.js") {
    // Version-pinned 6.7 MB vendored Spark SDK (?v=10): cache-first so
    // opening the wallet or tapping Pay in wallet takes milliseconds
    // instead of re-downloading 6.7 MB on mobile data every time.
    event.respondWith(
      caches.open(CACHE_NAME).then(function (cache) {
        return cache.match(event.request).then(function (cached) {
          if (cached) return cached;
          return fetch(event.request).then(function (response) {
            if (response.ok) cache.put(event.request, response.clone());
            return response;
          });
        });
      })
    );
    return;
  }

  if (url.pathname.indexOf("/self-custody/assets/") === 0 && url.pathname.endsWith(".js")) {
    // Wallet logic must land immediately: a stale adapter missing new
    // exports breaks PIN and address-claim flows for installed wallets.
    // Network first, cache only as the offline fallback.
    event.respondWith(
      fetch(event.request).then(function (response) {
        if (response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, copy);
          });
        }
        return response;
      }).catch(function () {
        return caches.match(event.request);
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
