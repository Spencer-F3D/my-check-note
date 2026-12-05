/*
 * 86-backup.js
 *
 * 匯出 / 匯入 JSON。
 *
 * 為什麼離線優先的專案一定要有這個:使用者的資料只存在「這個瀏覽器的
 * localStorage」時,清快取、換瀏覽器、換手機都會直接消失。同步需要帳號,
 * 匯出不需要 —— 它是最後一道防線,也是「我隨時可以帶走我的資料」的承諾。
 *
 * 匯出的格式刻意就是存檔格式(加幾個說明欄位),所以匯入時走的是
 * 同一條驗證路徑,不必維護兩套解析邏輯。
 */

const BACKUP_FORMAT = 'my-check-note-backup';
const BACKUP_VERSION = 1;


// 產生要下載的 JSON 字串
function buildBackupPayload() {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_VERSION,
    appVersion: typeof APP_VERSION === 'string' ? APP_VERSION : '',
    exportedAt: new Date().toISOString(),
    cardCount: APP_STATE.cards.length,
    data: {
      cards: APP_STATE.cards,
      wipLimit: APP_STATE.wipLimit,
      version: SCHEMA_VERSION,
      tombstones: APP_STATE.tombstones || [],
      syncClock: APP_STATE.syncClock || 0,
      // 同步狀態也要一起帶走,否則「匯出 → 換手機 → 匯入 → 同步」
      // 會失去基準點:syncBase 是 null,每一張卡片在合併時都被視為
      // 「基準裡沒有 = 新出現」,遠端那份舊資料就有機會把剛匯入的內容蓋掉。
      lastSyncAt: APP_STATE.lastSyncAt,
      syncBase: APP_STATE.syncBase || null,
      pending: APP_STATE.pending || [],
      conflicts: APP_STATE.conflicts || [],
      // 純參考用。匯入時不會採用(身分必須留在本機),但留著可以讓
      // 使用者在檔案裡看出「這份備份是哪台裝置匯出的」。
      deviceId: APP_STATE.deviceId || ''
    }
  };
}


// 共用的下載流程。三種匯出格式都走這裡,避免各寫一次 a.click()。
function downloadText(text, fileName, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // 立即釋放,否則 Blob 會一直佔著記憶體
  setTimeout(() => URL.revokeObjectURL(url), 0);
}


// 檔名主體:帶日期時間,讓使用者一眼知道是哪一天的備份
function buildFileStamp() {
  const now = new Date();
  return now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') + '-' +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0');
}


function handleExport() {
  try {
    const json = JSON.stringify(buildBackupPayload(), null, 2);
    downloadText(json, 'my-check-note-' + buildFileStamp() + '.json', 'application/json');
    announce('已匯出 ' + APP_STATE.cards.length + ' 張卡片');
  } catch (e) {
    console.error('匯出失敗:', e);
    announce('匯出失敗:' + e.message);
  }
}


// ==================== CSV / Markdown ====================
// 為什麼要有這兩種:JSON 是「完整備份」,只有本程式讀得懂。
// 要交作業清單給老師、貼進群組、或丟進 Excel 排時間時,
// 使用者需要的是能直接被其他工具打開的格式。
// 這兩種是「給人看的匯出」,不保證能還原——所以要跟 JSON 分開講清楚。

