/* Barbería Jorge Sánchez — Service Worker
   Estrategia: "caché primero + actualiza en segundo plano" para los archivos de la propia página.
   Abre al instante desde el teléfono; mientras tanto baja la versión nueva para la próxima vez.
   IMPORTANTE: cada vez que subas un index.html nuevo, cambia el número de CACHE (v3 → v4 …).
   Así el teléfono detecta la actualización y la página se recarga sola con la versión nueva. */
const CACHE = 'barberia-v3';
const ASSETS = ['./', 'index.html', 'manifest.json', 'icon-192.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(c => Promise.all(
      /* cache:'reload' evita que el caché HTTP del navegador entregue archivos viejos al instalar */
      ASSETS.map(a => c.add(new Request(a, { cache: 'reload' })).catch(() => {}))
    ))
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Supabase, ntfy y CDNs externos: siempre directo a la red
  if (url.origin !== self.location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const isNav = req.mode === 'navigate';
    const cached = (await cache.match(req, { ignoreSearch: true })) ||
                   (isNav ? await cache.match('index.html') : null);

    // Actualiza en segundo plano (y deja la copia lista para la próxima apertura)
    const network = fetch(req)
      .then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);

    if (cached) {            // abre al instante con lo guardado
      e.waitUntil(network);
      return cached;
    }
    // Primera vez o sin copia guardada: se espera a la red
    const res = await network;
    return res || (isNav ? await cache.match('index.html') : null) || Response.error();
  })());
});
