/*
 * 76-sync-transport.js
 *
 * 傳輸層:把「遠端快照存在哪」抽象成同一個介面。
 *
 *   local  —— 預設。不發出任何網路請求,runSync 會直接跳過。
 *   memory —— 測試用。存在模組內的變數,讓兩台「裝置」共用,
 *             不必真的連網就能驗證合併與衝突。
 *   gist   —— GitHub 私有 Gist。優點是不需要自架伺服器,
 *             資料存在使用者自己的帳號下。
 *
 * 介面只有兩個方法:
 *   read()        → Promise<snapshot | null>
 *   write(snap)   → Promise<void>
 * 失敗時 reject 一個 Error;若明確不可重試(例如 token 無效),
 * 在 error 上設 retryable = false,排程就不會一直重試。
 */

const SYNC_CONFIG_KEY = 'weeklyTaskBoard-syncConfig';

// 測試用的共用儲存。key 是「同步槽」名稱,
// 兩台裝置用同一個槽就等於連到同一個遠端。
const MEMORY_STORE = {};


// ==================== 設定讀寫 ====================
function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return { transport: 'local', gistToken: '', gistId: '' };
    const parsed = JSON.parse(raw);
    return {
      transport: parsed.transport === 'gist' || parsed.transport === 'memory'
        ? parsed.transport
        : 'local',
      gistToken: typeof parsed.gistToken === 'string' ? parsed.gistToken : '',
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId : ''
    };
  } catch (e) {
    return { transport: 'local', gistToken: '', gistId: '' };
  }
}


