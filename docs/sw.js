// sw.js — service worker di ItalMeteo: rete prima, cache solo senza connessione
const CACHE = "meteo-v5";                    // incrementare a ogni rilascio (meteo-v2, v3...)
const FILES = ["./", "index.html", "style.css", "manifest.json",
               "js/app.js", "js/config.js", "js/mappa.js", "js/previsioni.js", "js/util.js", "js/stazione.js",
               "icone/icona.svg", "icone/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  // solo i file della nostra app: mappe, radar, Firebase e librerie passano senza interferenze
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request))
  );
});
