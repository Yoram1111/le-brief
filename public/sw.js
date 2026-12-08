// Service worker : notifications push + secours hors ligne minimal.
const CACHE = 'lebrief-v3';
const SHELL = ['/', '/css/app.css', '/js/app.js', '/js/map.js', '/js/theme.js', '/icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Réseau d'abord ; le cache ne sert qu'en cas de coupure.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/img')) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok && (SHELL.includes(url.pathname) || url.pathname.startsWith('/api/edition'))) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error()))),
  );
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data.json(); } catch { data = { title: 'Le Brief', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Le Brief', {
    body: data.body || '', tag: data.tag, icon: '/icons/icon.svg', badge: '/icons/icon.svg', data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    const same = list.find((c) => new URL(c.url).origin === location.origin);
    if (same && url.startsWith('/')) return same.navigate(url).then((c) => c.focus());
    return self.clients.openWindow(url);
  }));
});
