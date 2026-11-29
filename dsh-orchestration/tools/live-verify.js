// 對「已部署的線上版本」做端到端驗證(不是本機檔案)。
// 重點:線上版可能因為路徑、CDN 或 MIME 問題而壞掉,本機通過不代表線上通過。
//
// 用法: node dsh-orchestration/tools/live-verify.js
// 可用環境變數 LIVE_URL 指向別的部署位址。
const { spawn } = require('child_process');
const path = require('path');

const CHROME = process.env.CHROME_BIN ||
  'C:/Users/user/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';
const PORT = 9491;
const LIVE = process.env.LIVE_URL || 'https://spencer-f3d.github.io/my-check-note/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 期望版本號從單一來源讀,不要寫死在這裡(升版就會假失敗)。
const fs = require('fs');
const CONFIG = path.resolve(__dirname, '..', '..', 'src', 'js', '00-config.js');
const EXPECTED_VERSION = (fs.readFileSync(CONFIG, 'utf8')
  .match(/const APP_VERSION = '([^']+)'/) || [])[1];

const SIZES = [
  ['手機 320', 320, 568, true], ['手機 375', 375, 667, true],
  ['手機 390', 390, 844, true], ['手機 430', 430, 932, true],
  ['平板 768', 768, 1024, true], ['平板 1024', 1024, 1366, true],
  ['桌機 1280', 1280, 800, false], ['桌機 1440', 1440, 900, false],
  ['桌機 1920', 1920, 1080, false],
];

