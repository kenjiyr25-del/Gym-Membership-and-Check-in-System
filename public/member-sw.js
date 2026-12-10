// Service worker for the MEMBER app only (registered by /member with scope "/member").
// It keeps the member page and its files on the phone so the card opens with no internet.
// The member's data itself (card, QR) is saved by member.html in the phone's storage.
// It never touches /api requests or staff pages.
//
// To force every phone to refresh its saved files after you change member.html, app.js or app.css,
// change VERSION (for example to chargeup-member-v2).
const VERSION = 'chargeup-member-v1';
const FONTS = 'chargeup-fonts';
const SHELL = [
  '/member',
  '/css/app.css',
  '/js/app.js',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chargeup-member-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Page: network first (always the newest), saved copy when offline.
async function pageRequest(request) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put('/member', res.clone());
    return res;
  } catch (err) {
    const saved = await cache.match('/member', { ignoreSearch: true });
    return saved || Response.error();
  }
}

// Files: show the saved copy at once, refresh it in the background.
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const saved = await cache.match(request);
  const update = fetch(request).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return saved || (await update) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, FONTS));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && (url.pathname === '/member' || url.pathname === '/member.html')) {
    event.respondWith(pageRequest(request));
    return;
  }
  if (SHELL.includes(url.pathname) && url.pathname !== '/member') {
    event.respondWith(staleWhileRevalidate(request, VERSION));
  }
  // everything else (API, staff pages, Stripe) goes straight to the network
});
