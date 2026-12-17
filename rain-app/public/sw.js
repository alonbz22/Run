// Service worker: האפליקציה נפתחת מהר גם בקליטה חלשה.
// נתוני הגשם (/api/data) נשמרים כגיבוי בלבד: תמיד מנסים קודם את הרשת, ובלי קליטה מוצג העותק האחרון.
const CACHE = 'rain-magen-v53';
const SHELL = ['/', '/styles.css?v=53', '/js/app.js?v=53', '/js/model.js?v=53', '/js/search.js?v=53', '/vendor/chart.umd.min.js', '/icons/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname === '/api/data') {
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/api/data', copy)); }
      return res;
    }).catch(() => caches.match('/api/data').then((r) => {
      if (!r) throw new Error('offline');
      const h = new Headers(r.headers); h.set('x-from-cache', '1');
      return r.blob().then((b) => new Response(b, { status: 200, headers: h }));
    })));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;
  // רשת קודם (כדי לקבל תמיד את הגרסה העדכנית), מטמון כגיבוי
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/'))));
});
