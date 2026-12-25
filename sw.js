// Service Worker：缓存应用文件，实现完全离线使用。
// 新增/删除前端文件时，请更新 ASSETS；发布新版本时修改 js/version.js。
importScripts('./js/version.js');
const CACHE = `bp-diary-${self.APP_VERSION.version}`;
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/camera.js',
  './js/db.js',
  './js/recognizer.js',
  './js/recognize-worker.js',
  './js/exif.js',
  './js/image.js',
  './js/bp.js',
  './js/chart.js',
  './js/version.js',
  './js/i18n.js',
  './js/meds.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  // v2 界面（v2/），识别、数据和用药逻辑与上面共用
  './v2/',
  './v2/index.html',
  './v2/style.css',
  './v2/manifest.webmanifest',
  './v2/js/app.js',
  './v2/js/core.js',
  './v2/js/layers.js',
  './v2/js/data.js',
  './v2/js/plan.js',
  './v2/js/charts.js',
  './v2/js/pages.js',
  './v2/js/forms.js',
  './v2/js/capture.js',
  './v2/js/camera.js',
  './v2/js/recognize.js',
  './v2/icons/icon-192.png',
  './v2/icons/icon-512.png',
  './v2/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bp-diary-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 网络优先：在线时总是拿到最新文件并更新缓存；离线时回退到缓存
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // no-cache：向服务器验证（未修改时仅返回 304），避免浏览器 HTTP 缓存导致更新不生效
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(async () => (await caches.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? caches.match(/\/v2\//.test(req.url) ? './v2/index.html' : './index.html') : Response.error()))
  );
});
