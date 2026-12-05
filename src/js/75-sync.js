/*
 * 75-sync.js
 *
 * 同步引擎:把「本機已落地的變更」與「遠端快照」合起來,並處理重試退避。
 *
 * 分成三塊,刻意不混在一起:
 *   1. 變更追蹤(trackChange)  —— 在 commitChange 裡被呼叫,只改本機狀態
 *   2. 合併(syncMerge)         —— 呼叫 74-sync-merge 的純函式
 *   3. 排程與重試(runSync)     —— 呼叫 76-sync-transport 的傳輸層
 *
 * 為什麼變更追蹤要放在 commitChange:那是整個 App 唯一的寫入點,
 * 在這裡掛勾才能保證「任何改動都會被記進待同步」,不必在每個 CRUD 裡
 * 各自記得呼叫。漏掉一處就會出現「某種操作不會同步」的隱形缺陷。
 */

// 同步相關的執行期狀態(不寫進 localStorage 的部分)
let syncInFlight = false;
let syncTimer = null;
let syncListenersBound = false;
// 週期性檢查的計時器。它必須能停掉:使用者把同步改回「僅本機」之後,
// 留著一個每 5 分鐘叫一次 runSync 的 timer 雖然不會出錯(runSync 會在最前面
// 就早退),但等於每天白跑 288 次,而且會讓「已關閉同步」這句話變成半真。
let syncLoopTimer = null;

// 退避:1s → 2s → 4s → … 上限 60s
const SYNC_BACKOFF_BASE_MS = 1000;
const SYNC_BACKOFF_MAX_MS = 60 * 1000;
// 背景輕量檢查的間隔。不用 60 秒是因為 Gist 有速率限制,
// 5 分鐘對「一個人自己的多台裝置」已經足夠即時。
const SYNC_POLL_MS = 5 * 60 * 1000;
// 墓碑保留多久:遠端只要還有裝置可能帶著更舊的資料,就不能清。
// 30 天後所有裝置都必然同步過至少一次。
const TOMBSTONE_TTL_MS = 30 * 86400000;


// ==================== 裝置身分 ====================
// 只在第一次啟動時產生。用來標記「這次修改來自哪台裝置」,
// 也是衝突訊息裡「另一台裝置」的依據。
function ensureDeviceId() {
  if (typeof APP_STATE.deviceId === 'string' && APP_STATE.deviceId) {
    return APP_STATE.deviceId;
  }
  const seed = 'dev-' + Date.now().toString(36) + '-' +
    Math.random().toString(36).slice(2, 10);
  APP_STATE.deviceId = seed;
  return seed;
}


// ==================== 變更追蹤 ====================
// 在 commitChange 的 mutator 之後呼叫。
// before 是 mutator 之前的卡片快照,用來比對出「哪些卡被改了」。
function trackChange(beforeCards) {
  const deviceId = ensureDeviceId();
  const now = Date.now();

  const beforeMap = {};
  (beforeCards || []).forEach(card => {
    if (card && card.id) beforeMap[card.id] = card;
  });

  const afterMap = {};
  APP_STATE.cards.forEach(card => {
    if (card && card.id) afterMap[card.id] = card;
  });

  let touched = 0;

  // 新增或修改
  APP_STATE.cards.forEach(card => {
    if (!card || !card.id) return;
    const before = beforeMap[card.id];

    // 復原可能讓一張有墓碑的卡片回到看板 —— 此時墓碑必須移除,
    // 否則下次載入的「墓碑優先」防護會把它又藏起來。
    if (Array.isArray(APP_STATE.tombstones) && APP_STATE.tombstones.length > 0) {
      const hadTombstone = APP_STATE.tombstones.some(t => t.id === card.id);
      if (hadTombstone) {
        APP_STATE.tombstones = APP_STATE.tombstones.filter(t => t.id !== card.id);
        markPending(card.id);
        touched++;
      }
    }

    if (!before) {
      // 新卡片:rev 從 1 開始
      card.rev = typeof card.rev === 'number' ? card.rev + 1 : 1;
      card.updatedAt = now;
      card.updatedBy = deviceId;
      markPending(card.id);
      touched++;
      return;
    }

    // 用內容比對判斷是否真的動過。與 updateCard 的 unchanged 檢查不同:
    // 這裡是「整張卡的任何欄位」,包含子任務勾選與拖曳換欄。
    if (cardContentSignature(before) !== cardContentSignature(card)) {
      card.rev = (typeof before.rev === 'number' ? before.rev : 0) + 1;
      card.updatedAt = now;
      card.updatedBy = deviceId;
      markPending(card.id);
      touched++;
    }
  });

  // 被移除的卡片 → 墓碑,否則別台裝置下次會用舊資料把它復活
  Object.keys(beforeMap).forEach(id => {
    if (afterMap[id]) return;
    addTombstone(id, now, deviceId);
    touched++;
  });

  if (touched > 0) {
    APP_STATE.syncClock = (APP_STATE.syncClock || 0) + 1;
  }

  return touched;
}


