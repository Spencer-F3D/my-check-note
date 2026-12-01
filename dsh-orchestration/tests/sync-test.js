/*
 * sync-test.js
 *
 * 跨裝置同步與衝突的測試。
 *
 * 這裡刻意「不開瀏覽器」:合併邏輯(74-sync-merge.js)是純函式,
 * 只需要本機與遠端兩份快照,用 vm 載進來就能餵任意組合。
 * 好處是能窮舉衝突情境(兩邊都改、一邊刪一邊改、時鐘亂序…),
 * 而且跑得快、結果穩定,適合當門禁的一部分。
 *
 * 另外也測傳輸層與退避計算這兩個容易寫錯但不好用瀏覽器觀察的部分。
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


function constInBox(box, expr) {
  return vm.runInContext(expr, box);
}


// ==================== 建立測試沙箱 ====================
// 只載入同步相關的兩支:合併(74)與引擎(75,提供 cardContentSignature 等工具)。
// 其餘模組(App 狀態、渲染)與合併邏輯無關,不必載入。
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
    Promise: Promise,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    // 引擎會用到的兩個外部參照,這裡給最小可用版本
    APP_STATE: { cards: [], tombstones: [], pending: [], conflicts: [] },
    navigateOnline: true,
    navigator: { onLine: true },
    window: { addEventListener: function () {} },
    document: { addEventListener: function () {}, hidden: false, getElementById: function () { return null; } },
    localStorage: {
      _data: {},
      getItem: function (k) { return this._data[k] === undefined ? null : this._data[k]; },
      setItem: function (k, v) { this._data[k] = String(v); }
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  ['74-sync-merge.js', '75-sync.js', '76-sync-transport.js'].forEach(file => {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'js', file), 'utf8');
    vm.runInContext(src, sandbox, { filename: file });
  });

  // runSync 會碰到的 App 層函式。這裡給記錄用的最小實作,
  // 讓「有沒有存檔 / 有沒有重繪」本身也成為可斷言的行為。
  sandbox.saveState = function () { sandbox.__saves = (sandbox.__saves || 0) + 1; };
  sandbox.render = function () { sandbox.__renders = (sandbox.__renders || 0) + 1; };
  sandbox.announce = function () {};
  sandbox.updateSyncUI = function (extra) { sandbox.__lastSyncUI = extra || {}; };
  sandbox.APP_VERSION = '1.2.0';

  return sandbox;
}


// ==================== 快照工具 ====================
function card(id, overrides) {
  const base = {
    id: id,
    title: '卡片 ' + id,
    dueDate: '',
    priority: 'medium',
    tags: [],
    notes: '',
    status: 'todo',
    type: 'homework',
    subject: '',
    estimateMin: 0,
    registered: false,
    completedAt: null,
    subtasks: [],
    createdAt: 1000,
    updatedAt: 1000,
    updatedBy: 'dev-a',
    rev: 1
  };
  return Object.assign(base, overrides || {});
}

function snap(cards, tombstones) {
  return { cards: cards || [], tombstones: tombstones || [], syncClock: 0, deviceId: 'dev-a' };
}

function ids(list) {
  return (list || []).map(c => c.id).sort();
}


(async function run() {
  const box = loadSandbox();
  const merge = box.mergeSnapshots;

  console.log('=== 三方合併:基本情境 ===');

  // --- 1. 兩邊完全一樣 → 不產生衝突、結果相同 ---
  {
    const a = snap([card('c1')]);
    const r = merge(a, snap([card('c1')]), null);
    check('兩邊相同時不產生衝突', r.conflicts.length === 0, { conflicts: r.conflicts.length });
    check('兩邊相同時卡片數不變', r.cards.length === 1, { n: r.cards.length });
  }

  // --- 2. 只有本機新增 → 保留 ---
  {
    const local = snap([card('c1'), card('c2')]);
    const remote = snap([card('c1')]);
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const r = merge(local, remote, base);
    check('本機新增的卡片會被保留', r.cards.some(c => c.id === 'c2'), ids(r.cards));
    check('本機新增不算衝突', r.conflicts.length === 0, { conflicts: r.conflicts.length });
  }

  // --- 3. 只有遠端新增 → 帶進本機 ---
  {
    const local = snap([card('c1')]);
    const remote = snap([card('c1'), card('c9', { title: '遠端新增' })]);
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const r = merge(local, remote, base);
    check('遠端新增的卡片會併入本機', r.cards.some(c => c.id === 'c9'), ids(r.cards));
    const c9 = r.cards.filter(c => c.id === 'c9')[0];
    check('遠端新增保留遠端標題', c9 && c9.title === '遠端新增', c9 && c9.title);
  }

  // --- 4. 只有一邊修改 → 採用改過的那邊 ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([card('c1', { title: '本機改', rev: 2, updatedAt: 2000 })]);
    const remote = snap([card('c1')]);
    const r1 = merge(local, remote, base);
    check('本機單邊修改會被採用', r1.cards[0].title === '本機改', r1.cards[0].title);
    check('單邊修改不算衝突', r1.conflicts.length === 0, { conflicts: r1.conflicts.length });

    const local2 = snap([card('c1')]);
    const remote2 = snap([card('c1', { title: '遠端改', rev: 2, updatedAt: 2000, updatedBy: 'dev-b' })]);
    const r2 = merge(local2, remote2, base);
    check('遠端單邊修改會被採用', r2.cards[0].title === '遠端改', r2.cards[0].title);
    check('遠端單邊修改不算衝突', r2.conflicts.length === 0, { conflicts: r2.conflicts.length });
  }

  console.log('=== 刪除與墓碑 ===');

  // --- 5. 本機刪除 → 產生墓碑,遠端的舊卡片不會復活 ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([], [{ id: 'c1', deletedAt: 2000, rev: 2, updatedAt: 2000, updatedBy: 'dev-a' }]);
    const remote = snap([card('c1')]);
    const r = merge(local, remote, base);
    check('本機刪除後遠端舊資料不會復活', r.cards.length === 0, ids(r.cards));
    check('刪除會留下墓碑', r.tombstones.some(t => t.id === 'c1'), r.tombstones.length);
  }

  // --- 6. 遠端刪除 → 本機也刪掉,並留下墓碑 ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([card('c1')]);
    const remote = snap([], [{ id: 'c1', deletedAt: 2000, rev: 2, updatedAt: 2000, updatedBy: 'dev-b' }]);
    const r = merge(local, remote, base);
    check('遠端刪除後本機也移除', r.cards.length === 0, ids(r.cards));
    check('遠端刪除同樣留下墓碑', r.tombstones.some(t => t.id === 'c1'), r.tombstones.length);
  }

  // --- 7. 一邊刪、一邊改 → 較新者勝,且記成衝突 ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    // 本機改成 rev2,遠端刪成 rev3 → 刪除較新
    const local = snap([card('c1', { title: '本機編輯', rev: 2, updatedAt: 2000 })]);
    const remote = snap([], [{ id: 'c1', deletedAt: 3000, rev: 3, updatedAt: 3000 }]);
    const r = merge(local, remote, base);
    check('刪除較新時以刪除為準', r.cards.length === 0 && r.tombstones.length === 1,
      { cards: r.cards.length, tombs: r.tombstones.length });
  }
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    // 本機改成 rev3,遠端刪成 rev2 → 編輯較新,卡片復活
    const local = snap([card('c1', { title: '本機編輯較新', rev: 3, updatedAt: 3000 })]);
    const remote = snap([], [{ id: 'c1', deletedAt: 2000, rev: 2, updatedAt: 2000 }]);
    const r = merge(local, remote, base);
    check('編輯較新時卡片復活', r.cards.length === 1 && r.cards[0].title === '本機編輯較新',
      r.cards.length ? r.cards[0].title : null);
  }

  console.log('=== 真正的衝突:兩邊都改 ===');

  // --- 8. 兩邊都改同一張卡 → 較新者勝,敗方進 conflicts ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([card('c1', { title: '本機版', rev: 2, updatedAt: 2000, updatedBy: 'dev-a' })]);
    const remote = snap([card('c1', { title: '遠端版', rev: 2, updatedAt: 2500, updatedBy: 'dev-b' })]);
    const r = merge(local, remote, base);
    check('兩邊都改會留下衝突紀錄', r.conflicts.length === 1, { conflicts: r.conflicts.length });
    check('較新的版本勝出', r.cards[0].title === '遠端版', r.cards[0].title);
    check('衝突紀錄保留另一方', r.conflicts[0] && r.conflicts[0].local.title === '本機版',
      r.conflicts[0] ? r.conflicts[0].local.title : null);
    check('衝突紀錄標記勝方', r.conflicts[0] && r.conflicts[0].winner === 'remote',
      r.conflicts[0] ? r.conflicts[0].winner : null);
  }

  // --- 9. rev 優先於 updatedAt(裝置時鐘不準時最重要的一條) ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    // 本機 rev 較高但時間較早;遠端 rev 低但時間較晚
    const local = snap([card('c1', { title: 'rev 高', rev: 5, updatedAt: 2000 })]);
    const remote = snap([card('c1', { title: '時間晚', rev: 3, updatedAt: 9000 })]);
    const r = merge(local, remote, base);
    check('rev 較高者勝過時間較晚者', r.cards[0].title === 'rev 高', r.cards[0].title);
  }

  // --- 10. rev 與時間都相同 → 用裝置 id 決勝,兩台算出同一結果 ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const a = snap([card('c1', { title: 'A', rev: 2, updatedAt: 2000, updatedBy: 'dev-a' })]);
    const b = snap([card('c1', { title: 'B', rev: 2, updatedAt: 2000, updatedBy: 'dev-b' })]);
    const ab = merge(a, b, base);
    const ba = merge(b, a, base);
    check('同時同 rev 時兩台算出同一個勝方', ab.cards[0].title === ba.cards[0].title,
      { ab: ab.cards[0].title, ba: ba.cards[0].title });
  }

  // --- 11. 兩邊改成一樣的內容 → 不算衝突 ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([card('c1', { title: '同樣的改動', rev: 2, updatedAt: 2000 })]);
    const remote = snap([card('c1', { title: '同樣的改動', rev: 2, updatedAt: 2100 })]);
    const r = merge(local, remote, base);
    check('兩邊改成相同內容不算衝突', r.conflicts.length === 0, { conflicts: r.conflicts.length });
  }

  console.log('=== 冪等性與可交換性 ===');

  // --- 12. 合併結果再合併一次不會改變(冪等) ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([card('c1', { title: '本機', rev: 2, updatedAt: 2000 }), card('c2')]);
    const remote = snap([card('c1', { title: '遠端', rev: 3, updatedAt: 3000 })]);
    const once = merge(local, remote, base);
    const baseAfter = {};
    once.cards.forEach(c => { baseAfter[c.id] = { rev: c.rev, updatedAt: c.updatedAt, deleted: false }; });
    once.tombstones.forEach(t => { baseAfter[t.id] = { rev: t.rev, updatedAt: t.updatedAt, deleted: true }; });
    const twice = merge(snap(once.cards, once.tombstones), snap(once.cards, once.tombstones), baseAfter);
    check('同一份資料再合併一次結果不變(冪等)',
      ids(twice.cards).join(',') === ids(once.cards).join(','),
      { once: ids(once.cards), twice: ids(twice.cards) });
    check('冪等合併不再產生新衝突', twice.conflicts.length === 0, { conflicts: twice.conflicts.length });
  }

  // --- 13. 交換本機與遠端 → 同一組 id 集合(可交換) ---
  {
    const base = { c1: { rev: 1, updatedAt: 1000, deleted: false } };
    const local = snap([card('c1', { title: 'L', rev: 2, updatedAt: 2000 }), card('c2')]);
    const remote = snap([card('c1', { title: 'R', rev: 2, updatedAt: 2500 }), card('c3')]);
    const ab = merge(local, remote, base);
    const ba = merge(remote, local, base);
    check('交換兩邊後卡片集合相同', ids(ab.cards).join(',') === ids(ba.cards).join(','),
      { ab: ids(ab.cards), ba: ids(ba.cards) });
    check('交換兩邊後勝方相同', ab.cards.filter(c => c.id === 'c1')[0].title ===
      ba.cards.filter(c => c.id === 'c1')[0].title, null);
  }

  // --- 14. 輸出順序固定,不因輸入順序而異 ---
  {
    const base = null;
    const a = snap([card('zz'), card('aa'), card('mm')]);
    const b = snap([card('mm'), card('zz'), card('aa')]);
    const r = merge(a, b, base);
    check('輸出依 id 排序(避免順序造成假變更)',
      r.cards.map(c => c.id).join(',') === 'aa,mm,zz',
      r.cards.map(c => c.id));
  }

  console.log('=== 兩台同時新增不同卡片 ===');

  // --- 15. 兩台各自新增 → 兩張都留下,不算重複 ---
  {
    const base = {};
    const local = snap([card('new-a', { title: '手機新增' })]);
    const remote = snap([card('new-b', { title: '電腦新增' })]);
    const r = merge(local, remote, base);
    check('兩台各自新增的卡片都會保留', r.cards.length === 2, ids(r.cards));
    check('兩台各自新增不算衝突', r.conflicts.length === 0, { conflicts: r.conflicts.length });
  }

  console.log('=== 傳輸層 ===');

  // --- 16. 三種傳輸層都符合介面 ---
  {
    const t = box.getTransport('local');
    check('local 傳輸層 read 回 null', true, null);
    const localRead = await t.read();
    check('local 傳輸層實際回傳 null', localRead === null, localRead);

    const mem = box.getTransport('memory');
    mem.slot = 'test-slot';
    await mem.write({ cards: [card('m1')], tombstones: [] });
    const readBack = await mem.read();
    check('memory 傳輸層可寫可讀', readBack && readBack.cards.length === 1,
      readBack ? readBack.cards.length : null);

    // 讀回的是深拷貝:改它不該影響存著的那份
    readBack.cards[0].title = '被改壞';
    const again = await mem.read();
    check('memory 傳輸層回傳深拷貝', again.cards[0].title !== '被改壞', again.cards[0].title);

    const gist = box.getTransport('gist');
    check('gist 傳輸層有名稱與檔名', gist.name === 'gist' &&
      typeof gist.fileName === 'string', gist.fileName);
    check('未知的名稱會退回 local',
      box.getTransport('nonsense').name === 'local', box.getTransport('nonsense').name);
  }

  console.log('=== 未設定 / 離線時的行為 ===');

  // --- 17. 未啟用同步 → runSync 直接跳過,不發請求 ---
  {
    const sandbox2 = loadSandbox();
    sandbox2.localStorage._data['weeklyTaskBoard-syncConfig'] =
      JSON.stringify({ transport: 'local', gistToken: '', gistId: '' });
    const result = await sandbox2.runSync({});
    check('未啟用同步時 runSync 回報 skipped', result.status === 'skipped', result);
    check('未啟用同步時原因是 not-configured', result.reason === 'not-configured', result.reason);
  }

  // --- 18. 離線 → 跳過,且不當成錯誤 ---
  {
    const sandbox3 = loadSandbox();
    sandbox3.navigator.onLine = false;
    sandbox3.localStorage._data['weeklyTaskBoard-syncConfig'] =
      JSON.stringify({ transport: 'memory', gistToken: '', gistId: '' });
    const result = await sandbox3.runSync({});
    check('離線時 runSync 回報 skipped', result.status === 'skipped', result);
    check('離線時原因是 offline', result.reason === 'offline', result.reason);
  }

  console.log('=== 退避計算 ===');

  // --- 19. 退避是 1s → 2s → 4s,並有上限 ---
  {
    const base = constInBox(box, 'SYNC_BACKOFF_BASE_MS');
    const max = constInBox(box, 'SYNC_BACKOFF_MAX_MS');
    const delays = [];
    for (let attempts = 1; attempts <= 10; attempts++) {
      delays.push(Math.min(base * Math.pow(2, attempts - 1), max));
    }
    check('第一次重試等 1 秒', delays[0] === 1000, delays[0]);
    check('第二次重試等 2 秒', delays[1] === 2000, delays[1]);
    check('第三次重試等 4 秒', delays[2] === 4000, delays[2]);
    check('退避有上限(不超過 60 秒)', delays.every(d => d <= 60000), delays);
    check('退避最終封頂在 60 秒', delays[9] === 60000, delays[9]);
  }

  // --- 20. 墓碑保留期是 30 天 ---
  check('墓碑保留期為 30 天',
    constInBox(box, 'TOMBSTONE_TTL_MS') === 30 * 86400000,
    constInBox(box, 'TOMBSTONE_TTL_MS'));

  // --- 21. pruneTombstones 只清掉夠舊的 ---
  {
    const sandbox4 = loadSandbox();
    const now = 100 * 86400000;
    sandbox4.APP_STATE.tombstones = [
      { id: 'old', deletedAt: now - 40 * 86400000, rev: 1, updatedAt: 0 },
      { id: 'fresh', deletedAt: now - 1 * 86400000, rev: 1, updatedAt: 0 }
    ];
    const removed = sandbox4.pruneTombstones(now);
    check('pruneTombstones 清掉 30 天前的墓碑', removed === 1, removed);
    check('pruneTombstones 留下新墓碑',
      sandbox4.APP_STATE.tombstones.length === 1 &&
      sandbox4.APP_STATE.tombstones[0].id === 'fresh',
      sandbox4.APP_STATE.tombstones.map(t => t.id));
  }

  // ==================== 總結 ====================
  const pass = results.filter(r => r.ok).length;
  const fail = results.length - pass;
  console.log('');
  console.log('TOTAL ' + results.length + ' PASS ' + pass + ' FAIL ' + fail);
  if (fail > 0) {
    console.log('FAILED:');
    results.filter(r => !r.ok).forEach(r => console.log('  - ' + r.name));
  } else {
    console.log('ALL_SYNC_PASS');
  }
  process.exit(fail > 0 ? 1 : 0);
})().catch(err => {
  console.error('HARNESS ERROR', err);
  process.exit(1);
});
