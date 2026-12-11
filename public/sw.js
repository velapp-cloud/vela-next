/**
 * public/sw.js
 * Service worker propio, sin dependencias externas.
 *
 * Qué hace (y qué NO hace):
 *  - Solo guarda copia de los archivos estáticos de Next (/_next/static/...), que llevan un código
 *    en el nombre y nunca cambian. Así la app abre más rápido y esos archivos sirven sin red.
 *  - NO guarda páginas, ni /api, ni respuestas de Supabase, ni nada con datos de personas.
 *    Todo eso va siempre directo a la red (como si el service worker no existiera).
 *  - Al activarse borra cualquier copia de versiones anteriores (v1 guardaba de todo).
 */
const CACHE_NAME = 'vela-estaticos-v2';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Solo archivos de este mismo sitio y solo los estáticos con código en el nombre.
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/_next/static/')) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const guardada = await cache.match(req);
      if (guardada) return guardada;
      const respuesta = await fetch(req);
      if (respuesta && respuesta.status === 200) {
        cache.put(req, respuesta.clone());
      }
      return respuesta;
    })
  );
});