// Сервис-воркер: приложение открывается и работает без интернета.
//
// Стратегия для файлов приложения — «сеть, а при её отсутствии кэш»:
//  • есть сеть → всегда свежая версия (после деплоя на GitHub Pages обновление приходит само,
//    ничего пересобирать и версионировать не нужно);
//  • сети нет или она медленная (> 4 с) → то, что сохранено в кэше.
// Шрифты Google — «из кэша, обновляя в фоне». Запросы к GitHub API (синхронизация) не перехватываются.

const CACHE = 'js-trainer-v3';
const NETWORK_TIMEOUT_MS = 4000;

// Список обновляется командой `npm run sw`; в кэш всё равно попадает всё, что загружалось.
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './css/tailwind.css',
  './js/core/db.js',
  './js/core/merge.js',
  './js/core/storage.js',
  './js/core/utils.js',
  './js/data/initial-slices.js',
  './js/main.js',
  './js/pwa.js',
  './js/queue.js',
  './js/state.js',
  './js/sync/gist.js',
  './js/sync/manager.js',
  './js/ui/card.js',
  './js/ui/data-io.js',
  './js/ui/dom.js',
  './js/ui/editor.js',
  './js/ui/player.js',
  './js/ui/render.js',
  './js/ui/settings.js',
  './js/ui/shortcuts.js',
  './js/ui/sidebar.js',
  './js/ui/sync-ui.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request, { cache: 'no-cache' }).then(
      (res) => { clearTimeout(timer); resolve(res); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetchWithTimeout(request, NETWORK_TIMEOUT_MS);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return new Response('Нет сети, а этой страницы нет в памяти приложения.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  }).catch(() => cached);
  return cached || refresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(staleWhileRevalidate(request));
  }
  // всё остальное (api.github.com и т.д.) идёт напрямую в сеть
});
