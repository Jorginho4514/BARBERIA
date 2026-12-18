/* Barbería Jorge Sánchez — Service Worker
   • Página y archivos propios: Stale-While-Revalidate (abre al instante desde el teléfono
     y baja la versión nueva en segundo plano para la próxima apertura).
   • Librerías externas (React, htm, Tailwind, fuentes): se guardan en su propio caché, así la app
     no depende de que el navegador las conserve ni de volver a conectarse a los CDNs tras horas inactiva.
   • Supabase, ntfy y cualquier otro origen: siempre directo a la red (datos en vivo, nunca en caché).
   IMPORTANTE: cada vez que subas un index.html nuevo, cambia CACHE (v13 → v14 …) para que los teléfonos se actualicen,
   y cambia también APP_VERSION en index.html (es la etiqueta "Versión …" que se ve al final de la app). */
const CACHE = 'barberia-v13';
const CDN_CACHE = 'barberia-cdn-v1';   // librerías con versión fija; solo cámbialo si cambias de versión alguna librería

const ASSETS = ['./', 'index.html', 'manifest.json', 'icon-192.png'];
const CDN_ASSETS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js',
  'https://cdn.jsdelivr.net/npm/htm@3.1.1/dist/htm.umd.js',
  'https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap'
];
const CDN_HOSTS = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

/* Pide el recurso del CDN en modo CORS (así se puede verificar que respondió bien antes de guardarlo) */
const fromCdn = (url, cache) =>
  fetch(url, { mode: 'cors', credentials: 'omit' }).then(res => {
    if (res.ok) cache.put(url, res.clone());
    return res;
  });

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(Promise.all([
    caches.open(CACHE).then(c => Promise.all(
      /* cache:'reload' evita que el caché HTTP del navegador entregue archivos viejos al instalar */
      ASSETS.map(a => c.add(new Request(a, { cache: 'reload' })).catch(() => {}))
    )),
    caches.open(CDN_CACHE).then(c => Promise.all(
      CDN_ASSETS.map(u => c.match(u).then(hit => hit || fromCdn(u, c)).catch(() => {}))
    ))
  ]));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== CDN_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

/* Librerías externas: caché primero (las URLs llevan versión fija, no cambian).
   La hoja de estilos de las fuentes se revalida en segundo plano. Si algo falla, se va a la red como siempre. */
async function cdnResponse(e, req, url) {
  const cache = await caches.open(CDN_CACHE);
  const hit = await cache.match(req.url);
  if (hit) {
    if (url.hostname === 'fonts.googleapis.com') e.waitUntil(fromCdn(req.url, cache).catch(() => {}));
    return hit;
  }
  try { return await fromCdn(req.url, cache); } catch (_) { /* sin CORS o sin red */ }
  return fetch(req);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) {
    if (CDN_HOSTS.includes(url.hostname)) e.respondWith(cdnResponse(e, req, url));
    return; // Supabase, ntfy y demás: siempre directo a la red
  }
  if (url.pathname.endsWith('/sw.js')) return; // el propio sw.js siempre se ve tal cual, directo de la red

  /* Página y archivos propios: Stale-While-Revalidate */
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    /* Solo la página principal usa la copia de index.html como respaldo (no otras direcciones) */
    const isNav = req.mode === 'navigate' && (url.pathname.endsWith('/') || url.pathname.endsWith('/index.html'));
    const cached = (await cache.match(req, { ignoreSearch: true })) ||
                   (isNav ? await cache.match('index.html') : null);

    const network = fetch(req)
      .then(res => {
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);

    if (cached) {            // abre al instante con lo guardado; la red actualiza en segundo plano
      e.waitUntil(network);
      return cached;
    }
    const res = await network;   // primera vez: se espera a la red
    return res || (isNav ? await cache.match('index.html') : null) || Response.error();
  })());
});
