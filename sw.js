const CACHE_NAME = "grain-ratio-v33";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./measurements.js",
  "./whistle-detector.js",
  "./app.js",
  "./data/grains.json",
  "./data/batters.json",
  "./data/i18n/en.json",
  "./data/i18n/ta.json",
  "./data/i18n/ml.json",
  "./data/i18n/hi.json",
  "./data/i18n/kn.json",
  "./data/i18n/te.json",
  "./data/i18n/ja.json",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./assets/grains/sona-masoori-ponni.svg",
  "./assets/grains/aged-basmati.svg",
  "./assets/grains/1121-sella.svg",
  "./assets/grains/kerala-palakkadan-matta.svg",
  "./assets/grains/seeraga-samba.svg",
  "./assets/grains/idli-rice.svg",
  "./assets/grains/short-grain-japonica.svg",
  "./assets/grains/genmai-brown-rice.svg",
  "./assets/grains/jasmine-rice.svg",
  "./assets/grains/toor-dal.svg",
  "./assets/grains/yellow-moong-dal.svg",
  "./assets/grains/chana-dal.svg",
  "./assets/grains/red-masoor-dal.svg",
  "./assets/grains/whole-green-moong.svg",
  "./assets/grains/whole-black-urad.svg",
  "./assets/grains/rajma-kidney-beans.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(
          PRECACHE_ASSETS.map((url) => new Request(url, { cache: "reload" }))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("grain-ratio-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;

      return fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => {
          if (request.mode === "navigate") {
            return caches.match("./index.html").then((fallback) => {
              return fallback || caches.match("./");
            });
          }
          return Response.error();
        });
    })
  );
});