// 卡片的內容簽章。刻意不含 rev / updatedAt / updatedBy,
// 否則每次自己更新這三個欄位就會被誤判成「又改了一次」。
function cardContentSignature(card) {
  if (!card) return '';
  return JSON.stringify([
    card.title,
    card.dueDate || '',
    card.priority,
    (card.tags || []).join('\u0001'),
    card.notes || '',
    card.status,
    card.type || '',
    card.subject || '',
    card.estimateMin || 0,
    // 欄位內順序也要同步,否則兩台裝置看到的名次會不一樣。
    // 這裡刻意不呼叫 getCardOrder():同步引擎必須能在只載入
    // 74/75/76 這三支檔案的環境下獨立運作(sync-test.js 就是這樣跑的),
    // 所以把「沒有 order 的舊卡退回 createdAt」的規則就地寫一次。
    (typeof card.order === 'number' && isFinite(card.order))
      ? card.order
      : (card.createdAt || 0),
    card.registered === true,
    card.completedAt === undefined ? null : card.completedAt,
    (card.subtasks || []).map(s => [s.id, s.title, Boolean(s.done)])
  ]);
}


function markPending(cardId) {
  if (!Array.isArray(APP_STATE.pending)) APP_STATE.pending = [];
  if (APP_STATE.pending.indexOf(cardId) === -1) {
    APP_STATE.pending.push(cardId);
  }
}


function addTombstone(id, when, deviceId) {
  if (!Array.isArray(APP_STATE.tombstones)) APP_STATE.tombstones = [];
  if (!Array.isArray(APP_STATE.pending)) APP_STATE.pending = [];

  const existing = APP_STATE.tombstones.filter(t => t.id === id)[0];
  const rev = existing ? (existing.rev || 0) + 1 : 1;

  APP_STATE.tombstones = APP_STATE.tombstones.filter(t => t.id !== id);
  APP_STATE.tombstones.push({
    id: id,
    deletedAt: when,
    rev: rev,
    updatedAt: when,
    updatedBy: deviceId || ensureDeviceId()
  });

  markPending(id);
}


// 清除夠舊的墓碑。太早清會讓「帶著舊資料的裝置」把卡片復活。
function pruneTombstones(now) {
  const cutoff = (now || Date.now()) - TOMBSTONE_TTL_MS;
  if (!Array.isArray(APP_STATE.tombstones)) return 0;
  const before = APP_STATE.tombstones.length;
  APP_STATE.tombstones = APP_STATE.tombstones.filter(t => (t.deletedAt || 0) >= cutoff);
  return before - APP_STATE.tombstones.length;
}


// ==================== 快照 ====================
// 本機現況 → 可傳輸的快照。活卡片不含墓碑,墓碑獨立一個陣列。
function buildLocalSnapshot() {
  return {
    cards: JSON.parse(JSON.stringify(APP_STATE.cards)),
    tombstones: JSON.parse(JSON.stringify(APP_STATE.tombstones || [])),
    syncClock: APP_STATE.syncClock || 0,
    deviceId: ensureDeviceId()
  };
}


// 把合併結果套回本機。回傳是否有實際改變。
function applyMergedResult(merged) {
  const before = JSON.stringify({
    cards: APP_STATE.cards.map(c => [c.id, c.rev || 0, c.updatedAt || 0]),
    tombstones: (APP_STATE.tombstones || []).map(t => [t.id, t.rev || 0])
  });

  APP_STATE.cards = merged.cards;
  APP_STATE.tombstones = merged.tombstones;

  const after = JSON.stringify({
    cards: APP_STATE.cards.map(c => [c.id, c.rev || 0, c.updatedAt || 0]),
    tombstones: (APP_STATE.tombstones || []).map(t => [t.id, t.rev || 0])
  });

  return before !== after;
}


