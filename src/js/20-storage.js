/*
 * 20-storage.js
 *
 * localStorage 讀寫、舊資料遷移、範例資料。
 *
 * 存檔用 schema v3(加入同步所需的 rev / tombstones / syncClock 等)。
 * v2 的資料一定讀得進來:v3 的欄位都有安全的預設值,舊卡片補上
 * rev=1、deleted 不寫入(墓碑獨立存放),所以升級不會丟任何一張卡。
 */

let migratedCount = 0;

let skippedUnregisteredCount = 0;

// 載入時被判定為壞資料而跳過的卡片數。這些卡片不會消失,原始內容
// 備份在 STORAGE_KEY + '-invalid-backup',啟動時會提示使用者。
let skippedInvalidCount = 0;

// schema 版本。改動卡片/狀態結構時務必 +1,並在 loadState 加上遷移。
const SCHEMA_VERSION = 3;


// 儲存失敗的提示只在「第一次」跳出來,而且改成不阻擋操作的橫幅。
//
// 原本每次寫入失敗都 alert(),而容量已滿時「每一次操作」都會寫入失敗 →
// 使用者被連續彈窗追打,而且 alert 是阻塞的,連想按「匯出備份」自救都做不到
// (彈窗期間整個頁面凍結,只能按確定,下一次操作又再彈一次)。
// 現在改成:狀態列上方出現一條可關閉的提示,並提供「立即匯出」的出路。
let storageFailureNotified = false;

function syncStorageFailureBanner(message) {
  const el = document.getElementById('storageAlert');
  if (!el) return;
  const textEl = document.getElementById('storageAlertText');

  if (!message) {
    el.hidden = true;
    return;
  }

  if (textEl) textEl.textContent = message;
  el.hidden = false;
}

function notifyStorageFailure(e) {
  console.error('儲存失敗:', e);

  // 容量爆掉是最常見的原因(ExpoQuotaExceeded / QuotaExceededError),
  // 這個情況有明確的自救動作可以講,其他錯誤就只報事實。
  const name = e && e.name ? String(e.name) : '';
  const isQuota = name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    (e && e.code === 22);

  const message = isQuota
    ? '瀏覽器儲存空間已滿,最新變更沒有存檔。請先「匯出備份」,再清掉其他網站的資料或改用匯入還原。'
    : '資料沒有存檔成功(' + (e && e.message ? e.message : '未知原因') +
      ')。請先「匯出備份」以免遺失。';

  syncStorageFailureBanner(message);

  // 只播報一次,避免每次操作都打斷螢幕報讀器
  if (!storageFailureNotified) {
    storageFailureNotified = true;
    announce('儲存失敗:變更沒有存到這台裝置,請先匯出備份');
  }
}

// 寫入成功就把提示收掉:使用者清出空間或匯出後,不該還掛著紅色橫幅。
function clearStorageFailure() {
  if (!storageFailureNotified) return;
  storageFailureNotified = false;
  syncStorageFailureBanner('');
}


