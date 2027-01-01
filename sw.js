// ネットワーク優先で取り、取れないときだけ保存分を返す
const CACHE = 'sagasagasaga-v3';
const V = '0.10';
const FILES = ['./', 'index.html', `style.css?v=${V}`, `version-history.js?v=${V}`, `js/data.js?v=${V}`, `js/save-store.js?v=${V}`, `js/hub.js?v=${V}`, `js/game.js?v=${V}`,
    'version.json', `icon.svg?v=${V}`, `apple-touch-icon.png?v=${V}`, `icon-192.png?v=${V}`, `icon-512.png?v=${V}`, `manifest.webmanifest?v=${V}`];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sagasagasaga-') && k !== CACHE).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
    const fresh = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(req, { cache: 'no-cache' });
    e.respondWith(fetch(fresh).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
});
