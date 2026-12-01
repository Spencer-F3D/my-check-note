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
      syncClock: APP_STATE.syncClock || 0
    }
  };
}


// 檔名帶日期,讓使用者一眼知道是哪一天的備份
function buildBackupFileName() {
  const now = new Date();
  const stamp = now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') + '-' +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0');
  return 'my-check-note-' + stamp + '.json';
}


function handleExport() {
  try {
    const json = JSON.stringify(buildBackupPayload(), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = buildBackupFileName();
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // 立即釋放,否則 Blob 會一直佔著記憶體
    setTimeout(() => URL.revokeObjectURL(url), 0);

    announce('已匯出 ' + APP_STATE.cards.length + ' 張卡片');
  } catch (e) {
    console.error('匯出失敗:', e);
    announce('匯出失敗:' + e.message);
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
    tombstones: Array.isArray(data.tombstones) ? data.tombstones : []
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
    if (Array.isArray(backup.tombstones) && backup.tombstones.length > 0) {
      APP_STATE.tombstones = backup.tombstones;
    }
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
