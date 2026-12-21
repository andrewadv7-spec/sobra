// Abre do cache (funciona offline) e busca a versão nova em segundo plano para a próxima abertura.
const CACHE = 'sobra-app';
const FILES = ['./', 'app.js', 'calc.js', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  const fresh = fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) await (await caches.open(CACHE)).put(key, r.clone()); return r; });
  e.waitUntil(fresh.catch(() => {}));
  e.respondWith(caches.match(key).then(hit => hit || fresh));
});
