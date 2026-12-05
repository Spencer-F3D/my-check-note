/*
 * 10-utils.js
 *
 * 純工具函式:日期計算、時間格式化、資料正規化、HTML 跳脫與螢幕報讀器播報。
 * 這一層不碰 APP_STATE 的內容,只做輸入 → 輸出的轉換,方便單獨推理。
 */


// ==================== 工具函數 ====================
// 產生隨機字串。優先用 crypto.getRandomValues(瀏覽器與 Node 都有),
// 沒有才退回 Math.random。Math.random 在多分頁同時建立卡片時,
// 若時間戳相同(毫秒解析度),碰撞機率並不為零,而卡片 id 一旦重複,
// 同步合併會把兩張不同的卡片當成同一張處理,後果是資料遺失。
function randomToken(length) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  const cryptoObj = (typeof crypto !== 'undefined') ? crypto : null;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint8Array(length);
    cryptoObj.getRandomValues(buf);
    for (let i = 0; i < length; i++) out += chars[buf[i] % chars.length];
    return out;
  }
  for (let i = 0; i < length; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}

// 同一毫秒內連續呼叫時遞增,避免「時間戳相同 + 隨機」的殘餘碰撞。
let idSequence = 0;

function generateId() {
  idSequence = (idSequence + 1) % 1000;
  const seq = String(idSequence).padStart(3, '0');
  return 'card-' + Date.now() + '-' + seq + randomToken(8);
}


// 以「使用者當地日期」產生 YYYY-MM-DD。
// 不能用 toISOString():那是 UTC 日期,在 UTC+8 的凌晨 0-8 點會算成前一天,
// 導致「今天到期」被誤判為逾期。
function getTodayDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isOverdue(dueDate) {
  if (!dueDate) return false;
  return dueDate < getTodayDate();
}

function isToday(dueDate) {
  if (!dueDate) return false;
  return dueDate === getTodayDate();
}


// 時間戳 → 當地日期 YYYY-MM-DD。同樣不能用 toISOString():
// 匯出 CSV 時把「2026-12-05 07:00 完成」寫成 12-04 會讓使用者以為資料錯了。
function formatLocalDate(timestamp) {
  if (typeof timestamp !== 'number' || !isFinite(timestamp)) return '';
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}


// 把文字中符合搜尋關鍵字的部分包成 <mark>,讓使用者一眼看到「為什麼這張卡片
// 出現在結果裡」。
//
// 兩個地方必須小心:
//   1. 一定要先 escapeHtml 再插 <mark>。反過來做的話,標題裡的 < 會被
//      當成標籤開頭,等於開了注入的門。
//   2. 關鍵字本身也要 escape 再進 RegExp,而且要跳脫正規表示式的特殊字元,
//      否則使用者打「(」會讓整個 render 拋錯、看板變空白。
function highlightMatch(text, query) {
  const source = String(text == null ? '' : text);
  const keyword = String(query == null ? '' : query).trim();
  if (!keyword) return escapeHtml(source);

  const escapedText = escapeHtml(source);
  // 在「已跳脫」的字串上比對,所以關鍵字也要先跳脫,兩邊才對得上
  const escapedKeyword = escapeHtml(keyword);
  const pattern = escapedKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  let regex;
  try {
    regex = new RegExp('(' + pattern + ')', 'gi');
  } catch (e) {
    // 關鍵字本身讓正規表示式壞掉時,寧可不highlight也不要整頁掛掉
    return escapedText;
  }

  return escapedText.replace(regex, '<mark class="match">$1</mark>');
}



// ---------- 學生情境工具 ----------

// 以「本地日期」計算相差天數。今天為 0,明天為 1,逾期為負數。
function daysUntil(dueDate) {
  if (!dueDate) return null;
  const today = new Date(getTodayDate() + 'T00:00:00');
  const target = new Date(dueDate + 'T00:00:00');
  if (isNaN(today.getTime()) || isNaN(target.getTime())) return null;
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}


// 「今天」「明天」「剩 3 天」「已逾期 2 天」
function formatDueRelative(dueDate) {
  const days = daysUntil(dueDate);
  if (days === null) return '';
  if (days < 0) return '已逾期 ' + Math.abs(days) + ' 天';
  if (days === 0) return '今天';
  if (days === 1) return '明天';
  return '剩 ' + days + ' 天';
}


