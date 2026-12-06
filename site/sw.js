// Guarda una copia de la página en el navegador para que funcione sin conexión.
// Con conexión siempre se pide la versión de la red (y se renueva la copia); la copia solo se
// usa cuando la red falla. No intercepta nada de fuera de la página.
//
// La lista tiene que incluir todo lo que la página puede cargar: una prueba lo comprueba.

const CACHE = 'atscv-sin-conexion-v2';
const FILES = [
  './',
  'css/styles.css',
  'data/roles-en.txt',
  'data/roles.txt',
  'data/skills/ciencia-salud.txt',
  'data/skills/comercio-hosteleria-servicios.txt',
  'data/skills/datos.txt',
  'data/skills/diseno-contenido.txt',
  'data/skills/educacion-social.txt',
  'data/skills/finanzas-legal.txt',
  'data/skills/informatica.txt',
  'data/skills/logistica-industria.txt',
  'data/skills/marketing-ventas.txt',
  'data/skills/rrhh-administracion.txt',
  'data/skills/transversal.txt',
  'fonts/schibsted-grotesk-latin-wght-normal.woff2',
  'fonts/source-serif-4-latin-wght-normal.woff2',
  'img/icono-180.png',
  'img/icono-192.png',
  'img/icono-512.png',
  'img/icono-maskable-512.png',
  'js/aitext.js',
  'js/app.js',
  'js/compare.js',
  'js/cvparse.js',
  'js/dictionary.js',
  'js/docx.js',
  'js/extract.js',
  'js/i18n.js',
  'js/keywords.js',
  'js/lang.js',
  'js/layout.js',
  'js/motion.js',
  'js/novelty.js',
  'js/page-en.js',
  'js/pdf.js',
  'js/prompts-en.js',
  'js/prompts.js',
  'js/roles.js',
  'js/sample.js',
  'js/scoring.js',
  'js/storage.js',
  'js/textutils.js',
  'js/theme.js',
  'js/title.js',
  'vendor/mammoth/mammoth.browser.min.js',
  'vendor/pdfjs/pdf.min.mjs',
  'vendor/pdfjs/pdf.worker.min.mjs',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('atscv-sin-conexion-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request, { ignoreSearch: true });
        if (hit) return hit;
        if (request.mode === 'navigate') return (await cache.match('./')) || Response.error();
        return Response.error();
      }),
  );
});
