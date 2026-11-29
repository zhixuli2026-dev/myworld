// MyWorld PWA 最小 service worker：离线可访问首页，JS/CSS 走网络优先
const CACHE_NAME = 'myworld-v1';
const PRECACHE = ['/', '/index.html'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // 只处理同域导航请求，其他资源走网络
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          // 更新缓存中的首页
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // 其他请求：网络优先，失败时回退缓存（主要是 HTML 兜底）
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
