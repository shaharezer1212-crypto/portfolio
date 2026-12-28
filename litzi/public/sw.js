// מעטפת האפליקציה זמינה גם בלי רשת, והתראות Push.
const CACHE = 'litzi-2';
const SHELL = ['./', 'app.css', 'vendor/preact.js', 'manifest.webmanifest', 'icons/icon-192.png', 'data/prices.json', 'art/pair.webp', 'art/whole.webp', 'art/half.webp',
  ...['app', 'store', 'ui', 'home', 'shop', 'money', 'tasks', 'settings', 'welcome', 'push', 'shared', 'catalog', 'prices', 'staples', 'demo'].map((f) => `js/${f}.js`),
  ...['hebrew', 'latin'].flatMap((s) => [400, 500, 600].map((w) => `fonts/plex-${s}-${w}.woff2`))];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// רשת קודם, כדי שעדכון יגיע מיד. אם אין תשובה תוך 2.5 שניות: מהמטמון.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /\/(api|hook)\//.test(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = e.request.mode === 'navigate' ? './' : e.request;
    const net = fetch(e.request).then((r) => { if (r.ok) e.waitUntil(cache.put(key, r.clone())); return r; });
    net.catch(() => {});
    const slow = new Promise((ok) => setTimeout(ok, 2500)).then(() => cache.match(key, { ignoreSearch: true }));
    try { return (await Promise.race([net, slow])) || (await net); } catch {
      return (await cache.match(key, { ignoreSearch: true })) || Response.error();
    }
  })());
});

self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json().notification || {}; } catch { /* הודעה לא תקינה: עדיין חייבים להציג משהו */ }
  e.waitUntil(self.registration.showNotification(n.title || 'ליצ׳י', {
    body: n.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge.png', lang: 'he', dir: 'rtl', data: { url: n.navigate },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope);
  e.waitUntil((async () => {
    const [win] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!win) return self.clients.openWindow(url.href);
    win.postMessage({ go: url.hash.slice(1) || 'home' });
    return win.focus();
  })());
});
