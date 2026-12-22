// Rende l'app apribile senza rete. Conserva solo i file dell'app, mai le risposte di /api: le password stanno
// cifrate in IndexedDB e non passano da qui.
const CACHE = "safe-__VERSIONE__", FILES = __FILE__;
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))))));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("message", (e) => {
  if (e.data === "aggiorna") self.skipWaiting();
  else if (e.data === "aggiorna-se-sola") e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((w) => (w.length < 2 ? self.skipWaiting() : undefined)));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    return (await c.match(e.request.mode === "navigate" ? "/" : u.pathname)) ?? fetch(e.request);
  })());
});