// ==================== 核心:執行一次同步 ====================
// options.force     略過「沒啟用同步」與「離線」的早退(測試用)
// options.transport 指定傳輸層名稱(測試用 'memory')
// options.now       指定時間(測試用)
function runSync(options) {
  const opts = options || {};
  const transportName = opts.transport || loadSyncConfig().transport;
  const transport = getTransport(transportName);

  return new Promise(resolve => {
    // 沒有啟用同步 → 不是錯誤,直接回報 skipped
    if (!opts.force && transport.name === 'local') {
      resolve({ status: 'skipped', reason: 'not-configured' });
      return;
    }

    // 離線 → 變更已存在本機,等恢復連線
    if (!opts.force && typeof navigator !== 'undefined' && navigator.onLine === false) {
      resolve({ status: 'skipped', reason: 'offline' });
      return;
    }

    if (syncInFlight) {
      resolve({ status: 'skipped', reason: 'in-flight' });
      return;
    }

    syncInFlight = true;
    // 立刻把狀態列切到「同步中」。少了這一行,整個同步過程中畫面都還停在
    // 上一次的狀態,使用者無從得知現在正在連線。
    updateSyncUI({});
    const now = opts.now || Date.now();
    const localSnapshot = buildLocalSnapshot();

    // 用 Promise.resolve().then(...) 包一層,而不是直接呼叫 transport.read()。
    // 傳輸層若「同步地」拋出例外(例如設定解析失敗),直接呼叫會讓例外
    // 從 Promise 建構子的執行函式竄出:syncInFlight 卡在 true,
    // 之後每次同步都只會回報 in-flight,等於整個同步功能死掉。
    // 包一層之後,同步例外一律變成 rejected promise,走得到下面的 .catch。
    Promise.resolve()
      .then(() => transport.read())
      .then(remoteSnapshot => {
        // 遠端不存在(第一次同步)→ 直接把本機推上去,不必合併
        if (!remoteSnapshot) {
          const pushedAll = Array.isArray(APP_STATE.pending)
            ? APP_STATE.pending.slice()
            : [];
          return transport.write(localSnapshot).then(() => {
            // 同樣等寫入成功才清,理由見下面合併分支的說明
            if (APP_STATE.pending && pushedAll.length > 0) {
              APP_STATE.pending = APP_STATE.pending.filter(
                id => pushedAll.indexOf(id) === -1
              );
            }
            return {
              merged: null,
              pushedOnly: true,
              changed: false
            };
          });
        }

        const merged = mergeSnapshots(
          localSnapshot,
          remoteSnapshot,
          APP_STATE.syncBase || null
        );

        const changed = applyMergedResult(merged);

        // 衝突不自動解決:留下來讓使用者看,但畫面先套用勝方。
        // 必須以 cardId 去重 —— 每輪同步都會把同一個衝突再回報一次,
        // 直接 concat 會讓「檢視衝突(3)」隨著背景同步一路長到 (15),
        // 而且清單裡全是同一張卡片。
        if (merged.conflicts.length > 0) {
          const existing = APP_STATE.conflicts || [];
          const incoming = {};
          merged.conflicts.forEach(c => { incoming[c.cardId] = c; });
          // 新的覆蓋舊的:衝突內容可能因為後續編輯而改變,舊的那筆已過時
          const kept = existing.filter(c => !incoming[c.cardId]);
          APP_STATE.conflicts = kept.concat(merged.conflicts);
        }

        // 待同步清單不能在這裡就清空。
        // 這裡只是「準備要推送」,若 write 失敗(斷線、token 過期、速率限制),
        // 清單已空 → 狀態列顯示「已同步」、重試也帶不到任何變更,
        // 使用者看到的是「明明按了同步,另一台卻沒動」。
        // 正確做法:先記下這一批要推的 id,等 write 真的成功才從清單移除。
        const pushedPending = Array.isArray(APP_STATE.pending)
          ? APP_STATE.pending.slice()
          : [];

        // 把合併後的完整狀態寫回遠端,讓對方下次拿到的是最終結果
        return transport.write(buildLocalSnapshot()).then(() => {
          // 只移除「這一批實際推上去的」,保留寫入期間新產生的變更
          if (pushedPending.length > 0 && Array.isArray(APP_STATE.pending)) {
            APP_STATE.pending = APP_STATE.pending.filter(
              id => pushedPending.indexOf(id) === -1
            );
          }
          return {
            merged: merged,
            changed: changed,
            pushedOnly: false
          };
        });
      })
      .then(result => {
        // 成功:更新基準點、清掉重試計數
        APP_STATE.lastSyncAt = now;
        APP_STATE.syncBase = buildBaseTable(snapshotToEntryMap(buildLocalSnapshot()));
        APP_STATE.syncError = null;
        APP_STATE.retry = { attempts: 0, nextRetryAt: null };
        pruneTombstones(now);
        saveState();
        if (result && result.changed) render();
        // 一定要先把 in-flight 旗標放下再更新畫面。
        // 反過來寫的話,updateSyncUI 讀到的仍是 true,狀態列會停在
        // 「同步中」,直到下一次有人碰它才變成「已同步」。
        syncInFlight = false;
        updateSyncUI(result || {});
        resolve(Object.assign({ status: 'ok' }, result || {}));
      })
      .catch(err => {
        const isRetryable = !(err && err.retryable === false);
        const attempts = ((APP_STATE.retry && APP_STATE.retry.attempts) || 0) + 1;
        const delay = Math.min(
          SYNC_BACKOFF_BASE_MS * Math.pow(2, attempts - 1),
          SYNC_BACKOFF_MAX_MS
        );

        APP_STATE.syncError = err && err.message ? err.message : '同步失敗';
        APP_STATE.retry = {
          attempts: attempts,
          nextRetryAt: isRetryable ? now + delay : null
        };
        saveState();
        syncInFlight = false;
        updateSyncUI({ error: APP_STATE.syncError, attempts: attempts });

        resolve({
          status: 'error',
          error: APP_STATE.syncError,
          retryable: isRetryable,
          attempts: attempts,
          nextRetryAt: APP_STATE.retry.nextRetryAt
        });
      });
  });
}