(async () => {
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`,
    '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + path.join(__dirname, '..', '..', '_livecache'), 'about:blank'],
    { stdio: 'ignore' });
  let list;
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (list.length) break; } catch {}
  }
  const t = list.find(x => x.type === 'page');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  const consoleErrors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); return; }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push((m.params.args || []).map(a => a.value || a.description || '').join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      consoleErrors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception || {}).description);
    }
  };
  await new Promise(r => ws.onopen = r);
  const send = (m, p = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result && r.result.exceptionDetails) {
      throw new Error((r.result.exceptionDetails.exception || {}).description || 'eval error');
    }
    return r.result && r.result.result ? r.result.result.value : r;
  };
  await send('Page.enable'); await send('Runtime.enable');

  let fails = 0;
  const check = (name, ok, detail) => {
    if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}` + (detail ? '  ' + JSON.stringify(detail) : ''));
  };

  // 先載入一次,確認資源全部 200
  const reqs = [];
  await send('Network.enable');
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.responseReceived') reqs.push({ url: m.params.response.url, status: m.params.response.status });
  });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: LIVE });
  await sleep(3000);

  // 只檢查我們自己引用到的資源;瀏覽器自動請求的 /favicon.ico 不算
  const res = reqs.filter(r => r.url.startsWith('https://spencer-f3d.github.io/my-check-note/'));
  const bad = res.filter(r => r.status >= 400 || r.status === 0);
  check('線上所有資源載入成功(無 404)', bad.length === 0,
    { total: res.length, bad: bad.slice(0, 5) });

  const base = await ev(`JSON.stringify({
    version: document.getElementById('appVersion').textContent,
    cards: document.querySelectorAll('.card').length,
    columns: document.querySelectorAll('.column').length,
    css: document.styleSheets.length,
    sheetsOk: [...document.styleSheets].every(s => { try { return s.cssRules.length > 0; } catch { return false; } }),
    responsiveLoaded: [...document.styleSheets].some(s => (s.href || '').includes('09-responsive')),
    cardRadius: getComputedStyle(document.querySelector('.card')).borderRadius,
    overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    workload: (document.getElementById('workloadHours') || {}).textContent,
    focus: document.querySelectorAll('.focus-item').length,
    errorText: document.body.innerText.indexOf('ERR_') >= 0,
  })`);
  const b = JSON.parse(base);
  check(`線上版本號與原始碼一致 (V${EXPECTED_VERSION})`,
    b.version === 'V' + EXPECTED_VERSION, b.version);
  check('9 個樣式表全部載入且有規則(含 09-responsive)',
    b.css === 9 && b.sheetsOk && b.responsiveLoaded, { css: b.css, sheetsOk: b.sheetsOk, resp: b.responsiveLoaded });
  check('三欄與範例卡片正常渲染', b.columns === 3 && b.cards === 5, { columns: b.columns, cards: b.cards });
  check('樣式真的生效(卡片圓角 6px)', b.cardRadius === '6px', b.cardRadius);
  check('本週負荷與今日焦點有內容', !!b.workload && b.focus > 0, { workload: b.workload, focus: b.focus });
  check('首次載入無 console 錯誤', consoleErrors.length === 0, consoleErrors.slice(0, 3));

  // 核心功能:新增 -> 移動 -> 勾子任務 -> 篩選
  const crud = await ev(`(() => {
    const before = APP_STATE.cards.length;
    openAddModal();
    document.getElementById('cardTitle').value = '線上驗證用卡片';
    document.getElementById('cardType').value = 'homework';
    document.getElementById('cardSubject').value = '數學';
    document.getElementById('cardForm').dispatchEvent(new Event('submit', { cancelable: true }));
    const after = APP_STATE.cards.length;
    const card = APP_STATE.cards[APP_STATE.cards.length - 1];
    return JSON.stringify({ before, after, created: after === before + 1,
      title: card && card.title, type: card && card.type, hasCard: !!document.querySelector('.card[data-card-id="' + (card && card.id) + '"]') });
  })()`);
  const c = JSON.parse(crud);
  check('線上可新增卡片並即時渲染', c.created && c.hasCard && c.title === '線上驗證用卡片', c);

  const move = await ev(`(() => {
    const id = APP_STATE.cards[APP_STATE.cards.length - 1].id;
    const ok = moveCard(id, 'inProgress');
    const card = APP_STATE.cards.find(x => x.id === id);
    return JSON.stringify({ ok, status: card && card.status,
      inColumn: !!document.querySelector('#list-inProgress .card[data-card-id="' + id + '"]') });
  })()`);
  const m2 = JSON.parse(move);
  check('線上可移動卡片到進行中', m2.ok && m2.status === 'inProgress' && m2.inColumn, m2);

  const sub = await ev(`(() => {
    const card = APP_STATE.cards.find(x => (x.subtasks || []).length > 0);
    if (!card) return JSON.stringify({ skip: true });
    const sid = card.subtasks[0].id;
    const before = !!card.subtasks[0].done;
    toggleSubtask(card.id, sid);
    const after = !!APP_STATE.cards.find(x => x.id === card.id).subtasks[0].done;
    const bar = document.querySelector('.card[data-card-id="' + card.id + '"] [role=progressbar]');
    return JSON.stringify({ toggled: before !== after, barNow: bar && bar.getAttribute('aria-valuenow') });
  })()`);
  const s2 = JSON.parse(sub);
  check('線上可勾選子任務(含進度條)', s2.skip || s2.toggled, s2);

  const filt = await ev(`(() => {
    const total = APP_STATE.cards.length;
    document.getElementById('typeFilter').value = 'homework';
    document.getElementById('typeFilter').dispatchEvent(new Event('change'));
    const shown = document.querySelectorAll('.card').length;
    const allHomework = APP_STATE.cards.filter(c => c.type === 'homework').length;
    document.getElementById('resetFilterBtn').click();
    return JSON.stringify({ total, shown, allHomework,
      back: document.querySelectorAll('.card').length === total,
      summary: document.getElementById('filterSummary').hidden });
  })()`);
  const f2 = JSON.parse(filt);
  check('線上類型篩選與清除正常',
    f2.shown === f2.allHomework && f2.back && f2.summary === true, f2);

  // 復原要驗「剛做的那一步被還原」。子任務切換不改變卡片數量,
  // 所以這裡另外新增一張再復原,才驗得到真正的行為。
  const undoRes = await ev(`(() => {
    const n = APP_STATE.cards.length;
    openAddModal();
    document.getElementById('cardTitle').value = '復原驗證用';
    document.getElementById('cardForm').dispatchEvent(new Event('submit', { cancelable: true }));
    const afterAdd = APP_STATE.cards.length;
    const undoEnabled = !document.getElementById('undoBtn').disabled;
    const ok = undo();
    return JSON.stringify({ before: n, afterAdd, undoEnabled, ok, after: APP_STATE.cards.length });
  })()`);
  const u = JSON.parse(undoRes);
  check('線上復原可用', u.afterAdd === u.before + 1 && u.undoEnabled && u.ok && u.after === u.before, u);

  // 九種尺寸的版面
  await ev(`localStorage.clear()`);
  console.log('');
  for (const [name, w, h, touch] of SIZES) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: touch });
    await send('Page.navigate', { url: LIVE });
    await sleep(1400);
    const r = await ev(`JSON.stringify({
      vw: document.documentElement.clientWidth,
      overX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      cols: getComputedStyle(document.querySelector('.board')).gridTemplateColumns.split(' ').length,
      cardW: Math.round(document.querySelector('.card').getBoundingClientRect().width),
      btnMinH: (() => {
        const hs = [...document.querySelectorAll('.btn')]
          .map(b => Math.round(b.getBoundingClientRect().height))
          .filter(h => h > 0);              // 隱藏中的對話框按鈕不列入
        return hs.length ? Math.min(...hs) : null;
      })(),
      inputFont: parseFloat(getComputedStyle(document.getElementById('searchBox')).fontSize),
      tinyTargets: [...document.querySelectorAll('button, .card-menu-item')]
        .filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.height < 24; }).length,
    })`);
    const x = JSON.parse(r);
    const wantCols = w <= 640 ? 1 : (w <= 1024 ? 2 : 3);
    // 觸控尺寸(<= 1024px)按鈕必須 >= 44px;桌機維持緊湊的 36px
    const okTouch = touch
      ? (x.inputFont >= 16 && x.btnMinH !== null && x.btnMinH >= 44)
      : (x.btnMinH === null || x.btnMinH >= 36);
    const ok = x.overX <= 1 && x.cols === wantCols && x.tinyTargets === 0 && okTouch;
    if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  線上 ${name}` +
      `  欄=${x.cols}(應${wantCols}) 卡片寬=${x.cardW} 溢出=${x.overX}` +
      ` 按鈕高=${x.btnMinH} 輸入字級=${x.inputFont} 過小目標=${x.tinyTargets}`);
  }

  console.log(`\nLIVE_FAILURES ${fails}`);
  ws.close(); proc.kill();
  process.exitCode = fails > 0 ? 1 : 0;
})().catch(e => { console.error('HARNESS ERROR:', e.message); process.exit(1); });
