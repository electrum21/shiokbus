// Service worker: lets the site be installed, shows offline.html when there is no connection, and shows alerts.
// It deliberately caches nothing else, so a new deploy always reaches people straight away.
const CACHE = 'shiokbus-offline-4'; // change the number when offline.html changes

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.add(new Request('/offline.html', { cache: 'reload' }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(tabs => tabs[0] ? tabs[0].focus() : self.clients.openWindow(e.notification.data?.url || '/')));
});