function saveSyncConfig(config) {
  try {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch (e) {
    console.error('同步設定儲存失敗:', e);
  }
}


// ==================== 傳輸層 ====================
function getTransport(name) {
  if (name === 'memory') return memoryTransport;
  if (name === 'gist') return gistTransport;
  return localTransport;
}


const localTransport = {
  name: 'local',
  read: function () {
    return Promise.resolve(null);
  },
  write: function () {
    return Promise.resolve();
  }
};


const memoryTransport = {
  name: 'memory',
  // 測試時可用 slot 指定「同一個遠端」;正式流程不會用到 memory
  slot: 'default',
  read: function () {
    const stored = MEMORY_STORE[memoryTransport.slot];
    if (!stored) return Promise.resolve(null);
    // 回傳深拷貝,避免測試互相污染
    return Promise.resolve(JSON.parse(JSON.stringify(stored)));
  },
  write: function (snapshot) {
    MEMORY_STORE[memoryTransport.slot] =
      JSON.parse(JSON.stringify({ cards: snapshot.cards, tombstones: snapshot.tombstones }));
    return Promise.resolve();
  }
};


const gistTransport = {
  name: 'gist',
  // 快照存放的檔名。固定名稱才能讓另一台裝置找到同一份資料。
  fileName: 'my-check-note-sync.json',

  read: function () {
    const config = loadSyncConfig();
    if (!config.gistToken) {
      return Promise.reject(nonRetryable('尚未設定 GitHub token'));
    }

    // 還沒建立過 gist → 視為遠端為空,由 runSync 走「第一次直接推上去」
    if (!config.gistId) return Promise.resolve(null);

    // cache: 'no-store' 是必要的。
    // GitHub 對 gist API 回 `Cache-Control: private, max-age=60`,而這裡讀的是
    // 「上一次同步寫上去的最新版本」。少了這個選項,60 秒內第二次同步會直接
    // 拿到瀏覽器快取的舊 JSON,合併基準變成過期的,而且沒有任何錯誤訊息 ——
    // 使用者只看到「同步了但沒動」。
    return fetch('https://api.github.com/gists/' + encodeURIComponent(config.gistId), {
      headers: {
        Authorization: 'Bearer ' + config.gistToken,
        Accept: 'application/vnd.github+json'
      },
      cache: 'no-store'
    }).then(response => {
      if (response.status === 401) {
        throw nonRetryable('GitHub token 無效或已過期');
      }
      if (response.status === 404) {
        // gist 被刪掉了 → 當成遠端為空,重新建立
        return null;
      }
      if (response.status === 403) {
        return response.json().catch(() => ({})).then(body => {
          const reset = response.headers.get('X-RateLimit-Reset');
          const message = body && body.message ? body.message : 'GitHub 拒絕請求';
          const err = new Error('GitHub 速率限制:' + message);
          if (reset) err.rateLimitResetAt = Number(reset) * 1000;
          throw err;
        });
      }
      if (!response.ok) {
        throw new Error('讀取同步資料失敗(HTTP ' + response.status + ')');
      }
      return response.json();
    }).then(gist => {
      if (!gist) return null;
      const file = gist.files && gist.files[gistTransport.fileName];
      if (!file) return null;
      // 大檔時 GitHub 不回 content,改抓 raw_url
      if (typeof file.content === 'string' && file.content.length > 0) {
        return JSON.parse(file.content);
      }
      if (file.raw_url) {
        // cache: 'no-store' 是必要的。raw_url 指向 gist.githubusercontent.com,
        // 那是跨來源請求,Service Worker 攔不到,但瀏覽器的 HTTP 快取攔得到。
        // GitHub 對 raw 內容會回可快取的標頭,少了這個選項就會讀到
        // 「上一次同步」的舊內容,而且完全沒有任何錯誤訊息 ——
        // 使用者只會覺得「怎麼同步都不會動」。
        return fetch(file.raw_url, {
          headers: { Authorization: 'Bearer ' + config.gistToken },
          cache: 'no-store'
        }).then(r => r.text()).then(text => JSON.parse(text));
      }
      return null;
    });
  },

  write: function (snapshot) {
    const config = loadSyncConfig();
    if (!config.gistToken) {
      return Promise.reject(nonRetryable('尚未設定 GitHub token'));
    }

    const payload = {
      cards: snapshot.cards,
      tombstones: snapshot.tombstones,
      // 讓使用者打開 gist 時看得懂這是什麼
      app: 'my-check-note',
      appVersion: typeof APP_VERSION === 'string' ? APP_VERSION : '',
      savedAt: Date.now()
    };
    const body = {
      description: '學生任務看板 - 跨裝置同步資料(由 App 自動維護)',
      files: {}
    };
    body.files[gistTransport.fileName] = { content: JSON.stringify(payload, null, 2) };

    const isCreate = !config.gistId;
    const url = isCreate
      ? 'https://api.github.com/gists'
      : 'https://api.github.com/gists/' + encodeURIComponent(config.gistId);

    return fetch(url, {
      method: isCreate ? 'POST' : 'PATCH',
      headers: {
        Authorization: 'Bearer ' + config.gistToken,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    }).then(response => {
      if (response.status === 401) {
        throw nonRetryable('GitHub token 無效或已過期');
      }
      if (response.status === 403) {
        return response.json().catch(() => ({})).then(info => {
          const err = new Error('GitHub 速率限制:' + ((info && info.message) || '請稍後再試'));
          const reset = response.headers.get('X-RateLimit-Reset');
          if (reset) err.rateLimitResetAt = Number(reset) * 1000;
          throw err;
        });
      }
      if (!response.ok) {
        throw new Error('寫入同步資料失敗(HTTP ' + response.status + ')');
      }
      return response.json();
    }).then(gist => {
      // 第一次建立時把 id 記下來,之後就更新同一個
      if (isCreate && gist && gist.id) {
        const next = loadSyncConfig();
        next.gistId = gist.id;
        saveSyncConfig(next);
      }
    });
  }
};


// 明確不可重試的錯誤(token 錯、沒設定)。掛上旗標讓排程停止退避。
function nonRetryable(message) {
  const err = new Error(message);
  err.retryable = false;
  return err;
}


// 測試用:清空 memory 傳輸層的內容
function resetMemoryTransport() {
  Object.keys(MEMORY_STORE).forEach(key => delete MEMORY_STORE[key]);
}
