// Offline support. App files: network first, so a deploy shows up at once.
// vendor/: cache first, since it is large and changes rarely.
//
// It also adds the two headers that let AVIF encode on several threads. GitHub
// Pages cannot send them itself, so threads start working on the second visit.
const APP_CACHE = 'image-compress-app-v1';
const VENDOR_CACHE = 'image-compress-vendor-v2'; // bump after rebuilding vendor/

const APP = ['./', 'styles.css', 'script.js', 'js/i18n.js', 'js/editor.js', 'js/geometry.js',
  'js/metadata.js', 'js/webp-animation.js', 'js/worker.js', 'icon.svg', 'manifest.webmanifest'];
// AVIF, HEIC and JPEG XL (1 to 3.5 MB each) are cached the first time they are used.
const VENDOR = [
  'theme.css', 'icons.svg', 'fonts/roboto-latin.woff2', 'fonts/roboto-vietnamese.woff2',
  'jpeg.js', 'mozjpeg_enc.wasm', 'webp.js', 'webp_enc_simd.wasm',
  'oxipng.js', 'squoosh_oxipng_bg.wasm', 'upng.js', 'pica.js', 'fflate.js', 'svgo.js',
].map((f) => `vendor/${f}`);

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(Promise.all([
    caches.open(APP_CACHE).then((c) => c.addAll(APP)),
    caches.open(VENDOR_CACHE).then((c) => c.addAll(VENDOR)),
  ]));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      // Other sites on the same github.io origin have caches too.
      if (key.startsWith('image-compress-') && key !== APP_CACHE && key !== VENDOR_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

function isolate(response) {
  if (!response.status) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  const vendor = url.href.startsWith(`${self.registration.scope}vendor/`);

  event.respondWith((async () => {
    const cache = await caches.open(vendor ? VENDOR_CACHE : APP_CACHE);
    const cached = () => cache.match(request, { ignoreSearch: true });
    if (vendor) {
      const hit = await cached();
      if (hit) return isolate(hit);
    }
    try {
      const response = await fetch(request);
      if (response.ok) event.waitUntil(cache.put(request, response.clone()));
      return isolate(response);
    } catch (error) {
      const hit = await cached();
      if (hit) return isolate(hit);
      throw error;
    }
  })());
});