function csvCell(value) {
  const text = value == null ? '' : String(value);
  // 開頭的 = + - @ 會被 Excel 當成公式執行。卡片標題是使用者輸入的,
  // 不處理就等於讓一個標題變成試算表公式。前面補一個單引號是最通行的做法。
  const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
  // 含逗號、引號、換行時必須用引號包起來,內部引號加倍
  if (/[",\r\n']/.test(safe)) {
    return '"' + safe.replace(/"/g, '""') + '"';
  }
  return safe;
}


function buildCsvText() {
  const header = [
    '狀態', '類型', '標題', '科目', '優先順序', '截止日期',
    '預估時數', '標籤', '子任務完成數', '子任務總數', '建立時間', '完成時間'
  ];

  const rows = APP_STATE.cards.map(card => {
    const subtasks = Array.isArray(card.subtasks) ? card.subtasks : [];
    return [
      STATUS_LABELS[card.status] || card.status,
      (TASK_TYPES[card.type] || TASK_TYPES[TYPE_FALLBACK]).label,
      card.title,
      card.subject || '',
      PRIORITY_LABELS[card.priority] || '',
      card.dueDate || '',
      card.estimateMin > 0 ? formatMinutes(card.estimateMin) : '',
      (card.tags || []).join(' '),
      subtasks.filter(s => s && s.done).length,
      subtasks.length,
      formatLocalDate(card.createdAt),
      formatLocalDate(card.completedAt)
    ].map(csvCell).join(',');
  });

  // BOM 是必要的:Excel 沒有它會把中文讀成亂碼,
  // 而「匯出的 CSV 打開全是亂碼」是使用者最常回報的問題。
  return '\ufeff' + [header.map(csvCell).join(',')].concat(rows).join('\r\n');
}


function buildMarkdownText() {
  const lines = [];
  lines.push('# 學生任務看板');
  lines.push('');
  lines.push('匯出時間:' + new Date().toLocaleString('zh-TW'));
  lines.push('共 ' + APP_STATE.cards.length + ' 張卡片');
  lines.push('');

  STATUS_ORDER.forEach(status => {
    const cards = APP_STATE.cards.filter(card => card.status === status);
    if (cards.length === 0) return;

    lines.push('## ' + STATUS_LABELS[status] + '(' + cards.length + ')');
    lines.push('');

    cards.forEach(card => {
      // 標題用清單項目,- [x] / - [ ] 讓完成狀態在 Markdown 預覽裡就看得出來
      const box = status === 'done' ? 'x' : ' ';
      const typeLabel = (TASK_TYPES[card.type] || TASK_TYPES[TYPE_FALLBACK]).label;
      const meta = [typeLabel];
      if (card.subject) meta.push(card.subject);
      if (card.dueDate) meta.push('截止 ' + card.dueDate);
      if (card.priority === 'high') meta.push('高優先');
      if (card.estimateMin > 0) meta.push('預估 ' + formatMinutes(card.estimateMin));

      lines.push('- [' + box + '] **' + card.title + '** — ' + meta.join(' · '));

      const subtasks = Array.isArray(card.subtasks) ? card.subtasks : [];
      subtasks.forEach(sub => {
        lines.push('  - [' + (sub.done ? 'x' : ' ') + '] ' + sub.title);
      });

      if (card.notes) {
        // 多行備註要縮排,否則第二行之後會跳出清單結構
        card.notes.split(/\r?\n/).forEach(line => {
          lines.push('  > ' + line);
        });
      }
    });

    lines.push('');
  });

  return lines.join('\n');
}


function handleExportCsv() {
  try {
    downloadText(buildCsvText(), 'my-check-note-' + buildFileStamp() + '.csv',
      'text/csv;charset=utf-8');
    announce('已匯出 CSV(' + APP_STATE.cards.length + ' 張卡片)');
  } catch (e) {
    console.error('CSV 匯出失敗:', e);
    announce('CSV 匯出失敗:' + e.message);
  }
}


function handleExportMarkdown() {
  try {
    downloadText(buildMarkdownText(), 'my-check-note-' + buildFileStamp() + '.md',
      'text/markdown;charset=utf-8');
    announce('已匯出 Markdown(' + APP_STATE.cards.length + ' 張卡片)');
  } catch (e) {
    console.error('Markdown 匯出失敗:', e);
    announce('Markdown 匯出失敗:' + e.message);
  }
}


// 解析並驗證備份檔。回傳 { ok, cards, wipLimit, error }
// 純函式:不碰 DOM,方便測試直接餵壞資料。
function parseBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: '這不是有效的 JSON 檔' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '檔案內容不是物件' };
  }

  // 兩種都接受:本程式匯出的(帶 data 包裝)與直接是存檔格式的
  const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;

  if (!Array.isArray(data.cards)) {
    return { ok: false, error: '檔案裡找不到卡片陣列(cards)' };
  }

  // 逐張檢查最基本的三個欄位;細節補齊交給 loadState 的同一套邏輯
  for (let i = 0; i < data.cards.length; i++) {
    const card = data.cards[i];
    if (!card || typeof card !== 'object') {
      return { ok: false, error: '第 ' + (i + 1) + ' 張卡片不是物件' };
    }
    if (!card.id || !card.title || !card.status) {
      return { ok: false, error: '第 ' + (i + 1) + ' 張卡片缺少 id/title/status' };
    }
  }

  return {
    ok: true,
    cards: data.cards,
    wipLimit: typeof data.wipLimit === 'number' && data.wipLimit > 0 ? data.wipLimit : 3,
    tombstones: Array.isArray(data.tombstones) ? data.tombstones : [],
    // 舊版備份檔沒有這些欄位,一律給安全預設:
    // syncBase = null 代表「沒有基準」,合併時會走保守路線(全部視為變更)。
    lastSyncAt: typeof data.lastSyncAt === 'number' ? data.lastSyncAt : null,
    syncBase: (data.syncBase && typeof data.syncBase === 'object') ? data.syncBase : null,
    pending: Array.isArray(data.pending) ? data.pending : [],
    conflicts: Array.isArray(data.conflicts) ? data.conflicts : [],
    syncClock: typeof data.syncClock === 'number' ? data.syncClock : 0
  };
}


