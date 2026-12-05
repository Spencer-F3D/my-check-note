/*
 * sw.js
 *
 * Service Worker:讓網頁版在離線時仍能開啟。
 *
 * 快取策略刻意選「先給快取、背景更新」(stale-while-revalidate):
 * 這個 App 是單機工具,開啟速度比「拿到最新版」重要;
 * 有新版本時下一次開啟就會換過去。
 *
 * 版本變更時要換 CACHE_NAME —— 否則舊快取會一直被沿用,
 * 使用者永遠看不到更新。activate 時順手清掉所有舊快取。
 */

// 這個版本號必須與 src/js/00-config.js 的 APP_VERSION 一致。
// 它是 Service Worker 的更新觸發點:只要這裡沒改,使用者的快取就不會換,
// 改了程式也看不到新版本。比對由 dsh-orchestration/gates.sh 的 Gate 把關,
// 不靠人工記得同步兩處。
const APP_VERSION_FOR_CACHE = 'v1.3.1';
const CACHE_NAME = 'my-check-note-' + APP_VERSION_FOR_CACHE;

// 首次安裝就要有的核心檔案。少列一個,離線時就會缺那一塊。
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './src/css/01-reset.css',
  './src/css/02-layout.css',
  './src/css/03-components.css',
  './src/css/04-card.css',
  './src/css/05-card-menu.css',
  './src/css/06-student.css',
  './src/css/07-retention.css',
  './src/css/08-utilities.css',
  './src/css/09-responsive.css',
  './src/css/10-sync.css',
  './src/js/00-config.js',
  './src/js/10-utils.js',
  './src/js/20-storage.js',
  './src/js/30-history.js',
  './src/js/40-cards.js',
  './src/js/45-card-menu.js',
  './src/js/50-filters.js',
  './src/js/60-render.js',
  './src/js/65-student.js',
  './src/js/68-retention.js',
  './src/js/70-board-events.js',
  './src/js/74-sync-merge.js',
  './src/js/75-sync.js',
  './src/js/76-sync-transport.js',
  './src/js/78-sync-ui.js',
  './src/js/80-modal.js',
  './src/js/85-controls.js',
  './src/js/86-backup.js',
  './src/js/88-bulk.js',
  './src/js/90-bootstrap.js'
];

self.addEventListener('install', event => {
  // skipWaiting:新版不要等所有分頁關掉才生效
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      // 單一檔案失敗不該讓整個安裝失敗,因此逐一 add 並各自吞掉錯誤
      return Promise.all(CORE_ASSETS.map(url =>
        cache.add(url).catch(() => { /* 單檔失敗不影響其餘 */ })
      ));
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;

  // 只處理同源的 GET。同步相關的請求(api.github.com 與
  // gist.githubusercontent.com)一律不快取 —— 快取同步資料會讓使用者
  // 看到過期的看板,比沒有同步更糟。
  // 那些是跨來源請求,本來就在下面 origin 判斷時被排除;
  // 明確寫出來是為了讓「為什麼不快取」這件事留在程式碼裡,而不是靠
  // 一個隱含的副作用。
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request).then(response => {
        // 只快取成功的回應,避免把 404 也存起來
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      });

      if (cached) {
        // 有用快取就先回,背景更新;背景失敗不影響這次回應
        network.catch(() => { /* 背景更新失敗無妨,下次再試 */ });
        return cached;
      }

      // 沒有快取 → 只能等網路。離線且沒快取時必須回一個明確的錯誤回應:
      // 原本寫 `catch(() => cached)` 會回 undefined,而 respondWith(undefined)
      // 會讓瀏覽器丟出「Failed to convert value to 'Response'」的 TypeError,
      // 主控台上完全看不出真正原因是「離線且這個檔沒被快取」。
      return network.catch(() => new Response(
        '離線且這個檔案沒有快取: ' + request.url,
        {
          status: 504,
          statusText: 'Offline',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        }
      ));
    })
  );
});
