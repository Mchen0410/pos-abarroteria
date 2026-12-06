/* =============================================================
   Service worker — permite usar la app sin internet.

   Estrategia:
   - La página principal se pide a la red y, si falla, se usa la copia.
   - Los archivos estáticos se sirven de la caché y se actualizan solos
     en segundo plano cuando hay internet.
   - Para publicar cambios, sube los archivos y cambia el número de
     CACHE (por ejemplo, a la versión 2).
   ============================================================= */

const CACHE = 'abarroteria-v1.1.0';

const ARCHIVOS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ARCHIVOS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(
        claves.filter((clave) => clave !== CACHE).map((clave) => caches.delete(clave))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (evento) => {
  const solicitud = evento.request;
  if (solicitud.method !== 'GET') return;

  const url = new URL(solicitud.url);
  if (url.origin !== self.location.origin) return;

  // Página, scripts, estilos y manifest: primero la red para recibir
  // mejoras de inmediato; si no hay internet, se usa la copia guardada.
  const redPrimero = solicitud.mode === 'navigate' ||
    ['script', 'style', 'manifest'].includes(solicitud.destination);

  if (redPrimero) {
    evento.respondWith(
      fetch(solicitud)
        .then((respuesta) => {
          guardarEnCache(solicitud, respuesta.clone());
          return respuesta;
        })
        .catch(() => solicitud.mode === 'navigate'
          ? caches.match('./index.html')
          : caches.match(solicitud))
    );
    return;
  }

  // Imágenes y otros archivos: respuesta inmediata desde caché y actualización en segundo plano.
  evento.respondWith(
    caches.match(solicitud).then((guardada) => {
      const desdeRed = fetch(solicitud)
        .then((respuesta) => {
          if (respuesta && respuesta.ok) guardarEnCache(solicitud, respuesta.clone());
          return respuesta;
        })
        .catch(() => guardada);
      return guardada || desdeRed;
    })
  );
});

/** Guarda una respuesta en la caché sin bloquear la petición. */
function guardarEnCache(solicitud, respuesta) {
  caches.open(CACHE).then((cache) => cache.put(solicitud, respuesta)).catch(() => {
    // Si falla el guardado (por ejemplo, sin espacio), la app sigue funcionando.
  });
}
