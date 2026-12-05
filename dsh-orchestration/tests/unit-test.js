/*
 * unit-test.js
 *
 * 純函式的單元測試:不開瀏覽器、不碰 localStorage,用 vm 把模組載進來直接餵資料。
 *
 * 為什麼要另開一支而不是全部塞進 behaviour-test:
 *   behaviour-test 需要真實 Chromium(CDP),在沙箱、CI、或沒有圖形環境的機器上
 *   會直接 spawn EPERM 而無法執行。但這些函式(跳脫、日期、保留期、CSV、狀態文案)
 *   的正確性其實完全不需要瀏覽器就能證明,而且它們正是最容易在重構時默默壞掉的
 *   地方 —— 壞掉的後果是 XSS、資料誤刪或狀態顯示錯誤,不是畫面歪掉而已。
 *
 * 所以這裡的定位是「最快、最可靠、任何環境都能跑」的那一層。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const results = [];

function check(name, ok, detail) {
  results.push({ name: name, ok: Boolean(ok), detail: detail });
  const mark = ok ? 'PASS' : 'FAIL';
  const extra = detail === undefined ? '' : '  ' + JSON.stringify(detail);
  console.log(mark + '  ' + name + extra);
}


// ==================== 建立測試沙箱 ====================
// 只載入「純邏輯」的模組。刻意不載 60-render / 70-board-events / 90-bootstrap,
// 這三支一載入就會碰到 DOM。
function loadSandbox() {
  const sandbox = {
    console: console,
    Date: Date,
    Math: Math,
    JSON: JSON,
    Object: Object,
    Array: Array,
    String: String,
    Number: Number,
    Boolean: Boolean,
    isFinite: isFinite,
    isNaN: isNaN,
    RegExp: RegExp,
    Error: Error,
    Promise: Promise,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    // 沒有 document 也要能載入:這些模組只在函式體內用 document,
    // 只要測試不呼叫那幾個函式就不會被碰到。
    document: { getElementById: function () { return null; } },
    localStorage: {
      _data: {},
      getItem: function (k) { return this._data[k] === undefined ? null : this._data[k]; },
      setItem: function (k, v) { this._data[k] = String(v); },
      removeItem: function (k) { delete this._data[k]; }
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  // 載入順序必須與 index.html 一致:後面的檔案會直接引用前面的常數。
  ['00-config.js', '10-utils.js', '20-storage.js', '40-cards.js',
   '68-retention.js', '78-sync-ui.js', '86-backup.js'].forEach(file => {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'js', file), 'utf8');
    vm.runInContext(src, sandbox, { filename: file });
  });

  // 讓待測函式可以被 JS 端呼叫。函式宣告會掛在 global 上,
  // 但 const(例如 STORAGE_KEY)不會,所以另外用 runInContext 取出來。
  sandbox.__api = vm.runInContext(
    '({' +
    'escapeHtml: escapeHtml,' +
    'highlightMatch: highlightMatch,' +
    'formatLocalDate: formatLocalDate,' +
    'formatMinutes: formatMinutes,' +
    'normalizeEstimate: normalizeEstimate,' +
    'daysUntil: daysUntil,' +
    'formatDueRelative: formatDueRelative,' +
    'dateOffset: dateOffset,' +
    'normalizeType: normalizeType,' +
    'isContestRegistered: isContestRegistered,' +
    'getRetentionDays: getRetentionDays,' +
    'getRetentionMs: getRetentionMs,' +
    'setRetentionDays: setRetentionDays,' +
    'formatRetentionOption: formatRetentionOption,' +
    'getExpiredDoneCards: getExpiredDoneCards,' +
    'formatRetention: formatRetention,' +
    'csvCell: csvCell,' +
    'buildCsvText: buildCsvText,' +
    'buildMarkdownText: buildMarkdownText,' +
    'buildBackupPayload: buildBackupPayload,' +
    'parseBackup: parseBackup,' +
    'applyBackup: applyBackup,' +
    'computeSyncStatusView: computeSyncStatusView,' +
    'formatSyncTime: formatSyncTime,' +
    'getCardOrder: getCardOrder,' +
    'compareCardOrder: compareCardOrder,' +
    'nextCardOrder: nextCardOrder,' +
    'placeCardInColumn: placeCardInColumn,' +
    'columnCardIds: columnCardIds,' +
    'generateId: generateId,' +
    'APP_STATE: APP_STATE,' +
    'RETENTION_OPTIONS: RETENTION_OPTIONS,' +
    'RETENTION_DONE_DAYS: RETENTION_DONE_DAYS,' +
    'STORAGE_KEY: STORAGE_KEY' +
    '})',
    sandbox
  );

  // 匯入/保留期會呼叫這些 App 層函式,這裡給記錄用的最小實作。
  sandbox.commitChange = function (mutator) { mutator(); };
  sandbox.announce = function (message) { sandbox.__lastAnnounce = message; };
  sandbox.render = function () {};
  sandbox.saveState = function () {};

  return sandbox;
}


function card(id, overrides) {
  const base = {
    id: id,
    title: '卡片 ' + id,
    status: 'todo',
    type: 'homework',
    priority: 'medium',
    subject: '',
    tags: [],
    notes: '',
    dueDate: '',
    estimateMin: 0,
    registered: false,
    completedAt: null,
    subtasks: [],
    createdAt: 1000,
    updatedAt: 1000,
    rev: 1
  };
  return Object.assign(base, overrides || {});
}


(function run() {
  const box = loadSandbox();
  const api = box.__api;
  const APP_STATE = api.APP_STATE;

  // ============================================================
  console.log('=== 1. escapeHtml:引號必須被跳脫 ===');
  // ============================================================
  // 這是 P0 的 XSS 面:escapeHtml 的輸出會被插進屬性值
  // (for/id/data-subtask-id/aria-label/data-card-id),只跳脫 & < > 的話
  // 一個 title 含 " 的卡片就能跳出屬性、注入新屬性甚至新標籤。
  {
    check('雙引號被跳脫',
      api.escapeHtml('He said "hi"') === 'He said &quot;hi&quot;',
      api.escapeHtml('He said "hi"'));

    check('單引號被跳脫',
      api.escapeHtml("it's") === 'it&#39;s',
      api.escapeHtml("it's"));

    check('& < > 都正確跳脫且不二次跳脫',
      api.escapeHtml('a & b < c > d') === 'a &amp; b &lt; c &gt; d',
      api.escapeHtml('a & b < c > d'));

    check('已經被跳脫過的字串不會被再跳一次(單次 replace)',
      api.escapeHtml('&amp;') === '&amp;amp;',
      api.escapeHtml('&amp;'));

    check('null / undefined 變成空字串而不是 "null"',
      api.escapeHtml(null) === '' && api.escapeHtml(undefined) === '',
      [api.escapeHtml(null), api.escapeHtml(undefined)]);

    check('數字會被轉成字串',
      api.escapeHtml(42) === '42', api.escapeHtml(42));

    // 實際注入情境:用屬性值組出一個 data-card-id
    const injected = 'x" onmouseover="alert(1)" data-x="';
    const attr = 'data-card-id="' + api.escapeHtml(injected) + '"';
    // 判斷標準是「值裡不能有能結束屬性引號的 ",」——只剩最外層那一對。
    // 注意不能檢查 attr 是否含 'onmouseover=':那串文字還在,只是變成純文字,
    // 不會被當成屬性。
    check('屬性插值後不會多出任何新屬性',
      attr.split('"').length === 3,
      attr);
  }

  // ============================================================
  console.log('=== 2. highlightMatch:先跳脫再標記 ===');
  // ============================================================
  {
    check('關鍵字會被包成 <mark>',
      api.highlightMatch('數學練習', '數學') ===
        '<mark class="match">數學</mark>練習',
      api.highlightMatch('數學練習', '數學'));

    check('沒有關鍵字時只做跳脫',
      api.highlightMatch('<b>粗體</b>', '') === '&lt;b&gt;粗體&lt;/b&gt;',
      api.highlightMatch('<b>粗體</b>', ''));

    check('標題裡的標籤不會因為高亮而被還原成真標籤',
      api.highlightMatch('<script>', 'script').indexOf('<script>') === -1,
      api.highlightMatch('<script>', 'script'));

    check('正規表示式特殊字元不會讓它拋錯',
      api.highlightMatch('a(b', '(') === 'a<mark class="match">(</mark>b',
      api.highlightMatch('a(b', '('));

    check('不合法的樣式字串也不會拋錯(回傳跳脫後的原文)',
      typeof api.highlightMatch('x', '[') === 'string',
      api.highlightMatch('x', '['));

    check('大小寫不敏感且每次都標記',
      api.highlightMatch('Abc abc', 'abc').split('<mark').length - 1 === 2,
      api.highlightMatch('Abc abc', 'abc'));
  }

  // ============================================================
  console.log('=== 3. 日期:一律用當地時區,不能用 toISOString ===');
  // ============================================================
  {
    // 這是實際踩過的 bug:UTC+8 的凌晨,toISOString() 會回前一天的字串,
    // 「今天到期」被算成「已逾期」。
    const midnight = new Date(2026, 0, 15, 1, 30, 0).getTime();
    check('formatLocalDate 用當地日期而不是 UTC 日期',
      api.formatLocalDate(midnight) === '2026-01-15',
      api.formatLocalDate(midnight));

    check('formatLocalDate 對非數字回空字串',
      api.formatLocalDate(null) === '' && api.formatLocalDate('2026-01-15') === '',
      [api.formatLocalDate(null), api.formatLocalDate('2026-01-15')]);

    check('daysUntil 對空日期回 null',
      api.daysUntil('') === null && api.daysUntil(null) === null,
      [api.daysUntil(''), api.daysUntil(null)]);

    check('daysUntil 今天 = 0',
      api.daysUntil(api.dateOffset(0)) === 0, api.daysUntil(api.dateOffset(0)));

    check('daysUntil 明天 = 1',
      api.daysUntil(api.dateOffset(1)) === 1, api.daysUntil(api.dateOffset(1)));

    check('daysUntil 逾期為負數(昨天 = -1)',
      api.daysUntil(api.dateOffset(-1)) === -1, api.daysUntil(api.dateOffset(-1)));

    check('formatDueRelative 今天/明天/剩 N 天/已逾期',
      api.formatDueRelative(api.dateOffset(0)) === '今天' &&
      api.formatDueRelative(api.dateOffset(1)) === '明天' &&
      api.formatDueRelative(api.dateOffset(5)) === '剩 5 天' &&
      api.formatDueRelative(api.dateOffset(-3)) === '已逾期 3 天',
      [api.formatDueRelative(api.dateOffset(0)),
       api.formatDueRelative(api.dateOffset(1)),
       api.formatDueRelative(api.dateOffset(5)),
       api.formatDueRelative(api.dateOffset(-3))]);

    check('formatDueRelative 對空日期回空字串',
      api.formatDueRelative('') === '', api.formatDueRelative(''));
  }

  // ============================================================
  console.log('=== 4. 預估時數的正規化與顯示 ===');
  // ============================================================
  {
    check('非數字 → 0', api.normalizeEstimate('abc') === 0, api.normalizeEstimate('abc'));
    check('負數 → 0', api.normalizeEstimate(-30) === 0, api.normalizeEstimate(-30));
    check('小數會四捨五入成整數分鐘', api.normalizeEstimate(90.4) === 90,
      api.normalizeEstimate(90.4));
    check('超過 200 小時會被夾住(避免誤輸入造成離譜數字)',
      api.normalizeEstimate(999999) === 200 * 60, api.normalizeEstimate(999999));

    check('formatMinutes 0 → 0 分', api.formatMinutes(0) === '0 分', api.formatMinutes(0));
    check('formatMinutes 30 → 30 分', api.formatMinutes(30) === '30 分', api.formatMinutes(30));
    check('formatMinutes 60 → 1 小時', api.formatMinutes(60) === '1 小時', api.formatMinutes(60));
    check('formatMinutes 90 → 1 小時 30 分', api.formatMinutes(90) === '1 小時 30 分',
      api.formatMinutes(90));
  }

  // ============================================================
  console.log('=== 5. 類型與比賽報名規則 ===');
  // ============================================================
  {
    check('未知類型退回 other', api.normalizeType('nope') === 'other', api.normalizeType('nope'));
    check('合法類型原樣回傳', api.normalizeType('exam') === 'exam', api.normalizeType('exam'));

    check('非比賽類型一律視為已報名',
      api.isContestRegistered(card('a', { type: 'homework' })) === true, null);
    check('比賽未報名 → false',
      api.isContestRegistered(card('b', { type: 'contest', registered: false })) === false, null);
    check('比賽已報名 → true',
      api.isContestRegistered(card('c', { type: 'contest', registered: true })) === true, null);
  }

  // ============================================================
  console.log('=== 6. 保留期設定 ===');
  // ============================================================
  {
    APP_STATE.retentionDays = 15;
    check('預設 15 天', api.getRetentionDays() === 15, api.getRetentionDays());
    check('15 天換算毫秒', api.getRetentionMs() === 15 * 86400000, api.getRetentionMs());

    APP_STATE.retentionDays = 0;
    check('0 天 = 不自動清除,換算成 Infinity',
      api.getRetentionMs() === Infinity, String(api.getRetentionMs()));

    APP_STATE.retentionDays = 7;
    check('0 天時 getExpiredDoneCards 一律回空陣列(不會清掉任何卡)',
      (function () {
        const old = card('done-old', { status: 'done', completedAt: 1 });
        APP_STATE.cards = [old];
        APP_STATE.retentionDays = 0;
        const r = api.getExpiredDoneCards(Date.now());
        APP_STATE.cards = [];
        return r.length === 0;
      })(), null);

    // 壞掉的設定值不能把使用者的完成卡片全部清掉
    APP_STATE.retentionDays = 99999;
    check('不合法的設定值退回預設 15 天',
      api.getRetentionDays() === api.RETENTION_DONE_DAYS,
      [api.getRetentionDays(), api.RETENTION_DONE_DAYS]);

    APP_STATE.retentionDays = 15;
    check('setRetentionDays 換成合法值會回 true 並生效',
      api.setRetentionDays(30) === true && api.getRetentionDays() === 30,
      [api.getRetentionDays()]);
    check('setRetentionDays 設成同一個值回 false',
      api.setRetentionDays(30) === false, null);
    // 不合法的值一律退回預設(15),而不是保留原值 ——
    // 這裡原本 30,退回 15 算是「真的改了」,所以回傳 true。
    check('setRetentionDays 對不合法值退回預設值',
      api.setRetentionDays(13) === true && api.getRetentionDays() === 15,
      api.getRetentionDays());
    api.setRetentionDays(30);

    check('下拉選項文字:0 要說「不自動清除」而不是「0 天」',
      api.formatRetentionOption(0) === '不自動清除' &&
      api.formatRetentionOption(7) === '7 天',
      [api.formatRetentionOption(0), api.formatRetentionOption(7)]);

    check('可選保留期是固定清單', Array.isArray(api.RETENTION_OPTIONS) &&
      api.RETENTION_OPTIONS.join(',') === '0,3,7,15,30,60,90',
      api.RETENTION_OPTIONS);

    APP_STATE.retentionDays = 15;
    check('完成剛好滿 15 天就算過期(邊界含等於)',
      (function () {
        const now = 1000000000000;
        const just = card('d15', { status: 'done', completedAt: now - 15 * 86400000 });
        const notYet = card('d14', { status: 'done', completedAt: now - 14 * 86400000 });
        APP_STATE.cards = [just, notYet];
        const r = api.getExpiredDoneCards(now);
        APP_STATE.cards = [];
        return r.length === 1 && r[0].id === 'd15';
      })(), null);

    check('待辦與進行中的卡片放再久都不算過期',
      (function () {
        const now = 1000000000000;
        APP_STATE.cards = [
          card('t', { status: 'todo', completedAt: now - 999 * 86400000 }),
          card('p', { status: 'inProgress', completedAt: now - 999 * 86400000 })
        ];
        const r = api.getExpiredDoneCards(now);
        APP_STATE.cards = [];
        return r.length === 0;
      })(), null);

    check('沒有 completedAt 的完成卡片不會被清(舊資料保護)',
      (function () {
        APP_STATE.cards = [card('x', { status: 'done', completedAt: null })];
        const r = api.getExpiredDoneCards(Date.now());
        APP_STATE.cards = [];
        return r.length === 0;
      })(), null);

    check('formatRetention 對未完成的卡片回空字串',
      api.formatRetention(card('t', { status: 'todo' })) === '', null);
    check('formatRetention 在 0 天時說明「不會自動清除」',
      (function () {
        APP_STATE.retentionDays = 0;
        const r = api.formatRetention(card('d', { status: 'done', completedAt: Date.now() }));
        APP_STATE.retentionDays = 15;
        return r === '不會自動清除';
      })(), null);
  }

  // ============================================================
  console.log('=== 7. CSV 匯出:轉義與公式注入 ===');
  // ============================================================
  {
    check('含逗號要加引號',
      api.csvCell('a,b') === '"a,b"', api.csvCell('a,b'));
    check('內部引號要加倍',
      api.csvCell('say "hi"') === '"say ""hi"""', api.csvCell('say "hi"'));
    check('含換行要加引號',
      api.csvCell('a\nb') === '"a\nb"', api.csvCell('a\nb'));
    check('以 = 開頭要補單引號(防 Excel 執行公式)',
      api.csvCell('=1+1') === "\"'=1+1\"", api.csvCell('=1+1'));
    check('以 @ 開頭也要處理',
      api.csvCell('@SUM(A1)').indexOf('@SUM') > 0, api.csvCell('@SUM(A1)'));
    check('一般文字原樣輸出',
      api.csvCell('數學') === '數學', api.csvCell('數學'));

    APP_STATE.cards = [
      card('c1', { title: '數學,練習', status: 'todo', type: 'homework',
                   priority: 'high', estimateMin: 30, createdAt: 1000000000000 })
    ];
    const csv = api.buildCsvText();
    check('CSV 開頭有 BOM(否則 Excel 讀中文會亂碼)',
      csv.charCodeAt(0) === 0xFEFF, csv.charCodeAt(0));
    // 1 張卡片 = 標題列 + 1 列資料,全部用 CRLF 分隔
    check('CSV 用 CRLF 換行',
      csv.indexOf('\r\n') > 0 && csv.split('\r\n').length === 2 &&
      csv.indexOf('\n') === csv.lastIndexOf('\r\n') + 1,
      { crlf: csv.split('\r\n').length, lf: csv.split('\n').length });
    check('CSV 標題列的欄位數是 12',
      csv.split('\r\n')[0].replace('\ufeff', '').split(',').length === 12,
      csv.split('\r\n')[0]);
    check('CSV 內容含被轉義的標題',
      csv.indexOf('"數學,練習"') > 0, csv.split('\r\n')[1]);
    APP_STATE.cards = [];
  }

  // ============================================================
  console.log('=== 8. Markdown 匯出 ===');
  // ============================================================
  {
    APP_STATE.cards = [
      card('m1', { title: '報告', status: 'todo', notes: '第一行\n第二行',
                   subtasks: [{ id: 's1', title: '查資料', done: true }] }),
      card('m2', { title: '已完成', status: 'done', completedAt: 2000 })
    ];
    const md = api.buildMarkdownText();
    check('有標題與卡片數', md.indexOf('# 學生任務看板') === 0 &&
      md.indexOf('共 2 張卡片') > 0, md.split('\n').slice(0, 4));
    check('完成的卡片用 - [x]',
      md.indexOf('- [x] **已完成**') > 0, null);
    check('子任務縮排兩空白',
      md.indexOf('  - [x] 查資料') > 0, null);
    check('多行備註每行都縮排,不會跳出清單結構',
      md.indexOf('  > 第一行') > 0 && md.indexOf('  > 第二行') > 0, null);
    check('空欄位不會產生空的章節標題',
      md.indexOf('## 進行中') === -1, null);
    APP_STATE.cards = [];
  }

  // ============================================================
  console.log('=== 9. 備份解析與套用 ===');
  // ============================================================
  {
    check('不是 JSON 時回 ok:false',
      api.parseBackup('not json').ok === false, api.parseBackup('not json').error);
    check('不是物件時回 ok:false',
      api.parseBackup('"just a string"').ok === false, null);
    check('缺少 cards 陣列時回 ok:false',
      api.parseBackup('{"foo":1}').ok === false, api.parseBackup('{"foo":1}').error);
    check('卡片缺少必要欄位時回 ok:false 並指出第幾張',
      api.parseBackup(JSON.stringify({ cards: [{ id: 'a' }] })).ok === false &&
      api.parseBackup(JSON.stringify({ cards: [{ id: 'a' }] })).error.indexOf('第 1 張') >= 0,
      api.parseBackup(JSON.stringify({ cards: [{ id: 'a' }] })).error);

    const good = api.parseBackup(JSON.stringify({
      data: { cards: [card('ok1')], wipLimit: 5, tombstones: [{ id: 'gone' }] }
    }));
    check('合法備份回 ok:true 並保留 wipLimit 與墓碑',
      good.ok === true && good.wipLimit === 5 && good.tombstones.length === 1,
      { wipLimit: good.wipLimit, tombstones: good.tombstones.length });

    const minimal = api.parseBackup(JSON.stringify({ cards: [card('ok2')] }));
    check('舊版備份缺欄位時給安全預設',
      minimal.ok === true && minimal.syncBase === null &&
      Array.isArray(minimal.pending) && minimal.pending.length === 0 &&
      minimal.wipLimit === 3,
      { syncBase: minimal.syncBase, wipLimit: minimal.wipLimit });

    // 這是最容易寫錯的一條:空墓碑陣列是「有效事實」,必須覆蓋本機殘留的舊墓碑。
    APP_STATE.tombstones = [{ id: 'stale-old-tombstone' }];
    api.applyBackup(api.parseBackup(JSON.stringify({
      data: { cards: [card('ok3')], tombstones: [] }
    })));
    check('匯入空墓碑陣列時會清掉本機殘留的舊墓碑',
      Array.isArray(APP_STATE.tombstones) && APP_STATE.tombstones.length === 0,
      APP_STATE.tombstones);

    APP_STATE.deviceId = 'device-keep-me';
    api.applyBackup(api.parseBackup(JSON.stringify({
      data: { cards: [card('ok4')], deviceId: 'other-device' }
    })));
    check('匯入不會覆蓋本機的 deviceId(身分必須留在本機)',
      APP_STATE.deviceId === 'device-keep-me', APP_STATE.deviceId);

    check('匯入後退避狀態會被清掉',
      APP_STATE.retry.attempts === 0 && APP_STATE.retry.nextRetryAt === null,
      APP_STATE.retry);

    check('ok:false 的備份不會動到任何資料',
      (function () {
        APP_STATE.cards = [card('keep')];
        const r = api.applyBackup({ ok: false });
        const kept = APP_STATE.cards.length === 1 && APP_STATE.cards[0].id === 'keep';
        APP_STATE.cards = [];
        return r === false && kept;
      })(), null);
  }

  // ============================================================
  console.log('=== 10. 同步狀態文案 ===');
  // ============================================================
  {
    check('沒設定傳輸層 → 僅本機',
      api.computeSyncStatusView({}).state === 'local', api.computeSyncStatusView({}).state);
    check('未連線時離線優先於一切(即使有錯誤)',
      api.computeSyncStatusView({ online: false, transport: 'gist', error: 'boom' }).state === 'offline',
      api.computeSyncStatusView({ online: false, transport: 'gist', error: 'boom' }).state);
    check('離線且有 pending 時要說明「恢復連線後會自動同步」',
      api.computeSyncStatusView({ online: false, transport: 'gist', pending: ['a'] })
        .detail.indexOf('恢復連線後會自動同步') > 0, null);
    check('同步中優先於錯誤',
      api.computeSyncStatusView({ transport: 'gist', syncing: true, error: 'x' }).state === 'syncing',
      null);
    check('有錯誤時顯示錯誤並可重試',
      (function () {
        const v = api.computeSyncStatusView({ transport: 'gist', error: 'boom' });
        return v.state === 'error' && v.canRetry === true && v.errorText === 'boom';
      })(), null);
    check('有 pending 時顯示待同步與數量',
      (function () {
        const v = api.computeSyncStatusView({ transport: 'gist', pending: ['a', 'b'] });
        return v.state === 'pending' && v.pendingCount === 2 && v.showPending === true;
      })(), null);
    check('沒有 pending 且同步過 → 已同步',
      api.computeSyncStatusView({ transport: 'gist', lastSyncAt: Date.now() }).state === 'synced',
      null);
    check('從未同步過時說明「尚未同步過」而不是留白',
      api.computeSyncStatusView({ transport: 'gist' }).lastSyncText === '尚未同步過',
      api.computeSyncStatusView({ transport: 'gist' }).lastSyncText);
    check('formatSyncTime 對無法解析的時間回空字串',
      api.formatSyncTime('abc') === '' && api.formatSyncTime(NaN) === '',
      [api.formatSyncTime('abc'), api.formatSyncTime(NaN)]);
  }

  // ============================================================
  console.log('=== 11. 欄位內排序 ===');
  // ============================================================
  {
    check('沒有 order 時退回 createdAt',
      api.getCardOrder(card('a', { createdAt: 555 })) === 555, null);
    check('有 order 時優先用 order',
      api.getCardOrder(card('a', { order: 3, createdAt: 555 })) === 3, null);
    check('null 卡片回 0', api.getCardOrder(null) === 0, null);

    check('order 相同時用 createdAt 決勝(排序必須是穩定的)',
      api.compareCardOrder(card('a', { order: 1, createdAt: 900 }),
        card('b', { order: 1, createdAt: 100 })) > 0, null);

    check('nextCardOrder 取全表最大值 + 1',
      (function () {
        APP_STATE.cards = [card('a', { order: 5 }), card('b', { order: 2 })];
        const n = api.nextCardOrder();
        APP_STATE.cards = [];
        return n === 6;
      })(), null);

    check('placeCardInColumn 會插入到指定位置並重編 0..n-1',
      (function () {
        APP_STATE.cards = [
          card('a', { status: 'todo', order: 0 }),
          card('b', { status: 'todo', order: 1 }),
          card('c', { status: 'todo', order: 2 })
        ];
        const c = APP_STATE.cards[2];
        api.placeCardInColumn(c, 'todo', 0);
        const ids = api.columnCardIds('todo');
        const orders = APP_STATE.cards.slice()
          .sort((x, y) => api.compareCardOrder(x, y)).map(x => x.order);
        APP_STATE.cards = [];
        return ids.join(',') === 'c,a,b' && orders.join(',') === '0,1,2';
      })(), null);

    check('placeCardInColumn 搬到別的欄位時會從原欄消失',
      (function () {
        APP_STATE.cards = [
          card('a', { status: 'todo', order: 0 }),
          card('b', { status: 'done', order: 0 })
        ];
        api.placeCardInColumn(APP_STATE.cards[0], 'done', 0);
        const todo = api.columnCardIds('todo').length;
        const done = api.columnCardIds('done').join(',');
        APP_STATE.cards = [];
        return todo === 0 && done === 'a,b';
      })(), null);

    check('index 超出範圍時補到最後,不會產生空洞',
      (function () {
        APP_STATE.cards = [card('a', { status: 'todo', order: 0 })];
        const extra = card('b', { status: 'todo', order: 1 });
        APP_STATE.cards.push(extra);
        api.placeCardInColumn(extra, 'todo', 99);
        const ids = api.columnCardIds('todo').join(',');
        APP_STATE.cards = [];
        return ids === 'a,b';
      })(), null);

    check('columnCardIds 會排除自己(避免自己跟自己比)',
      (function () {
        APP_STATE.cards = [card('a', { status: 'todo', order: 0 })];
        const r = api.columnCardIds('todo', 'a');
        APP_STATE.cards = [];
        return r.length === 0;
      })(), null);
  }

  // ============================================================
  console.log('=== 12. id 產生 ===');
  // ============================================================
  {
    const ids = [];
    for (let i = 0; i < 500; i++) ids.push(api.generateId());
    const unique = {};
    let dup = 0;
    ids.forEach(id => { if (unique[id]) dup++; unique[id] = true; });
    check('同一毫秒內連續產生 500 個 id 也不重複', dup === 0, { dup: dup });
    check('id 一律以 card- 開頭', ids.every(id => id.indexOf('card-') === 0), ids[0]);
    check('id 長度固定且不含空白',
      ids.every(id => id.length === ids[0].length && id.indexOf(' ') === -1), ids[0]);
  }

  // ============================================================
  const failed = results.filter(r => !r.ok);
  console.log('');
  console.log('================================');
  console.log('TOTAL ' + results.length + '   PASS ' + (results.length - failed.length) +
    '   FAIL ' + failed.length);
  if (failed.length > 0) {
    console.log('失敗項目:');
    failed.forEach(r => console.log('  - ' + r.name));
    console.log('UNIT_TEST_FAIL');
    process.exit(1);
  }
  console.log('ALL_UNIT_PASS');
})();
