/* Offline cache for the iPhone/browser version (the APK has its files built in).
   Network first so updates show at once; the cached copy is used when offline. */
var CACHE = 'pwc-shop-v7';
var FILES = ['./', 'index.html', 'app.css', 'app.js', 'build.js', 'setup.js', 'jsqr.js', 'qrgen.js', 'qc.html', 'qcdocs.js', 'mic.js', 'pdf-lib.min.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return; // schedule + QC calls go straight to Google
  e.respondWith(fetch(e.request).then(function (r) {
    if (r.ok) { var c = r.clone(); caches.open(CACHE).then(function (ca) { ca.put(e.request, c); }); }
    return r;
  }).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
});
