// Cache only the public application shell. Uploaded files and AI calls never enter this cache.
const CACHE = 'meme-lab-static-v4-image-search';
const modules = [
  'app',
  'ui',
  'library',
  'project',
  'render',
  'image-io',
  'illustration',
  'scene-art',
  'recommendation-layout',
  'editor',
  'editor-ui',
  'editor-dialogs',
  'rules',
  'catalog',
  'storage',
  'ai-client',
  'config',
];
const files = [
  './',
  './index.html',
  './css/style.css',
  './css/editor.css',
  './assets/ui/logo.svg',
  './assets/ui/upload.svg',
  './assets/fonts/BlackHanSans-Regular.ttf',
  './assets/fonts/PretendardVariable.woff2',
  ...modules.map((name) => './js/' + name + '.js'),
  ...Array.from(
    { length: 12 },
    (_, i) => './assets/characters/original-' + String(i + 1).padStart(2, '0') + '.svg',
  ),
];
const known = new Set(files.map((f) => new URL(f, self.registration.scope).href));
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(CACHE);
      await c.addAll(files.map((url) => new Request(url, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('meme-lab-static-') && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !known.has(e.request.url)) return;
  e.respondWith(
    (async () => {
      const c = await caches.open(CACHE);
      try {
        const r = await fetch(e.request);
        if (r.ok) await c.put(e.request, r.clone());
        return r;
      } catch {
        const cached = await c.match(e.request);
        return cached || Response.error();
      }
    })(),
  );
});