function saveState() {
  try {
    const data = {
      cards: APP_STATE.cards,
      wipLimit: APP_STATE.wipLimit,
      // 標記看板已完成初始化:即使之後清空成 0 張,重新整理也不該再塞回範例資料
      initialized: true,
      version: SCHEMA_VERSION,
      // 完成卡片的保留天數(0 = 不自動清除)。這是本機偏好,不進同步快照,
      // 跟 wipLimit 一樣由使用者自己在每台裝置決定。
      retentionDays: APP_STATE.retentionDays,

      // ---- v3:同步用 ----
      // 這些必須一起存,否則重新整理後「哪些還沒同步」就忘了
      tombstones: APP_STATE.tombstones || [],
      syncClock: APP_STATE.syncClock || 0,
      deviceId: APP_STATE.deviceId || '',
      lastSyncAt: APP_STATE.lastSyncAt || null,
      syncBase: APP_STATE.syncBase || null,
      pending: APP_STATE.pending || [],
      conflicts: APP_STATE.conflicts || [],
      syncError: APP_STATE.syncError || null,
      retry: APP_STATE.retry || { attempts: 0, nextRetryAt: null }
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    clearStorageFailure();
  } catch (e) {
    notifyStorageFailure(e);
  }
}

function loadState() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    console.error('讀取資料失敗:', e);
    alert('無法存取瀏覽器儲存空間: ' + e.message + '\n\n本次變更將不會被保存');
    return false;
  }

  // 從未存過任何資料 → 交由呼叫端載入範例資料
  if (raw === null) {
    return false;
  }

  try {
    const parsed = JSON.parse(raw);

    // 驗證資料格式
    if (!parsed || !Array.isArray(parsed.cards)) {
      throw new Error('cards 欄位格式錯誤(應為陣列)');
    }

    // 逐張驗證,並就地補齊缺漏的可選欄位
    const unregisteredContests = [];
    // 壞掉的卡片單獨挑出來,不讓它毀掉整個看板。
    // 原本的做法是直接 throw,一張卡片壞掉就等於全部資料都讀不進來,
    // 使用者看到的是「載入失敗 → 換成範例資料」,等於整本筆記本消失。
    // 現在改成:壞卡跳過並備份,其餘正常載入。
    const invalidCards = [];
    parsed.cards.forEach((card, index) => {
      if (!card || typeof card !== 'object') {
        invalidCards.push({ index: index, reason: '不是物件', card: card });
        return;
      }
      if (!card.id || !card.title || !card.status) {
        invalidCards.push({ index: index, reason: '缺少 id/title/status', card: card });
        return;
      }
      if (!Array.isArray(card.tags)) {
        card.tags = [];
      }
      if (typeof card.notes !== 'string') {
        card.notes = '';
      }
      if (typeof card.dueDate !== 'string') {
        card.dueDate = '';
      }
      if (['high', 'medium', 'low'].indexOf(card.priority) === -1) {
        card.priority = 'medium';
      }

      // ---- 學生情境欄位(AC-14 ~ AC-20) ----
      card.type = normalizeType(card.type);
      if (typeof card.subject !== 'string') {
        card.subject = '';
      }
      card.estimateMin = normalizeEstimate(card.estimateMin);
      // 舊資料沒有報名欄位時:比賽卡片一律視為已報名(否則會被當成違規資料剔除),
      // 其他類型沒有意義,固定 false。
      if (typeof card.registered !== 'boolean') {
        card.registered = card.type === 'contest';
      }
      card.subtasks = normalizeSubtasks(card.subtasks);

      // 舊版四欄的 'review' 狀態遷移到 'todo'
      if (LEGACY_STATUS_MAP[card.status]) {
        card.status = LEGACY_STATUS_MAP[card.status];
        migratedCount++;
      }
      if (STATUS_ORDER.indexOf(card.status) === -1) {
        invalidCards.push({
          index: index,
          reason: '狀態「' + card.status + '」無法辨識',
          card: card
        });
        return;
      }

      // 完成時間:舊資料沒有這個欄位時,以 updatedAt 回填。
      // 若直接補成「現在」,所有既有的完成卡片都會被當成剛完成而躲過清除;
      // 若補成 0,又會一載入就全部被刪掉。用 updatedAt 最接近事實。
      if (card.status === 'done') {
        if (typeof card.completedAt !== 'number') {
          card.completedAt =
            typeof card.updatedAt === 'number' ? card.updatedAt : Date.now();
        }
      } else {
        card.completedAt = null;
      }

      // ---- 同步欄位(schema v3) ----
      // 舊卡片沒有 rev 就當成 1(它至少被建立過一次)。
      if (typeof card.rev !== 'number' || card.rev < 1) {
        card.rev = 1;
      }
      if (typeof card.updatedAt !== 'number') {
        card.updatedAt = Date.now();
      }
      if (typeof card.updatedBy !== 'string') {
        card.updatedBy = '';
      }
      // 舊卡片的 updatedAt 是「最後一次編輯」,拿它當基準點是合理的近似
      if (typeof card.createdAt !== 'number') {
        card.createdAt = card.updatedAt;
      }

      // 欄位內手動排序(v1.3.0 新增)。舊資料沒有 order,用 createdAt 當基準,
      // 這樣升級後的順序與升級前「看起來一樣」,不會一開就大風吹。
      if (typeof card.order !== 'number' || !isFinite(card.order)) {
        card.order = card.createdAt;
      }

      if (!isContestRegistered(card)) {
        unregisteredContests.push(card);
      }
    });

    // 剔除壞掉的卡片,原始內容另存備份
    if (invalidCards.length > 0) {
      const badSet = invalidCards.map(item => item.index);
      parsed.cards = parsed.cards.filter((_, i) => badSet.indexOf(i) === -1);
      skippedInvalidCount = invalidCards.length;
      try {
        localStorage.setItem(
          STORAGE_KEY + '-invalid-backup',
          JSON.stringify(invalidCards)
        );
      } catch (_) { /* 備份失敗不影響主流程 */ }
    }

    // 剔除未報名的比賽卡片;原始資料另存備份,不靜默刪掉使用者的內容
    if (unregisteredContests.length > 0) {
      parsed.cards = parsed.cards.filter(card => unregisteredContests.indexOf(card) === -1);
      skippedUnregisteredCount = unregisteredContests.length;
      try {
        localStorage.setItem(
          STORAGE_KEY + '-skipped-unregistered',
          JSON.stringify(unregisteredContests)
        );
      } catch (_) { /* 備份失敗不影響主流程 */ }
    }

    APP_STATE.cards = parsed.cards;
    APP_STATE.wipLimit = (typeof parsed.wipLimit === 'number' && parsed.wipLimit > 0)
      ? parsed.wipLimit
      : 3;

    // 保留期落在合法選項之外(舊資料沒這個欄位、或使用者手改壞)時退回預設值,
    // 不要讓一個奇怪的數字決定卡片會被留多久。
    APP_STATE.retentionDays =
      (typeof parsed.retentionDays === 'number' &&
        RETENTION_OPTIONS.indexOf(parsed.retentionDays) !== -1)
        ? parsed.retentionDays
        : RETENTION_DONE_DAYS;

    // ---- 同步狀態還原 ----
    // 任何一項壞掉都退回安全預設,不讓整個看板因為同步欄位而開不起來。
    APP_STATE.tombstones = Array.isArray(parsed.tombstones)
      ? parsed.tombstones.filter(t => t && typeof t.id === 'string')
      : [];
    APP_STATE.syncClock = typeof parsed.syncClock === 'number' ? parsed.syncClock : 0;
    APP_STATE.deviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId : '';
    APP_STATE.lastSyncAt = typeof parsed.lastSyncAt === 'number' ? parsed.lastSyncAt : null;
    APP_STATE.syncBase = (parsed.syncBase && typeof parsed.syncBase === 'object')
      ? parsed.syncBase
      : null;
    APP_STATE.pending = Array.isArray(parsed.pending) ? parsed.pending : [];
    APP_STATE.conflicts = Array.isArray(parsed.conflicts) ? parsed.conflicts : [];
    APP_STATE.syncError = typeof parsed.syncError === 'string' ? parsed.syncError : null;
    APP_STATE.retry = (parsed.retry && typeof parsed.retry === 'object')
      ? {
        attempts: typeof parsed.retry.attempts === 'number' ? parsed.retry.attempts : 0,
        nextRetryAt: typeof parsed.retry.nextRetryAt === 'number' ? parsed.retry.nextRetryAt : null
      }
      : { attempts: 0, nextRetryAt: null };

    // 已經有墓碑的 id 不該同時是活的卡片(雙重保險)
    if (APP_STATE.tombstones.length > 0) {
      const deadIds = APP_STATE.tombstones.map(t => t.id);
      APP_STATE.cards = APP_STATE.cards.filter(card => deadIds.indexOf(card.id) === -1);
    }

    return true;

  } catch (e) {
    console.error('讀取資料失敗:', e);
    // 保留壞資料,避免使用者一按確認就永久遺失
    try {
      localStorage.setItem(STORAGE_KEY + '-corrupt-backup', raw);
    } catch (_) { /* 備份失敗不影響主流程 */ }
    alert('讀取儲存資料時發生錯誤: ' + e.message +
          '\n\n原始資料已備份,將載入範例資料。');
    return false;
  }
}