// ==================== 排程 ====================
function scheduleSyncRetry() {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  const retry = APP_STATE.retry || {};
  if (!retry.nextRetryAt) return;
  const wait = Math.max(0, retry.nextRetryAt - Date.now());
  syncTimer = setTimeout(() => {
    syncTimer = null;
    runSync();
  }, wait);
}


// 同步是否「有開啟」。僅本機(local)時整個排程都不該運作。
function isSyncLoopEnabled() {
  return loadSyncConfig().transport !== 'local';
}


// 週期性檢查的內容。拉成具名函式,停止與重啟時才好比較與除錯。
function syncLoopTick() {
  if (document.hidden) return;
  runSync();
}


// 啟動(或依目前設定重新評估)同步排程。
// 每次呼叫都是幂等的:已啟動不會重複綁監聽,設定關掉時會把計時器停掉。
function startSyncLoop() {
  if (!isSyncLoopEnabled()) {
    stopSyncLoop();
    return;
  }

  if (!syncListenersBound) {
    syncListenersBound = true;

    // 恢復連線 → 立刻試一次
    window.addEventListener('online', () => {
      updateSyncUI({});
      runSync();
    });
    // 失去連線 → 只更新狀態,不發請求
    window.addEventListener('offline', () => {
      updateSyncUI({});
    });
    // 回到前景 → 有機會就同步(手機切回來是最常見的時機)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) runSync();
    });
  }

  if (!syncLoopTimer) {
    syncLoopTimer = setInterval(syncLoopTick, SYNC_POLL_MS);
  }
}


// 停止週期性檢查。事件監聽刻意不拆:它們是被動的,而且
// online / visibilitychange 進來時 runSync 自己也會判斷設定,
// 留著反而讓「之後又把同步打開」不必重新綁一次。
function stopSyncLoop() {
  if (syncLoopTimer) {
    clearInterval(syncLoopTimer);
    syncLoopTimer = null;
  }
}


// 由 UI 觸發的「立即同步」:重設退避,讓使用者不必等
function requestSyncNow() {
  APP_STATE.retry = { attempts: 0, nextRetryAt: null };
  return runSync({ force: false });
}