// 以本地日期位移產生 YYYY-MM-DD(範例資料用)
function dateOffset(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

function normalizeType(type) {
  return TASK_TYPES[type] ? type : TYPE_FALLBACK;
}


// 預估時數以「分鐘」儲存,0 代表未估;上限 200 小時避免誤輸入
function normalizeEstimate(value) {
  const num = Number(value);
  if (!isFinite(num) || num <= 0) return 0;
  return Math.min(200 * 60, Math.round(num));
}


// 分鐘 → 「1 小時 30 分」,只在顯示時轉換
function formatMinutes(minutes) {
  const value = normalizeEstimate(minutes);
  if (value <= 0) return '0 分';
  const h = Math.floor(value / 60);
  const m = value % 60;
  if (h && m) return h + ' 小時 ' + m + ' 分';
  if (h) return h + ' 小時';
  return m + ' 分';
}


// 子任務一律正規化:沒有 id 就補一個,沒有標題的丟棄
function normalizeSubtasks(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) return;
    out.push({
      id: (typeof item.id === 'string' && item.id)
        ? item.id
        : 'sub-' + index + '-' + randomToken(6),
      title: title,
      done: item.done === true
    });
  });
  return out;
}


// 「比賽只在已報名後才寫入」這條規則集中在這裡,不散落在各處 UI 判斷。
// 非比賽類型一律視為已報名(此欄位對它們沒有意義)。
function isContestRegistered(card) {
  if (!card || normalizeType(card.type) !== 'contest') return true;
  return card.registered === true;
}

function canAddAsContest(registered) {
  return registered === true;
}

// 跳脫必須「不依賴 DOM」且要含引號:
// 這個函式的輸出既放在文字節點,也放在屬性值(`src/js/60-render.js` 的
// for/id/data-subtask-id/aria-label、`src/js/78-sync-ui.js` 的 data-card-id)。
// textContent→innerHTML 的做法只跳脫 & < >,引號會原樣輸出,一旦插進屬性就能
// 跳出屬性值注入標籤;而子任務標題是可以同步進來的使用者輸入,所以這是實質注入面。
// 順序很重要:& 必須先換,否則後面換出的實體會被再跳脫一次。
const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/[&<>"']/g, ch => HTML_ESCAPE_MAP[ch]);
}


// 更新 <select> 的選項,但只在「選項內容真的變了」時才重建。
//
// 原本每次都 select.innerHTML = '...' 全量重建。重繪是由每一次操作觸發的,
// 所以使用者只要把下拉選單展開著,背景任何一次 render 都會把選單整個換掉
// → 選單強制關閉、鍵盤焦點掉回 select、捲動位置歸零。
// 選項沒變時只調整 value,不動 DOM 子節點,展開狀態就能保住。
//
// options: [{ value, label }],第一個通常就是「全部」。
function syncSelectOptions(select, options, selectedValue) {
  if (!select) return;
  const current = select.options;
  let same = current.length === options.length;
  if (same) {
    for (let i = 0; i < options.length; i++) {
      if (current[i].value !== options[i].value ||
          current[i].textContent !== options[i].label) {
        same = false;
        break;
      }
    }
  }

  if (!same) {
    // 先卸掉再組:用 DocumentFragment 一次換上,避免逐個 append 造成多次重排
    const frag = document.createDocumentFragment();
    options.forEach(opt => {
      const option = document.createElement('option');
      option.value = opt.value;
      option.textContent = opt.label;
      frag.appendChild(option);
    });
    select.innerHTML = '';
    select.appendChild(frag);
  }

  // 值可能因為篩選被清除而失效(pruneStaleFilters),退回第一個選項
  const wanted = String(selectedValue == null ? '' : selectedValue);
  const exists = options.some(opt => opt.value === wanted);
  select.value = exists ? wanted : '';
}


// 螢幕報讀器播報(操作結果不應只有視覺回饋)
function announce(message) {
  const region = document.getElementById('liveRegion');
  if (!region) return;

  region.textContent = '';
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => {
    region.textContent = message;
  }, 30);
}
