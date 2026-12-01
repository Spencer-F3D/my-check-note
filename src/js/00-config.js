/*
 * 00-config.js
 *
 * 版本號、全域狀態容器、所有常數與對照表。載入順序第一:其他檔案會直接讀取這些常數。
 */

// 版本號的單一來源。index.html 頁尾、README.md 與 git tag 必須與此一致,
// 由 Gate 18 交叉比對;改版時只要改這一行,再同步文件與 tag。
const APP_VERSION = '1.2.1';


// ==================== 狀態管理 ====================
const APP_STATE = {
  cards: [],
  wipLimit: 3,
  history: [],
  currentHistoryIndex: -1,
  filters: {
    search: '',
    priority: '',
    tag: '',
    type: ''
  },
  selectedCardId: null,

  // ==================== 同步(schema v3) ====================
  // 墓碑:已刪除的 id。沒有它,別台裝置下次同步會用舊資料把卡片復活。
  tombstones: [],
  // 本機單調遞增的變更計數。只用來判斷「有沒有還沒推出去的變更」。
  syncClock: 0,
  // 這台裝置的隨機 id,標記 updatedBy
  deviceId: '',
  // 上次成功同步的時間,也是三方合併的基準點
  lastSyncAt: null,
  // 上次同步時每個 id 的 {rev, updatedAt},用來判斷「誰真的改過」
  syncBase: null,
  // 待同步的卡片 id(含墓碑)
  pending: [],
  // 未解決的衝突,等使用者決定
  conflicts: [],
  // 最近一次同步失敗的原因
  syncError: null,
  // 退避狀態
  retry: { attempts: 0, nextRetryAt: null }
};

const STATUS_ORDER = ['todo', 'inProgress', 'done'];

const STORAGE_KEY = 'weeklyTaskBoard';

const MAX_HISTORY = 10;

// 歷史保存的狀態數量上限:可回溯步數 = MAX_HISTORY
const HISTORY_CAPACITY = MAX_HISTORY + 1;

const STATUS_LABELS = { todo: '待辦', inProgress: '進行中', done: '完成' };

const PRIORITY_LABELS = { high: '高', medium: '中', low: '低' };


// 學生情境的五種事項類型。徽章同時輸出圖示與文字,不單靠顏色辨識。
const TASK_TYPES = {
  exam: { label: '測驗溫習', icon: '📝' },
  contest: { label: '比賽', icon: '🏆' },
  report: { label: '報告', icon: '📄' },
  homework: { label: '功課', icon: '✏️' },
  other: { label: '其他', icon: '📌' }
};

const TYPE_ORDER = ['exam', 'contest', 'report', 'homework', 'other'];

const TYPE_FALLBACK = 'other';

// 批量新增一次最多幾項:避免誤貼整份文件
const MAX_BULK_LINES = 50;

// 本週負荷的統計視窗(天數)與「偏重」門檻(分鐘)
const WORKLOAD_WEEK_DAYS = 7;

const WORKLOAD_WARN_MIN = 20 * 60;

const FOCUS_LIMIT = 3;


// 完成卡片保留期:進入「完成」滿 15 天後自動移除
const RETENTION_DONE_DAYS = 15;

const RETENTION_DONE_MS = RETENTION_DONE_DAYS * 86400000;

// 頁面長時間開啟時,每分鐘檢查一次是否有卡片到期
const PURGE_INTERVAL_MS = 60 * 1000;


// 舊版四欄看板曾使用 'review'(待確認)狀態。該欄已移除,
// 載入時把這類卡片併回「待辦」,避免卡片憑空消失。
const LEGACY_STATUS_MAP = { review: 'todo' };
