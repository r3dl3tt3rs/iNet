/* Offline support. Online: always fetch the newest app files (checked with the server every time, so a new
   version never mixes with old files) and keep a copy. Offline: serve the copy.
   Only this app's own files are touched; calls to Claude and Google pass straight through. */
const CACHE = 'inet-v18';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  let fresh;
  try { fresh = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }); } catch (err) { fresh = fetch(req); }
  e.respondWith(fresh.then(function (res) {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: true }).then(function (hit) { return hit || caches.match('./index.html'); });
  }));
});
