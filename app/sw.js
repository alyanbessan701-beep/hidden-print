// Network first so updates arrive on their own; the saved copy is used offline.
const CACHE = 'hiddenprint-v11';
const FILES = ['./', './index.html', './style.css', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png',
  './js/app.js', './js/scene.js', './js/mark.js', './js/message.js', './js/password.js', './js/split.js', './js/i18n.js', './js/stego.js', './js/crypto.js', './js/payload.js', './js/pixels.js', './js/photo.js', './js/png.js', './js/zip.js', './js/wrap.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => /^(khabiyya|sirdab|maknoon|khafi|athar|hirz|blackbox|hiddenprint)-/.test(k) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request);
      if (fresh.ok) await cache.put(e.request, fresh.clone());
      return fresh;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
