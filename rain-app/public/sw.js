// Service worker: האפליקציה נפתחת מהר גם בקליטה חלשה. נתונים (/api) לעולם לא נשמרים במטמון.
const CACHE = 'rain-magen-v1';
const SHELL = ['/', '/styles.css', '/js/app.js', '/js/model.js', '/vendor/chart.umd.min.js', '/icons/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // רשת קודם (כדי לקבל תמיד את הגרסה העדכנית), מטמון כגיבוי
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/'))));
});
