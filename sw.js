/* Budgeto service worker — the published app keeps working offline.
   App files (HTML/CSS/JS) go network-first so updates land as soon as you are
   back online, with the cached copy as the offline fallback. Fonts and icons
   never change, so they are cache-first. Registered only on http(s) — never
   when index.html is opened straight from a folder. */

const VERSION = 'budgeto-v1';
const APP_FILES = [
  'index.html', 'styles.css', 'money.js', 'storage.js', 'screens.js', 'app.js',
  'manifest.webmanifest'
];
const STATIC_FILES = [
  'icons/budgeto-192.png', 'icons/budgeto-512.png', 'icons/budgeto-maskable-512.png',
  'fonts/bricolagegrotesque-600-800.woff2', 'fonts/ibmplexmono-500.woff2', 'fonts/ibmplexmono-600.woff2'
];
const STATIC_RE = /\/(fonts|icons)\//;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // nothing cross-origin anymore

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then(cache => cache.put('index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('index.html'))
    );
    return;
  }

  if (STATIC_RE.test(url.pathname)) {
    /* cache-first for fonts and icons */
    event.respondWith(
      caches.match(request).then(cached => cached ||
        fetch(request).then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then(cache => cache.put(request, copy));
          }
          return response;
        })
      )
    );
    return;
  }

  /* app files: network-first, cached fallback */
  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(VERSION).then(cache => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