function loadExampleData() {
  // 範例資料就是學生真正會遇到的事:四類事項各至少一張,
  // 報告與比賽帶分階段子任務,並且都有預估時數。
  APP_STATE.cards = [
    {
      id: generateId(),
      title: '數學測驗溫習(第 5 章)',
      dueDate: dateOffset(2),
      priority: 'high',
      tags: ['測驗', '溫習'],
      notes: '先重做課本例題,再複習錯題本',
      type: 'exam',
      subject: '數學',
      estimateMin: 90,
      registered: false,
      subtasks: [
        { id: 'sub-exam-1', title: '重做課本第 5 章例題', done: false },
        { id: 'sub-exam-2', title: '複習錯題本', done: false },
        { id: 'sub-exam-3', title: '做一份模擬卷', done: false }
      ],
      status: 'todo',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      // 範例卡片也要有同步欄位,否則第一次同步會被誤判成「全部都是新的」
      rev: 1,
      updatedBy: ''
    },
    {
      id: generateId(),
      title: '校際編程比賽決賽(提交作品)',
      dueDate: dateOffset(10),
      priority: 'high',
      tags: ['比賽'],
      notes: '已報名,決賽當天要提交可執行的成品',
      type: 'contest',
      subject: '電腦',
      estimateMin: 240,
      // 範例中的比賽一律是「已報名」,才符合寫入看板的規則
      registered: true,
      subtasks: [
        { id: 'sub-contest-1', title: '完成題目練習', done: true },
        { id: 'sub-contest-2', title: '整理程式碼與說明文件', done: false },
        { id: 'sub-contest-3', title: '準備當天演示', done: false }
      ],
      status: 'inProgress',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      // 範例卡片也要有同步欄位,否則第一次同步會被誤判成「全部都是新的」
      rev: 1,
      updatedBy: ''
    },
    {
      id: generateId(),
      title: '通識科專題報告',
      dueDate: dateOffset(5),
      priority: 'medium',
      tags: ['報告'],
      notes: '主題:城市固體廢物處理',
      type: 'report',
      subject: '通識',
      estimateMin: 300,
      registered: false,
      subtasks: [
        { id: 'sub-report-1', title: '找資料與整理來源', done: true },
        { id: 'sub-report-2', title: '寫出大綱', done: true },
        { id: 'sub-report-3', title: '完成初稿', done: false },
        { id: 'sub-report-4', title: '校對與排版', done: false }
      ],
      status: 'inProgress',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      // 範例卡片也要有同步欄位,否則第一次同步會被誤判成「全部都是新的」
      rev: 1,
      updatedBy: ''
    },
    {
      id: generateId(),
      title: '英文作文初稿',
      dueDate: getTodayDate(),
      priority: 'medium',
      tags: ['功課'],
      notes: '題目:My Future Career,至少 300 字',
      type: 'homework',
      subject: '英文',
      estimateMin: 45,
      registered: false,
      subtasks: [],
      status: 'todo',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      // 範例卡片也要有同步欄位,否則第一次同步會被誤判成「全部都是新的」
      rev: 1,
      updatedBy: ''
    },
    {
      id: generateId(),
      title: '物理習題 4.2',
      dueDate: dateOffset(1),
      priority: 'low',
      tags: ['功課'],
      notes: '',
      type: 'homework',
      subject: '物理',
      estimateMin: 40,
      registered: false,
      subtasks: [],
      status: 'done',
      // 剛好在保留期內:顯示「剩 N 天後自動清除」,讓使用者一眼看到這個機制
      completedAt: Date.now() - 2 * 86400000,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      // 範例卡片也要有同步欄位,否則第一次同步會被誤判成「全部都是新的」
      rev: 1,
      updatedBy: ''
    }
  ];
  saveState();
}