// 把解析好的備份套進目前狀態。走 commitChange 所以可以復原 ——
// 誤匯入覆蓋掉現有資料時,使用者還救得回來。
function applyBackup(backup) {
  if (!backup || !backup.ok) return false;

  commitChange(() => {
    APP_STATE.cards = backup.cards;
    APP_STATE.wipLimit = backup.wipLimit;

    // 匯入的資料可能帶著別的裝置的墓碑;保留它們,
    // 否則那些「已經刪掉的卡片」會在下次同步被復活。
    //
    // 這裡刻意「無條件覆蓋」而不是只在 length > 0 時才覆蓋:
    // 備份檔的 tombstones 是空陣列,代表「匯出當下沒有任何刪除紀錄」,
    // 那是一個有效的事實,必須套用。只看長度的寫法會讓本機殘留的舊墓碑
    // 活下來,下次同步就會把遠端「已經被刪掉、但本機還記著」的卡片
    // 當成新資料又推回去。
    if (Array.isArray(backup.tombstones)) {
      APP_STATE.tombstones = backup.tombstones;
    }

    // 同步中繼資料一併還原,讓匯入後的狀態與匯出當下一致
    APP_STATE.syncClock = backup.syncClock || 0;
    APP_STATE.syncBase = backup.syncBase;
    APP_STATE.lastSyncAt = backup.lastSyncAt;
    APP_STATE.pending = Array.isArray(backup.pending) ? backup.pending : [];
    APP_STATE.conflicts = Array.isArray(backup.conflicts) ? backup.conflicts : [];
    // 匯入的殘留退避狀態不該延續,重新開始計算
    APP_STATE.retry = { attempts: 0, nextRetryAt: null };
    APP_STATE.syncError = null;

    // deviceId 刻意不覆蓋:那是「這台裝置」的身分。如果匯入時把別台
    // 裝置的 id 一起吃進來,兩台裝置會用同一個身分寫入,updatedBy
    // 的決勝鍵就失去意義,衝突判定也會跟著錯。
  });

  announce('已匯入 ' + backup.cards.length + ' 張卡片,可按復原回到匯入前');
  return true;
}


function handleImportFile(file) {
  if (!file) return;

  // 10 MB 已經遠超這個 App 的合理資料量,擋掉明顯錯誤的檔案
  if (file.size > 10 * 1024 * 1024) {
    announce('檔案太大,上限 10 MB');
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const backup = parseBackup(String(reader.result || ''));
    if (!backup.ok) {
      announce('匯入失敗:' + backup.error);
      return;
    }
    if (backup.cards.length === 0) {
      announce('這個備份檔沒有任何卡片');
      return;
    }
    const confirmed = window.confirm(
      '要用這份備份取代目前的 ' + APP_STATE.cards.length + ' 張卡片嗎?\n\n' +
      '備份檔內有 ' + backup.cards.length + ' 張卡片。\n' +
      '(匯入後仍可按「復原」回到匯入前)'
    );
    if (!confirmed) return;
    applyBackup(backup);
  };
  reader.onerror = () => announce('讀取檔案失敗');
  reader.readAsText(file);
}
