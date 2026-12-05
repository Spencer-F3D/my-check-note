// Behavioural test harness for index.html — drives real Chromium over CDP.
// Every CDP call has a timeout so a destroyed execution context cannot hang the run.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const CHROME = 'C:/Users/user/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';
// index.html sits two levels up (dsh-orchestration/tests/ -> project root)
const PAGE = 'file:///' + path.resolve(__dirname, '..', '..', 'index.html').replace(/\\/g, '/');
const PORT = 9341;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  [' + String(detail).slice(0, 160) + ']' : ''));
};

async function main() {
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--disable-extensions', '--allow-file-access-from-files',
    'about:blank'
  ], { stdio: 'ignore' });

  let target = null;
  for (let i = 0; i < 80; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(r => r.json());
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch (e) { /* not up yet */ }
    await sleep(250);
  }
  if (!target) { console.log('FATAL: chrome did not expose a page'); chrome.kill(); process.exit(2); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error('websocket failed'));
  });

  let msgId = 0;
  const pending = new Map();
  const pageErrors = [];

  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p.rej(new Error(JSON.stringify(m.error).slice(0, 200))) : p.res(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      pageErrors.push(d.exception ? d.exception.description : d.text);
    }
  };

  const send = (method, params = {}, timeoutMs = 8000) => new Promise((res, rej) => {
    const mid = ++msgId;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
    setTimeout(() => {
      if (pending.has(mid)) { pending.delete(mid); rej(new Error('TIMEOUT ' + method)); }
    }, timeoutMs);
  });

  await send('Runtime.enable');
  await send('Page.enable');
  // Desktop viewport — headless defaults to 800px wide, which trips the
  // responsive breakpoint and collapses the board to 2 columns.
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });
  // Stub alert/confirm before any page script runs: a native dialog blocks the
  // renderer and would hang every subsequent CDP call.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.alert = function(){}; window.confirm = function(){ return true; };`
  });

  // Evaluate with retry: after a navigation the old execution context is gone and
  // an evaluate issued too early fails instead of hanging (we set a timeout above).
  const evaluate = async (expr, attempts = 6) => {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      try {
        const r = await send('Runtime.evaluate', {
          expression: expr, returnByValue: true, awaitPromise: true, userGesture: true
        }, 6000);
        if (r.exceptionDetails) {
          throw new Error('EVAL: ' + (r.exceptionDetails.exception
            ? r.exceptionDetails.exception.description
            : r.exceptionDetails.text));
        }
        return r.result.value;
      } catch (e) {
        lastErr = e;
        if (!/TIMEOUT|context|Cannot find|undefined/i.test(e.message)) throw e;
        await sleep(250);
      }
    }
    throw new Error('evaluate failed after retries: ' + lastErr.message + ' :: ' + expr.slice(0, 80));
  };

  // Reload and wait until the app has actually re-initialised.
  const reload = async () => {
    await send('Page.navigate', { url: PAGE }).catch(() => {});
    for (let i = 0; i < 40; i++) {
      await sleep(200);
      try {
        const ok = await evaluate(`document.readyState === 'complete'
          && typeof APP_STATE !== 'undefined'
          && document.querySelectorAll('.column').length === 3`, 1);
        if (ok === true) return;
      } catch (e) { /* still loading */ }
    }
    throw new Error('page did not finish loading');
  };

  await reload();

  // =================================================== 1. structure
  check('page loads with no uncaught exception', pageErrors.length === 0,
    pageErrors.join(' | '));

  check('exactly 3 columns', (await evaluate(`document.querySelectorAll('.column').length`)) === 3);

  const statuses = await evaluate(
    `Array.from(document.querySelectorAll('.column')).map(c=>c.dataset.status).join(',')`);
  check('columns are todo,inProgress,done', statuses === 'todo,inProgress,done', statuses);

  check('no 待確認 text anywhere in the page',
    (await evaluate(`document.body.innerText.includes('待確認')`)) === false);
  check('no data-status="review" in markup',
    (await evaluate(`document.querySelectorAll('[data-status="review"]').length`)) === 0);
  check('stat-review element removed',
    (await evaluate(`document.getElementById('stat-review') === null`)) === true);
  check('grid is 3 columns',
    (await evaluate(`getComputedStyle(document.querySelector('.board')).gridTemplateColumns.split(' ').length`)) === 3);

  // =================================================== 2. add card
  const before = await evaluate(`APP_STATE.cards.length`);
  await evaluate(`
    document.getElementById('addCardBtn').click();
    document.getElementById('cardTitle').value = '測試卡片A';
    document.getElementById('cardDueDate').value = '2026-12-31';
    document.getElementById('cardPriority').value = 'high';
    document.getElementById('cardTags').value = '工作, 重要';
    document.getElementById('cardNotes').value = '一些備註';
    document.getElementById('cardForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await sleep(150);

  check('add card increments state',
    (await evaluate(`APP_STATE.cards.length`)) === before + 1);

  const newCard = await evaluate(`
    (()=>{const c=APP_STATE.cards.find(c=>c.title==='測試卡片A');
    return c?JSON.stringify({status:c.status,tags:c.tags,prio:c.priority}):'NOT FOUND';})()`);
  check('new card is todo with parsed tags',
    newCard.includes('"status":"todo"') && newCard.includes('工作'), newCard);

  check('card appears in the todo column',
    (await evaluate(`document.querySelectorAll('#list-todo .card').length`)) >= 1);

  check('modal closed after submit',
    (await evaluate(`!document.getElementById('cardModal').classList.contains('active')`)) === true);

  check('column counter updated',
    Number(await evaluate(`document.getElementById('count-todo').textContent`)) >= 1);

  // =================================================== 3. XSS
  await evaluate(`
    document.getElementById('addCardBtn').click();
    document.getElementById('cardTitle').value = '<img src=x onerror=window.__XSS__=1>';
    document.getElementById('cardForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  `);
  await sleep(300);
  check('card title escaped, no script execution',
    (await evaluate(`Boolean(window.__XSS__)`)) === false);
  check('no injected <img> element',
    (await evaluate(`document.querySelectorAll('#list-todo .card img').length`)) === 0);

  // =================================================== 4. persistence
  const beforeReload = await evaluate(`APP_STATE.cards.length`);
  await reload();
  check('cards persist across reload',
    (await evaluate(`APP_STATE.cards.length`)) === beforeReload,
    beforeReload + ' -> ' + await evaluate(`APP_STATE.cards.length`));

  // =================================================== 5. WIP limit
  await evaluate(`
    APP_STATE.cards.forEach(c=>c.status='todo');
    APP_STATE.wipLimit = 3;
    resetHistory(); render(); saveState();
  `);
  const wip = JSON.parse(await evaluate(`
    (()=>{
      const ids = APP_STATE.cards.slice(0,4).map(c=>c.id);
      const r = ids.map(id=>moveCard(id,'inProgress'));
      return JSON.stringify({
        results:r,
        inProgress: APP_STATE.cards.filter(c=>c.status==='inProgress').length
      });
    })()`));
  check('WIP limit blocks the 4th card',
    wip.inProgress === 3 && wip.results[3] === false, JSON.stringify(wip));
  check('WIP warning becomes visible',
    (await evaluate(`getComputedStyle(document.getElementById('wip-warning')).opacity !== '0'`)) === true);
  check('in-progress column flagged at limit',
    (await evaluate(`document.querySelector('.column[data-status="inProgress"]').classList.contains('at-limit')`)) === true);

  // =================================================== 6. undo
  const beforeUndo = await evaluate(`APP_STATE.cards.filter(c=>c.status==='inProgress').length`);
  await evaluate(`undo()`);
  await sleep(120);
  const afterUndo = await evaluate(`APP_STATE.cards.filter(c=>c.status==='inProgress').length`);
  check('undo reverts the last move', afterUndo === beforeUndo - 1, beforeUndo + ' -> ' + afterUndo);
  check('undo button enabled once history exists',
    (await evaluate(`document.getElementById('undoBtn').disabled`)) === false);

  await evaluate(`for(let i=0;i<6;i++) undo();`);
  await sleep(150);
  check('repeated undo does not crash',
    (await evaluate(`Array.isArray(APP_STATE.cards)`)) === true);
  check('undo button disabled at history start',
    (await evaluate(`document.getElementById('undoBtn').disabled`)) === true);

  // =================================================== 7. clear + undo
  await reload();
  await evaluate(`window.confirm = () => true;`);
  const beforeClear = await evaluate(`APP_STATE.cards.length`);
  await evaluate(`handleClearData()`);
  await sleep(150);
  check('clear empties the board',
    (await evaluate(`APP_STATE.cards.length`)) === 0, 'was ' + beforeClear);
  await evaluate(`undo()`);
  await sleep(150);
  check('undo restores cleared cards',
    (await evaluate(`APP_STATE.cards.length`)) === beforeClear);

  // =================================================== 8. empty persists
  await evaluate(`handleClearData()`);
  await sleep(150);
  await reload();
  check('cleared board stays empty after reload (no example revival)',
    (await evaluate(`APP_STATE.cards.length`)) === 0);

  // =================================================== 9. legacy migration
  await evaluate(`
    localStorage.setItem('weeklyTaskBoard', JSON.stringify({
      cards:[
        {id:'r1',title:'舊的待確認卡',status:'review',priority:'high',tags:[],notes:'',dueDate:'',createdAt:1,updatedAt:1},
        {id:'t1',title:'正常卡',status:'todo',priority:'low',tags:[],notes:'',dueDate:'',createdAt:1,updatedAt:1}
      ],
      wipLimit:3
    }));
  `);
  await reload();
  const migrated = await evaluate(
    `JSON.stringify(APP_STATE.cards.map(c=>({id:c.id,status:c.status})))`);
  check('legacy review card migrated to todo and kept',
    migrated.includes('"id":"r1"') && migrated.includes('"status":"todo"'), migrated);
  check('both legacy cards survived migration',
    (await evaluate(`APP_STATE.cards.length`)) === 2);

  // =================================================== 10. corrupt data
  // 這裡刻意分成兩種壞法,因為它們的處理方式不同,也都該被驗證:
  //
  //   (a) 單張卡片壞掉(缺 title/status)→ 只跳過那一張,其餘照常載入。
  //       這是「部分損壞」,不該讓使用者賠掉整本筆記本。
  //   (b) 整個 JSON 壞掉(無法解析)→ 才走「備份原始字串 + 載入範例資料」。
  await evaluate(`
    localStorage.setItem('weeklyTaskBoard', JSON.stringify({
      cards:[
        {id:'x'},
        {id:'ok1',title:'好卡片',status:'todo',priority:'low',tags:[],notes:'',dueDate:''}
      ],
      wipLimit:3,initialized:true
    }));
  `);
  await evaluate(`window.alert = () => {};`);
  await reload().catch(() => {});
  await sleep(400);
  check('corrupt storage recovers without crashing',
    (await evaluate(`Array.isArray(APP_STATE.cards)`)) === true);
  // 部分損壞:好卡片要留下來,壞卡片被隔離而不是拖垮全部
  check('single bad card does not wipe the whole board',
    (await evaluate(`APP_STATE.cards.length`)) === 1 &&
    (await evaluate(`APP_STATE.cards[0].id`)) === 'ok1',
    await evaluate(`JSON.stringify(APP_STATE.cards.map(c=>c.id))`));
  check('skipped bad card is backed up for recovery',
    (await evaluate(`localStorage.getItem('weeklyTaskBoard-invalid-backup') !== null`)) === true);

  // 完全無法解析的檔案 → 走備份原始字串那條路
  await evaluate(`
    localStorage.removeItem('weeklyTaskBoard-invalid-backup');
    localStorage.setItem('weeklyTaskBoard', '{"cards":[{"id":"x"');
  `);
  await reload().catch(() => {});
  await sleep(400);
  check('unparsable payload backed up before overwrite',
    (await evaluate(`localStorage.getItem('weeklyTaskBoard-corrupt-backup') !== null`)) === true);

  // =================================================== 11. local date
  await evaluate(`localStorage.removeItem('weeklyTaskBoard');
    localStorage.removeItem('weeklyTaskBoard-corrupt-backup');
    localStorage.removeItem('weeklyTaskBoard-invalid-backup');`);
  await reload();
  const dateInfo = JSON.parse(await evaluate(`
    (()=>{
      const now = new Date(), pad = n => String(n).padStart(2,'0');
      const today = now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
      const utc = new Date().toISOString().split('T')[0];
      return JSON.stringify({
        matchesLocal: getTodayDate() === today,
        today, localVsUtcDiffers: today !== utc,
        todayNotOverdue: !isOverdue(today),
        todayIsToday: isToday(today)
      });
    })()`));
  check('getTodayDate() returns the local date', dateInfo.matchesLocal === true,
    'local=' + dateInfo.today);
  check('today is not treated as overdue',
    dateInfo.todayNotOverdue === true && dateInfo.todayIsToday === true);

  // =================================================== 12. filters
  await reload();
  await evaluate(`
    document.getElementById('searchBox').value = 'zzz_nomatch_zzz';
    document.getElementById('searchBox').dispatchEvent(new Event('input',{bubbles:true}));
  `);
  await sleep(150);
  const filt = JSON.parse(await evaluate(`
    JSON.stringify({
      visible: document.querySelectorAll('.card').length,
      summaryHidden: document.getElementById('filterSummary').hidden,
      total: Number(document.getElementById('stat-total').textContent)
    })`));
  check('search hides non-matching cards', filt.visible === 0, JSON.stringify(filt));
  check('filter summary visible while filtering', filt.summaryHidden === false);
  check('stats still reflect all cards while filtering', filt.total > 0, 'total=' + filt.total);

  await evaluate(`resetFilters()`);
  await sleep(150);
  check('resetting filters restores cards',
    (await evaluate(`document.querySelectorAll('.card').length`)) > 0);

  // =================================================== 13. stale tag filter
  await evaluate(`
    APP_STATE.filters.tag = '不存在的標籤';
    APP_STATE.filters.search = '';
    render();
  `);
  await sleep(150);
  check('stale tag filter self-clears instead of blanking the board',
    (await evaluate(`APP_STATE.filters.tag`)) === '' &&
    (await evaluate(`document.querySelectorAll('.card').length`)) > 0);

  // =================================================== 14. keyboard
  await reload();
  const kb = await evaluate(`
    (()=>{
      const card = document.querySelector('#list-todo .card');
      if(!card) return JSON.stringify({error:'no card'});
      const id = card.dataset.cardId;
      const before = APP_STATE.cards.find(c=>c.id===id).status;
      card.focus();
      card.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
      const after = APP_STATE.cards.find(c=>c.id===id).status;
      return JSON.stringify({before, after});
    })()`);
  const kbObj = JSON.parse(kb);
  check('ArrowRight moves a card to the next column',
    kbObj.before === 'todo' && kbObj.after === 'inProgress', kb);

  const kb2 = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      const statusBefore = APP_STATE.cards.find(c=>c.id===id).status;
      card.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      return JSON.stringify({
        statusBefore,
        modalOpen: document.getElementById('cardModal').classList.contains('active'),
        editingId: document.getElementById('cardId').value
      });
    })()`);
  const kbObj2 = JSON.parse(kb2);
  check('Enter opens the edit modal for that card',
    kbObj2.modalOpen === true, kb2);

  // =================================================== 15. WIP input
  await evaluate(`
    (() => {
      const w = document.getElementById('wipLimitInput');
      w.value = '99';
      w.dispatchEvent(new Event('change',{bubbles:true}));
    })();
  `);
  await sleep(150);
  check('WIP input clamped to max 20',
    (await evaluate(`APP_STATE.wipLimit`)) === 20,
    'got ' + await evaluate(`APP_STATE.wipLimit`));

  await evaluate(`
    (() => {
      const w = document.getElementById('wipLimitInput');
      w.value = '0';
      w.dispatchEvent(new Event('change',{bubbles:true}));
    })();
  `);
  await sleep(150);
  check('WIP input clamped to min 1',
    (await evaluate(`APP_STATE.wipLimit`)) === 1,
    'got ' + await evaluate(`APP_STATE.wipLimit`));

  // =================================================== 16. no listener buildup
  await reload();
  const buildup = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      for(let i=0;i<10;i++) render();
      // clicking once must select exactly one card, not fire N times
      const card = document.querySelector('.card');
      card.click();
      return JSON.stringify({
        before,
        selected: APP_STATE.selectedCardId,
        cardId: card.dataset.cardId
      });
    })()`);
  const bu = JSON.parse(buildup);
  check('repeated render does not break click handling',
    bu.selected === bu.cardId, buildup);

  // =================================================== 17. card "more" menu
  await reload();
  await evaluate(`localStorage.clear()`);
  await reload();

  // --- 17a markup: every card has a visible, labelled menu button + menu
  const menuMarkup = await evaluate(`
    (()=>{
      const cards = Array.from(document.querySelectorAll('.card'));
      const bad = [];
      cards.forEach(card=>{
        const btn = card.querySelector('.card-menu-btn');
        const menu = card.querySelector('.card-menu');
        if(!btn){ bad.push('no button'); return; }
        if(!menu){ bad.push('no menu'); return; }
        if(!btn.getAttribute('aria-label')) bad.push('button has no aria-label');
        if(btn.getAttribute('aria-haspopup') !== 'menu') bad.push('aria-haspopup wrong');
        if(btn.getAttribute('aria-expanded') !== 'false') bad.push('aria-expanded not false initially');
        if(menu.hidden !== true) bad.push('menu not hidden initially');
        if(menu.getAttribute('role') !== 'menu') bad.push('menu role wrong');
        if(!menu.querySelector('[role="menuitem"]')) bad.push('no menuitems');
        const r = btn.getBoundingClientRect();
        if(r.width < 20 || r.height < 20) bad.push('button too small');
      });
      return JSON.stringify({cards:cards.length, bad, unique: new Set(bad).size});
    })()`);
  const menuMarkupObj = JSON.parse(menuMarkup);
  check('every card exposes a labelled 更多 button + role=menu',
    menuMarkupObj.cards > 0 && menuMarkupObj.bad.length === 0, menuMarkup);

  // --- 17b menu button is not clipped by the card container
  const clipCheck = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      // 若卡片太靠視窗底部,選單會自動向上翻轉(card-menu-up),
      // 這是產品行為而不是裁切問題;先捲動到卡片完整可見再開選單。
      card.scrollIntoView({block: 'center'});
      card.querySelector('.card-menu-btn').click();
      const menu = card.querySelector('.card-menu');
      const mr = menu.getBoundingClientRect();
      const visible = mr.width > 0 && mr.height > 0
        && menu.offsetParent !== null
        && getComputedStyle(menu).overflow !== 'hidden';
      const within = mr.top >= 0 && mr.left >= 0
        && mr.bottom <= window.innerHeight && mr.right <= window.innerWidth;
      const cardRect = card.getBoundingClientRect();
      return JSON.stringify({visible, within, cardTop:cardRect.top, menuTop:mr.top,
        menuH:mr.height, zIndex:getComputedStyle(menu).zIndex});
    })()`);
  const clipObj = JSON.parse(clipCheck);
  check('open menu is visible and not clipped by the card',
    clipObj.visible === true && clipObj.within === true
    && clipObj.zIndex !== 'auto', clipCheck);

  // --- 17c toggling: click opens, click again closes
  // Start from a known-closed state: 17b left a menu open.
  await evaluate(`closeAllCardMenus()`);
  const toggle = await evaluate(`
    (()=>{
      closeAllCardMenus();
      const card = document.querySelector('.card');
      const btn = card.querySelector('.card-menu-btn');
      const menu = card.querySelector('.card-menu');
      btn.click();
      const openState = {hidden:menu.hidden, expanded:btn.getAttribute('aria-expanded')};
      btn.click();
      const closedState = {hidden:menu.hidden, expanded:btn.getAttribute('aria-expanded')};
      return JSON.stringify({openState, closedState});
    })()`);
  const toggleObj = JSON.parse(toggle);
  check('menu toggles open/closed and aria-expanded tracks state',
    toggleObj.openState.hidden === false && toggleObj.openState.expanded === 'true'
    && toggleObj.closedState.hidden === true && toggleObj.closedState.expanded === 'false',
    toggle);

  // --- 17d clicking the menu button does not select the card
  const noSelect = await evaluate(`
    (()=>{
      APP_STATE.selectedCardId = null;
      render();
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      card.querySelector('.card-menu-btn').click();
      return JSON.stringify({selected:APP_STATE.selectedCardId, id,
        menuOpen: !card.querySelector('.card-menu').hidden});
    })()`);
  const noSelectObj = JSON.parse(noSelect);
  check('clicking 更多 does not select the card',
    noSelectObj.selected === null && noSelectObj.menuOpen === true, noSelect);

  // --- 17e opening one card's menu closes another's
  const single = await evaluate(`
    (()=>{
      const cards = Array.from(document.querySelectorAll('.card'));
      if(cards.length < 2) return JSON.stringify({error:'need 2 cards'});
      cards[0].querySelector('.card-menu-btn').click();
      cards[1].querySelector('.card-menu-btn').click();
      const open = document.querySelectorAll('.card-menu:not([hidden])').length;
      return JSON.stringify({open});
    })()`);
  check('only one menu is open at a time',
    JSON.parse(single).open === 1, single);

  // --- 17f clicking outside closes the menu
  const outside = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      card.querySelector('.card-menu-btn').click();
      document.body.click();
      const open = document.querySelectorAll('.card-menu:not([hidden])').length;
      const expanded = document.querySelectorAll('.card-menu-btn[aria-expanded="true"]').length;
      return JSON.stringify({open, expanded});
    })()`);
  const outsideObj = JSON.parse(outside);
  check('clicking outside closes any open menu',
    outsideObj.open === 0 && outsideObj.expanded === 0, outside);

  // --- 17g current status/priority are disabled in the menu
  const disabled = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      const c = APP_STATE.cards.find(x=>x.id===id);
      card.querySelector('.card-menu-btn').click();
      const items = Array.from(card.querySelectorAll('.card-menu-item'));
      const moveCur = items.find(b=>b.dataset.action === 'move:'+c.status);
      const priCur = items.find(b=>b.dataset.action === 'priority:'+c.priority);
      const moveOther = items.find(b=>b.dataset.action && b.dataset.action.startsWith('move:')
        && b.dataset.action !== 'move:'+c.status);
      const out = {status:c.status, priority:c.priority,
        curMoveDisabled: moveCur ? moveCur.disabled : null,
        curPriDisabled: priCur ? priCur.disabled : null,
        otherMoveDisabled: moveOther ? moveOther.disabled : null,
        itemCount: items.length};
      card.querySelector('.card-menu-btn').click();
      return JSON.stringify(out);
    })()`);
  const disObj = JSON.parse(disabled);
  check('current status/priority items are disabled, others enabled',
    disObj.curMoveDisabled === true && disObj.curPriDisabled === true
    && disObj.otherMoveDisabled === false, disabled);

  // --- 17h menu shows all three statuses and all three priorities
  const coverage = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      card.querySelector('.card-menu-btn').click();
      const actions = Array.from(card.querySelectorAll('.card-menu-item'))
        .map(b=>b.dataset.action);
      card.querySelector('.card-menu-btn').click();
      return JSON.stringify({actions});
    })()`);
  const covObj = JSON.parse(coverage);
  const wanted = ['edit','move:todo','move:inProgress','move:done',
    'priority:high','priority:medium','priority:low','duplicate','delete'];
  check('menu offers edit / move to 3 columns / 3 priorities / duplicate / delete',
    wanted.every(w => covObj.actions.includes(w)), coverage);

  // --- 17i "移動到" moves the card without dragging
  const moveViaMenu = await evaluate(`
    (()=>{
      localStorage.clear();
      return 'cleared';
    })()`);
  await reload();
  const moved = await evaluate(`
    (()=>{
      const card = document.querySelector('#list-todo .card');
      if(!card) return JSON.stringify({error:'no todo card'});
      const id = card.dataset.cardId;
      const before = APP_STATE.cards.find(c=>c.id===id).status;
      card.querySelector('.card-menu-btn').click();
      const item = card.querySelector('[data-action="move:done"]');
      item.click();
      const after = APP_STATE.cards.find(c=>c.id===id).status;
      return JSON.stringify({before, after, menuOpen:
        document.querySelectorAll('.card-menu:not([hidden])').length});
    })()`);
  const movedObj = JSON.parse(moved);
  check('menu "移動到" changes the card status',
    movedObj.before === 'todo' && movedObj.after === 'done', moved);

  // --- 17j priority change via menu
  const priChange = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      const before = APP_STATE.cards.find(c=>c.id===id).priority;
      card.querySelector('.card-menu-btn').click();
      card.querySelector('[data-action="priority:high"]').click();
      const after = APP_STATE.cards.find(c=>c.id===id).priority;
      const badge = document.querySelector('.card[data-card-id="'+id+'"] .priority-badge');
      return JSON.stringify({before, after, badge: badge ? badge.textContent.trim() : null});
    })()`);
  const priObj = JSON.parse(priChange);
  check('menu changes priority and the badge updates',
    priObj.after === 'high' && priObj.badge === '高', priChange);

  // --- 17k duplicate card
  const dup = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      const card = document.querySelector('.card');
      const src = APP_STATE.cards.find(c=>c.id===card.dataset.cardId);
      const srcTitle = src.title, srcStatus = src.status;
      card.querySelector('.card-menu-btn').click();
      card.querySelector('[data-action="duplicate"]').click();
      const after = APP_STATE.cards.length;
      const copies = APP_STATE.cards.filter(c=>c.title===srcTitle && c.id!==src.id);
      return JSON.stringify({before, after, copyCount:copies.length,
        copyStatus: copies[0] ? copies[0].status : null, srcStatus});
    })()`);
  const dupObj = JSON.parse(dup);
  check('menu duplicates a card into the same column',
    dupObj.after === dupObj.before + 1 && dupObj.copyCount === 1
    && dupObj.copyStatus === dupObj.srcStatus, dup);

  // --- 17l duplicate in 進行中 respects the WIP limit
  const dupWip = await evaluate(`
    (()=>{
      APP_STATE.cards.forEach(c=>{ if(c.status==='inProgress') c.status='todo'; });
      APP_STATE.wipLimit = 1;
      // put exactly one card in inProgress
      const first = APP_STATE.cards[0];
      first.status = 'inProgress';
      commitChange(()=>{});
      render();
      const inProg = Array.from(document.querySelectorAll('#list-inProgress .card'));
      if(!inProg.length) return JSON.stringify({error:'no inProgress card'});
      const before = APP_STATE.cards.length;
      inProg[0].querySelector('.card-menu-btn').click();
      inProg[0].querySelector('[data-action="duplicate"]').click();
      return JSON.stringify({before, after: APP_STATE.cards.length,
        limit: APP_STATE.wipLimit});
    })()`);
  const dupWipObj = JSON.parse(dupWip);
  check('duplicate into a full 進行中 column is blocked',
    dupWipObj.after === dupWipObj.before, dupWip);

  // --- 17m delete via menu (confirm auto-accepted by stub)
  await evaluate(`APP_STATE.wipLimit = 3;`);
  const del = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      card.querySelector('.card-menu-btn').click();
      card.querySelector('[data-action="delete"]').click();
      const after = APP_STATE.cards.length;
      return JSON.stringify({before, after,
        gone: !APP_STATE.cards.some(c=>c.id===id),
        undoEnabled: !document.getElementById('undoBtn').disabled});
    })()`);
  const delObj = JSON.parse(del);
  check('menu delete removes the card and enables undo',
    delObj.after === delObj.before - 1 && delObj.gone === true
    && delObj.undoEnabled === true, del);

  // --- 17n undo restores a menu deletion
  const undone = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      undo();
      return JSON.stringify({before, after: APP_STATE.cards.length});
    })()`);
  const undoneObj = JSON.parse(undone);
  check('Ctrl+Z equivalent restores the menu-deleted card',
    undoneObj.after === undoneObj.before + 1, undone);

  // --- 17o undo restores a menu move
  const undoMove = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      const st0 = APP_STATE.cards.find(c=>c.id===id).status;
      const target = st0 === 'done' ? 'todo' : 'done';
      card.querySelector('.card-menu-btn').click();
      card.querySelector('[data-action="move:'+target+'"]').click();
      const st1 = APP_STATE.cards.find(c=>c.id===id).status;
      undo();
      const st2 = APP_STATE.cards.find(c=>c.id===id).status;
      return JSON.stringify({st0, st1, st2});
    })()`);
  const undoMoveObj = JSON.parse(undoMove);
  check('menu move is undoable',
    undoMoveObj.st1 !== undoMoveObj.st0 && undoMoveObj.st2 === undoMoveObj.st0, undoMove);

  // --- 17p keyboard: Enter on the button opens the menu
  const kbOpen = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const btn = card.querySelector('.card-menu-btn');
      btn.focus();
      btn.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
      const menu = card.querySelector('.card-menu');
      return JSON.stringify({hidden:menu.hidden, expanded:btn.getAttribute('aria-expanded')});
    })()`);
  const kbOpenObj = JSON.parse(kbOpen);
  check('keyboard Enter opens the menu',
    kbOpenObj.hidden === false && kbOpenObj.expanded === 'true', kbOpen);

  // --- 17q keyboard: ArrowDown moves focus between items, Escape closes
  const kbNav = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const items = Array.from(card.querySelectorAll('.card-menu-item:not([disabled])'));
      items[0].focus();
      items[0].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
      const focusedAfterDown = document.activeElement === items[1];
      items[1].dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
      const menu = card.querySelector('.card-menu');
      const btn = card.querySelector('.card-menu-btn');
      return JSON.stringify({focusedAfterDown, menuHidden:menu.hidden,
        focusBackOnBtn: document.activeElement === btn});
    })()`);
  const kbNavObj = JSON.parse(kbNav);
  check('keyboard ArrowDown moves inside the menu, Escape closes and refocuses the button',
    kbNavObj.focusedAfterDown === true && kbNavObj.menuHidden === true
    && kbNavObj.focusBackOnBtn === true, kbNav);

  // --- 17r Escape with menu open does not also close the (closed) modal
  const escPriority = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      card.querySelector('.card-menu-btn').click();
      const modalBefore = document.getElementById('cardModal').classList.contains('active');
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
      return JSON.stringify({modalBefore,
        menuOpen: document.querySelectorAll('.card-menu:not([hidden])').length,
        modalAfter: document.getElementById('cardModal').classList.contains('active')});
    })()`);
  const escObj = JSON.parse(escPriority);
  check('Escape closes the menu first (modal untouched)',
    escObj.menuOpen === 0 && escObj.modalBefore === escObj.modalAfter, escPriority);

  // --- 17s edit item opens the modal for that card
  const editViaMenu = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      const id = card.dataset.cardId;
      card.querySelector('.card-menu-btn').click();
      card.querySelector('[data-action="edit"]').click();
      return JSON.stringify({
        modalOpen: document.getElementById('cardModal').classList.contains('active'),
        editingId: document.getElementById('cardId').value, id});
    })()`);
  const editObj = JSON.parse(editViaMenu);
  check('menu "編輯" opens the edit modal for that card',
    editObj.modalOpen === true && editObj.editingId === editObj.id, editViaMenu);
  await evaluate(`closeModal()`);

  // --- 17t menu state does not survive a re-render
  const resetOnRender = await evaluate(`
    (()=>{
      const card = document.querySelector('.card');
      card.querySelector('.card-menu-btn').click();
      const openBefore = document.querySelectorAll('.card-menu:not([hidden])').length;
      render();
      const openAfter = document.querySelectorAll('.card-menu:not([hidden])').length;
      const expandedAfter = document.querySelectorAll('.card-menu-btn[aria-expanded="true"]').length;
      return JSON.stringify({openBefore, openAfter, expandedAfter});
    })()`);
  const resetObj = JSON.parse(resetOnRender);
  check('re-render resets menu to closed with no stale aria-expanded',
    resetObj.openBefore === 1 && resetObj.openAfter === 0
    && resetObj.expandedAfter === 0, resetOnRender);

  // --- 17u menu works while a filter is active
  // 搜尋有 150ms debounce(連續輸入合併成一次重繪),所以每次改完關鍵字
  // 都要等重繪落地再讀 DOM,不能在同一個同步區塊裡立刻量。
  await evaluate(`
    (()=>{
      const input = document.getElementById('searchBox');
      input.value = 'zzzz-no-match';
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
  await sleep(260);
  const filteredNone = await evaluate(`document.querySelectorAll('.card').length`);

  await evaluate(`
    (()=>{
      const input = document.getElementById('searchBox');
      input.value = '';
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
  await sleep(260);
  const filteredInfo = await evaluate(`
    (()=>{
      const some = document.querySelectorAll('.card').length;
      const card = document.querySelector('.card');
      card.querySelector('.card-menu-btn').click();
      const canOpen = card.querySelector('.card-menu').hidden === false;
      card.querySelector('.card-menu-btn').click();
      return JSON.stringify({some, canOpen});
    })()`);
  const filteredObj = JSON.parse(filteredInfo);
  filteredObj.none = filteredNone;
  check('menu still works after filtering',
    filteredObj.none === 0 && filteredObj.some > 0 && filteredObj.canOpen === true,
    JSON.stringify(filteredObj));

  // --- 17v menu item count is exactly 9 and stable across renders
  const stability = await evaluate(`
    (()=>{
      const counts = [];
      for(let i=0;i<3;i++){
        render();
        counts.push(document.querySelector('.card').querySelectorAll('.card-menu-item').length);
      }
      return JSON.stringify({counts});
    })()`);
  const stabObj = JSON.parse(stability);
  check('menu item count is stable at 9 across re-renders',
    stabObj.counts.every(c => c === 9), stability);

  // =================================================== 18. student layer + contest rule
  await evaluate(`localStorage.clear()`);
  await reload();
  await sleep(120);

  // --- 18a 範例資料是學生情境的五大類型, 不是自由工作者資料
  const seedInfo = await evaluate(`
    (()=>{
      const types = APP_STATE.cards.map(c => c.type);
      return JSON.stringify({
        count: APP_STATE.cards.length,
        types: types,
        hasSuite: types.indexOf('exam') >= 0 && types.indexOf('contest') >= 0
          && types.indexOf('report') >= 0 && types.indexOf('homework') >= 0,
        allNormalized: types.every(t => ['exam','contest','report','homework','other'].indexOf(t) >= 0)
      });
    })()`);
  const seedObj = JSON.parse(seedInfo);
  check('example data covers 測驗/比賽/報告/功課 four types',
    seedObj.count >= 4 && seedObj.hasSuite === true && seedObj.allNormalized === true, seedInfo);

  // --- 18b 類型徽章同時有圖示與文字, 不只是顏色
  const badgeInfo = await evaluate(`
    (()=>{
      const badges = Array.from(document.querySelectorAll('.type-badge'));
      const bad = [];
      badges.forEach(b=>{
        const icon = b.querySelector('[aria-hidden="true"]');
        if(!icon || !icon.textContent.trim()) bad.push('no icon');
        const label = b.textContent.replace(icon ? icon.textContent : '', '').trim();
        if(!label) bad.push('no label');
        if(!/^type-(exam|contest|report|homework|other)$/.test(Array.from(b.classList).join(' ').split(' ').filter(c=>c.indexOf('type-')===0 && c!=='type-badge').join(' '))) bad.push('no type class');
      });
      return JSON.stringify({count: badges.length, bad: bad.slice(0,5)});
    })()`);
  const badgeObj = JSON.parse(badgeInfo);
  check('every card shows a type badge with icon + text',
    badgeObj.count > 0 && badgeObj.bad.length === 0, badgeInfo);

  // --- 18c 相對期限文字(今天/明天/剩 N 天/已逾期)
  const countdownInfo = await evaluate(`
    (()=>{
      const texts = Array.from(document.querySelectorAll('.card-countdown')).map(e=>e.textContent.trim());
      const isNum = v => v.length > 0 && '0123456789'.indexOf(v[0]) >= 0
        && v.split('').every(ch => '0123456789'.indexOf(ch) >= 0);
      const okShape = texts.every(t => {
        if (t === '今天' || t === '明天') return true;
        if (t.indexOf('剩 ') === 0 && t.slice(-2) === ' 天') return isNum(t.slice(2, -2));
        if (t.indexOf('已逾期 ') === 0 && t.slice(-2) === ' 天') return isNum(t.slice(4, -2));
        return false;
      });
      return JSON.stringify({texts: texts, okShape: okShape});
    })()`);
  const countdownObj = JSON.parse(countdownInfo);
  check('due dates also show a relative countdown in Chinese',
    countdownObj.texts.length > 0 && countdownObj.okShape === true, countdownInfo);

  // --- 18d 相對倒數沒有取代原有的逾期標記
  const dueStillThere = await evaluate(`
    JSON.stringify({
      dueChips: document.querySelectorAll('.card-due').length,
      hasOverdueClass: !!document.querySelector('.card-due.overdue')
    })`);
  const dueObj = JSON.parse(dueStillThere);
  check('relative countdown sits next to the original due chip',
    dueObj.dueChips > 0, dueStillThere);

  // --- 18e 今日焦點:最多 3 張, 不含已完成, 每張都有理由
  const focusInfo = await evaluate(`
    (()=>{
      const items = Array.from(document.querySelectorAll('.focus-item'));
      const titleOf = el => el.querySelector('.focus-item-title');
      const doneTitles = APP_STATE.cards.filter(c=>c.status==='done').map(c=>c.title);
      const leak = items.filter(el => {
        const t = titleOf(el) ? titleOf(el).textContent.trim() : '';
        return doneTitles.indexOf(t) >= 0;
      }).length;
      const noReason = items.filter(el => {
        const why = el.querySelector('.focus-item-why');
        return !why || !why.textContent.trim();
      }).length;
      return JSON.stringify({count: items.length, leak, noReason});
    })()`);
  const focusObj = JSON.parse(focusInfo);
  check('今日焦點 shows at most 3 actionable cards, each with a reason',
    focusObj.count > 0 && focusObj.count <= 3 && focusObj.leak === 0 && focusObj.noReason === 0,
    focusInfo);

  // --- 18f 今日焦點的理由不提報名
  const focusText = await evaluate(`document.getElementById('focusList').textContent`);
  check('今日焦點 reasons never mention 報名', /報名/.test(focusText) === false, focusText);

  // --- 18g 點焦點卡可以跳到該卡片
  const jumpInfo = await evaluate(`
    (()=>{
      const item = document.querySelector('.focus-item');
      if(!item) return JSON.stringify({skipped:true});
      const id = item.dataset.focusCardId;
      item.click();
      const selected = APP_STATE.selectedCardId;
      const focused = document.activeElement && document.activeElement.dataset
        ? document.activeElement.dataset.cardId : null;
      return JSON.stringify({id, selected, focused});
    })()`);
  await sleep(80);
  const jumpObj = JSON.parse(jumpInfo);
  check('clicking a 今日焦點 item selects and focuses that card',
    jumpObj.skipped === true || (jumpObj.selected === jumpObj.id), jumpInfo);

  // --- 18h 本週負荷有數字且與 computeWorkload 一致
  const workloadInfo = await evaluate(`
    (()=>{
      const w = computeWorkload();
      const shown = document.getElementById('workloadHours').textContent.trim();
      const expected = formatMinutes(w.total);
      return JSON.stringify({computed: w.total, shown, expected, match: shown === expected,
        detail: document.getElementById('workloadDetail').textContent.trim()});
    })()`);
  const workloadObj = JSON.parse(workloadInfo);
  check('本週負荷 number matches computeWorkload()',
    workloadObj.match === true, workloadInfo);

  // --- 18i 完成卡片不計入負荷
  const workloadDone = await evaluate(`
    (()=>{
      const before = computeWorkload().total;
      const card = APP_STATE.cards.find(c => c.status !== 'done' && c.estimateMin > 0);
      if(!card) return JSON.stringify({skipped:true});
      const id = card.id;
      commitChange(() => {
        const c = APP_STATE.cards.find(x => x.id === id);
        c.status = 'done';
        c.updatedAt = Date.now();
      });
      const after = computeWorkload().total;
      undo();
      return JSON.stringify({before, after, dropped: after < before});
    })()`);
  const workloadDoneObj = JSON.parse(workloadDone);
  check('marking a card done removes its hours from 本週負荷',
    workloadDoneObj.skipped === true || workloadDoneObj.dropped === true, workloadDone);

  // --- 18j 類型篩選選項帶件數
  const typeFilterInfo = await evaluate(`
    (()=>{
      const opts = Array.from(document.getElementById('typeFilter').options)
        .map(o => o.value + '|' + o.textContent.trim())
        .filter(s => s.split('|')[0] !== '');
      const bad = opts.filter(s => {
        const txt = s.split('|')[1];
        if (txt.slice(-1) !== ')') return true;
        const open = txt.lastIndexOf('(');
        if (open < 0) return true;
        const inner = txt.slice(open + 1, -1);
        return inner.length === 0 || !inner.split('').every(ch => '0123456789'.indexOf(ch) >= 0);
      });
      return JSON.stringify({opts, bad});
    })()`);
  const typeFilterObj = JSON.parse(typeFilterInfo);
  check('type filter options carry per-type counts',
    typeFilterObj.opts.length >= 5 && typeFilterObj.bad.length === 0, typeFilterInfo);

  // --- 18k 類型篩選真的只留下該類型
  const typeFilterApply = await evaluate(`
    (()=>{
      const sel = document.getElementById('typeFilter');
      const target = 'homework';
      sel.value = target;
      sel.dispatchEvent(new Event('change', {bubbles:true}));
      const visible = Array.from(document.querySelectorAll('.card')).length;
      const allMatch = Array.from(document.querySelectorAll('.card')).every(c => {
        const rec = APP_STATE.cards.find(x => x.id === c.dataset.cardId);
        return rec && normalizeType(rec.type) === target;
      });
      const total = APP_STATE.cards.length;
      resetFilters();
      return JSON.stringify({visible, allMatch, total,
        after: document.querySelectorAll('.card').length});
    })()`);
  const typeFilterApplyObj = JSON.parse(typeFilterApply);
  check('filtering by type keeps only that type and reset restores all',
    typeFilterApplyObj.allMatch === true
    && typeFilterApplyObj.visible < typeFilterApplyObj.total
    && typeFilterApplyObj.after === typeFilterApplyObj.total, typeFilterApply);

  // --- 18l 子任務進度條有 ARIA 數值且正確
  const progressInfo = await evaluate(`
    (()=>{
      const bars = Array.from(document.querySelectorAll('.subtask-bar[role="progressbar"]'));
      const bad = bars.filter(b => {
        const now = Number(b.getAttribute('aria-valuenow'));
        const max = Number(b.getAttribute('aria-valuemax'));
        return !(max > 0) || isNaN(now) || now < 0 || now > max
          || b.getAttribute('aria-valuemin') !== '0'
          || !b.getAttribute('aria-label');
      }).length;
      return JSON.stringify({bars: bars.length, bad});
    })()`);
  const progressObj = JSON.parse(progressInfo);
  check('subtask progressbars expose valid aria-valuenow/max',
    progressObj.bars > 0 && progressObj.bad === 0, progressInfo);

  // --- 18m 勾選子任務會更新進度且可 Ctrl+Z 復原
  const subtaskToggle = await evaluate(`
    (()=>{
      const card = APP_STATE.cards.find(c => (c.subtasks||[]).some(s => !s.done));
      if(!card) return JSON.stringify({skipped:true});
      const sub = card.subtasks.find(s => !s.done);
      const beforeDone = card.subtasks.filter(s => s.done).length;
      const cardEl = document.querySelector('.card[data-card-id="' + card.id + '"]');
      const box = cardEl.querySelector('input[data-subtask-id="' + sub.id + '"]');
      if(!box) return JSON.stringify({skipped:true, reason:'no checkbox'});
      box.click();
      const afterCard = APP_STATE.cards.find(c => c.id === card.id);
      const afterDone = afterCard.subtasks.filter(s => s.done).length;
      undo();
      const undoneDone = APP_STATE.cards.find(c => c.id === card.id)
        .subtasks.filter(s => s.done).length;
      return JSON.stringify({beforeDone, afterDone, undoneDone});
    })()`);
  await sleep(80);
  const subtaskToggleObj = JSON.parse(subtaskToggle);
  check('ticking a subtask updates progress, undo reverts it',
    subtaskToggleObj.skipped === true
    || (subtaskToggleObj.afterDone === subtaskToggleObj.beforeDone + 1
        && subtaskToggleObj.undoneDone === subtaskToggleObj.beforeDone), subtaskToggle);

  // --- 18n 勾選子任務不會選取卡片
  const subtaskNoSelect = await evaluate(`
    (()=>{
      APP_STATE.selectedCardId = null;
      render();
      const card = APP_STATE.cards.find(c => (c.subtasks||[]).length && c.status !== 'done')
        || APP_STATE.cards.find(c => (c.subtasks||[]).length);
      if(!card) return JSON.stringify({skipped:true});
      const sub = card.subtasks[0];
      const box = document.querySelector('.card[data-card-id="' + card.id + '"] input[data-subtask-id="' + sub.id + '"]');
      if(!box) return JSON.stringify({skipped:true});
      box.click();
      const sel = APP_STATE.selectedCardId;
      undo();
      return JSON.stringify({sel});
    })()`);
  await sleep(80);
  const subtaskNoSelectObj = JSON.parse(subtaskNoSelect);
  check('ticking a subtask does not select the card',
    subtaskNoSelectObj.skipped === true || subtaskNoSelectObj.sel === null, subtaskNoSelect);

  // --- 18o 批量新增:多行貼上, 整批一次復原
  const bulkInfo = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      openBulkModal();
      const NL = String.fromCharCode(10);
      document.getElementById('bulkText').value =
        ['數學練習 5.1', '', '  英文默書  ', '常識工作紙', ''].join(NL);
      document.getElementById('bulkType').value = 'homework';
      syncBulkTypeVisibility();
      document.getElementById('bulkSubject').value = '測試科目';
      document.getElementById('bulkForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
      const after = APP_STATE.cards.length;
      const added = APP_STATE.cards.slice(before);
      const titles = added.map(c => c.title);
      undo();
      const afterUndo = APP_STATE.cards.length;
      return JSON.stringify({before, after, titles, afterUndo,
        modalClosed: !document.getElementById('bulkModal').classList.contains('active')});
    })()`);
  await sleep(80);
  const bulkObj = JSON.parse(bulkInfo);
  check('bulk add creates one card per non-blank line',
    bulkObj.after === bulkObj.before + 3 && bulkObj.titles.length === 3, bulkInfo);
  check('bulk add is a single undo step',
    bulkObj.afterUndo === bulkObj.before, bulkInfo);

  // --- 18p 批量新增套用共同類型/科目
  const bulkCommon = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      openBulkModal();
      document.getElementById('bulkText').value = ['甲', '乙'].join(String.fromCharCode(10));
      document.getElementById('bulkType').value = 'report';
      document.getElementById('bulkSubject').value = '歷史';
      document.getElementById('bulkDueDate').value = '2026-12-01';
      document.getElementById('bulkForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
      const added = APP_STATE.cards.slice(before);
      const ok = added.every(c => c.type === 'report' && c.subject === '歷史' && c.dueDate === '2026-12-01');
      undo();
      return JSON.stringify({added: added.length, ok});
    })()`);
  const bulkCommonObj = JSON.parse(bulkCommon);
  check('bulk add applies the shared type/subject/due date',
    bulkCommonObj.added === 2 && bulkCommonObj.ok === true, bulkCommon);

  // --- 18q 批量新增超過 50 行會被拒絕
  const bulkLimit = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      const lines = [];
      for(let i=0;i<51;i++) lines.push('項目 ' + (i+1));
      openBulkModal();
      document.getElementById('bulkText').value = lines.join(String.fromCharCode(10));
      document.getElementById('bulkType').value = 'homework';
      document.getElementById('bulkForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
      const after = APP_STATE.cards.length;
      const stillOpen = document.getElementById('bulkModal').classList.contains('active');
      closeBulkModal();
      return JSON.stringify({before, after, stillOpen, max: MAX_BULK_LINES});
    })()`);
  await sleep(80);
  const bulkLimitObj = JSON.parse(bulkLimit);
  check('bulk add rejects more than MAX_BULK_LINES lines',
    bulkLimitObj.after === bulkLimitObj.before && bulkLimitObj.stillOpen === true, bulkLimit);

  // --- 18r 未報名的比賽不得建立卡片
  const contestReject = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      openAddModal();
      document.getElementById('cardType').value = 'contest';
      document.getElementById('cardType').dispatchEvent(new Event('change', {bubbles:true}));
      document.getElementById('cardTitle').value = '未報名的比賽';
      document.getElementById('cardRegistered').checked = false;
      document.getElementById('cardForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
      const after = APP_STATE.cards.length;
      const created = APP_STATE.cards.filter(c => c.title === '未報名的比賽').length;
      return JSON.stringify({before, after, created,
        modalOpen: document.getElementById('cardModal').classList.contains('active')});
    })()`);
  await sleep(120);
  const contestRejectObj = JSON.parse(contestReject);
  check('an unregistered contest cannot be written to the board',
    contestRejectObj.after === contestRejectObj.before && contestRejectObj.created === 0, contestReject);
  check('rejecting an unregistered contest explains why and keeps the dialog open',
    contestRejectObj.modalOpen === true, contestReject);

  const contestMsg = await evaluate(`document.getElementById('liveRegion').textContent`);
  check('the rejection message tells the user the card was not saved',
    /不會寫入看板/.test(contestMsg) === true, contestMsg);

  // --- 18s 勾選已報名後就能寫入
  const contestAccept = await evaluate(`
    (()=>{
      document.getElementById('cardRegistered').checked = true;
      document.getElementById('cardForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
      const created = APP_STATE.cards.filter(c => c.title === '未報名的比賽');
      const rec = created[0];
      const closed = !document.getElementById('cardModal').classList.contains('active');
      undo();
      return JSON.stringify({created: created.length, closed,
        type: rec ? rec.type : null, registered: rec ? rec.registered : null});
    })()`);
  await sleep(80);
  const contestAcceptObj = JSON.parse(contestAccept);
  check('a registered contest is written with registered=true',
    contestAcceptObj.created === 1 && contestAcceptObj.closed === true
    && contestAcceptObj.type === 'contest' && contestAcceptObj.registered === true, contestAccept);

  // --- 18t 非比賽類型不顯示報名勾選
  const typeVisibility = await evaluate(`
    (()=>{
      openAddModal();
      const group = document.getElementById('registeredGroup');
      const results = [];
      ['other','exam','report','homework','contest'].forEach(t => {
        document.getElementById('cardType').value = t;
        document.getElementById('cardType').dispatchEvent(new Event('change', {bubbles:true}));
        results.push(t + ':' + (group.hidden ? 'hidden' : 'shown'));
      });
      closeModal();
      return JSON.stringify({results});
    })()`);
  const typeVisObj = JSON.parse(typeVisibility);
  const onlyContestShown = typeVisObj.results.filter(r => r.indexOf(':shown') >= 0).length === 1
    && typeVisObj.results.filter(r => r.indexOf(':shown') >= 0)[0].indexOf('contest') === 0;
  check('the 我已報名 checkbox only appears for contest cards',
    onlyContestShown === true, typeVisibility);

  // --- 18u 編輯既有卡片不可以把比賽改成未報名
  const editReject = await evaluate(`
    (()=>{
      const card = APP_STATE.cards.find(c => c.type === 'contest' && c.registered === true);
      if(!card) return JSON.stringify({skipped:true});
      openEditModal(card.id);
      document.getElementById('cardRegistered').checked = false;
      document.getElementById('cardForm').dispatchEvent(new Event('submit', {cancelable:true, bubbles:true}));
      const stillRegistered = APP_STATE.cards.find(c => c.id === card.id).registered;
      const modalOpen = document.getElementById('cardModal').classList.contains('active');
      closeModal();
      return JSON.stringify({stillRegistered, modalOpen});
    })()`);
  await sleep(120);
  const editRejectObj = JSON.parse(editReject);
  check('an existing contest cannot be edited into an unregistered one',
    editRejectObj.skipped === true
    || (editRejectObj.stillRegistered === true && editRejectObj.modalOpen === true), editReject);

  // --- 18v 頁面上完全沒有報名截止相關字樣
  const forbidden = await evaluate(`
    (()=>{
      const hay = document.body.innerText + ' ' + document.body.innerHTML;
      const terms = ['報名截止','報名到期','報名倒數','報名還剩','registrationDeadline','registerDeadline','regDeadline'];
      const hit = terms.filter(t => hay.indexOf(t) >= 0);
      const ariaHay = Array.from(document.querySelectorAll('[aria-label]'))
        .map(e => e.getAttribute('aria-label')).join(' ');
      const ariaHit = terms.filter(t => ariaHay.indexOf(t) >= 0);
      return JSON.stringify({hit, ariaHit});
    })()`);
  const forbiddenObj = JSON.parse(forbidden);
  check('no 報名截止 wording anywhere in text, markup or aria-labels',
    forbiddenObj.hit.length === 0 && forbiddenObj.ariaHit.length === 0, forbidden);

  // --- 18w 舊資料沒有 registered 欄位時視為已報名, 卡片不會消失
  const legacy = await evaluate(`
    (()=>{
      const legacyCards = [{
        id: 'legacy-contest-1', title: '舊版比賽卡片', dueDate: '2026-12-20',
        priority: 'high', tags: [], notes: '', type: 'contest', subject: '電腦',
        estimateMin: 60, subtasks: [], status: 'todo',
        createdAt: Date.now(), updatedAt: Date.now()
      }, {
        id: 'legacy-plain-1', title: '舊版一般卡片', dueDate: '2026-12-21',
        priority: 'medium', tags: [], notes: '', status: 'inProgress',
        createdAt: Date.now(), updatedAt: Date.now()
      }];
      localStorage.setItem('weeklyTaskBoard', JSON.stringify({
        cards: legacyCards, wipLimit: 5, initialized: true, version: 2
      }));
      return JSON.stringify({seeded: legacyCards.length});
    })()`);
  await reload();
  await sleep(120);
  const legacyInfo = await evaluate(`
    (()=>{
      const a = APP_STATE.cards.find(c => c.id === 'legacy-contest-1');
      const b = APP_STATE.cards.find(c => c.id === 'legacy-plain-1');
      return JSON.stringify({
        total: APP_STATE.cards.length,
        contestRegistered: a ? a.registered : 'missing',
        contestType: a ? a.type : 'missing',
        plainType: b ? b.type : 'missing',
        plainRegistered: b ? b.registered : 'missing',
        plainStatus: b ? b.status : 'missing'
      });
    })()`);
  const legacyObj = JSON.parse(legacyInfo);
  check('legacy contest cards load as registered and are not dropped',
    legacyObj.total === 2 && legacyObj.contestRegistered === true
    && legacyObj.contestType === 'contest', legacyInfo);
  check('legacy cards without student fields still load with safe defaults',
    legacyObj.plainType === 'other' && legacyObj.plainRegistered === false, legacyInfo);

  // --- 18y 儲存資料中明確標記 registered:false 的比賽卡不得回到看板
  await evaluate(`
    (()=>{
      const cards = [{
        id: 'unregistered-contest-1', title: '沒報名的比賽', dueDate: '2026-12-31',
        priority: 'high', tags: [], notes: '', type: 'contest', subject: '電腦',
        estimateMin: 90, registered: false, subtasks: [], status: 'todo',
        createdAt: Date.now(), updatedAt: Date.now()
      }, {
        id: 'registered-contest-1', title: '已報名的比賽', dueDate: '2026-12-30',
        priority: 'high', tags: [], notes: '', type: 'contest', subject: '電腦',
        estimateMin: 90, registered: true, subtasks: [], status: 'todo',
        createdAt: Date.now(), updatedAt: Date.now()
      }];
      localStorage.setItem('weeklyTaskBoard', JSON.stringify({
        cards: cards, wipLimit: 5, initialized: true, version: 2
      }));
      return true;
    })()`);
  await reload();
  await sleep(150);
  const unregLoad = await evaluate(`
    (()=>{
      const ids = APP_STATE.cards.map(c => c.id);
      const backup = localStorage.getItem('weeklyTaskBoard-skipped-unregistered');
      let backupCount = 0;
      try { backupCount = JSON.parse(backup || '[]').length; } catch (e) { backupCount = -1; }
      return JSON.stringify({
        total: APP_STATE.cards.length,
        hasUnregistered: ids.indexOf('unregistered-contest-1') >= 0,
        hasRegistered: ids.indexOf('registered-contest-1') >= 0,
        backupCount: backupCount,
        renderedCards: document.querySelectorAll('.card').length
      });
    })()`);
  const unregLoadObj = JSON.parse(unregLoad);
  check('an unregistered contest stored on disk is not loaded into the board',
    unregLoadObj.hasUnregistered === false && unregLoadObj.hasRegistered === true
    && unregLoadObj.total === 1 && unregLoadObj.renderedCards === 1, unregLoad);

  check('the skipped unregistered contest is backed up instead of silently dropped',
    unregLoadObj.backupCount === 1, unregLoad);

  // --- 18z 未報名的比賽卡也不能用「複製卡片」繞過規則
  const dupGuard = await evaluate(`
    (()=>{
      const before = APP_STATE.cards.length;
      const injected = {
        id: 'unregistered-dup-source', title: '未報名比賽(注入)', dueDate: '',
        priority: 'medium', tags: [], notes: '', type: 'contest', subject: '',
        estimateMin: 0, registered: false, subtasks: [], status: 'todo',
        createdAt: Date.now(), updatedAt: Date.now()
      };
      APP_STATE.cards.push(injected);
      const ok = duplicateCard('unregistered-dup-source');
      const after = APP_STATE.cards.length;
      const idx = APP_STATE.cards.findIndex(c => c.id === 'unregistered-dup-source');
      if (idx >= 0) APP_STATE.cards.splice(idx, 1);
      render();
      return JSON.stringify({ok: ok, before: before, after: after, delta: after - before});
    })()`);
  const dupGuardObj = JSON.parse(dupGuard);
  check('duplicating an unregistered contest is refused',
    dupGuardObj.ok === false && dupGuardObj.delta === 1, dupGuard);

  // =================================================== 19. menu stacking (AC-21)
  await evaluate(`localStorage.clear()`);
  await reload();
  await sleep(150);

  const stackSeed = await evaluate(`
    (()=>{
      const now = Date.now();
      const mk = function (id, title) {
        return {
          id: id, title: title, dueDate: '', priority: 'medium', tags: [], notes: '',
          type: 'other', subject: '', estimateMin: 0, registered: false,
          subtasks: [], completedAt: null, status: 'todo',
          createdAt: now, updatedAt: now
        };
      };
      APP_STATE.cards = [mk('stack-a', '上方卡片'), mk('stack-b', '下方卡片')];
      render();

      const cardA = document.querySelector('.card[data-card-id="stack-a"]');
      const cardB = document.querySelector('.card[data-card-id="stack-b"]');
      // 先讓待辦欄貼齊視窗頂端, 選單才會往下展開並「真的」壓在下一張卡片上。
      // 若停在頁面底部, 選單會自動向上翻轉, 那樣就不會與下方卡片重疊,
      // 也就測不到這次要修的堆疊問題。
      document.getElementById('list-todo').scrollIntoView({block: 'start'});
      const btn = cardA.querySelector('.card-menu-btn');
      btn.click();

      const menu = cardA.querySelector('.card-menu');
      const rect = menu.getBoundingClientRect();
      const rectB = cardB.getBoundingClientRect();

      // 選單最下方那一點正好疊在下一張卡片上,是原本被遮蓋的位置
      const px = Math.round(rect.left + rect.width / 2);
      const py = Math.round(rect.bottom - 6);
      const hit = document.elementFromPoint(px, py);

      return JSON.stringify({
        cardZ: getComputedStyle(cardA).zIndex,
        siblingZ: getComputedStyle(cardB).zIndex,
        menuZ: getComputedStyle(menu).zIndex,
        hasMenuOpen: cardA.classList.contains('menu-open'),
        menuVisible: menu.hidden === false,
        flipped: menu.classList.contains('card-menu-up'),
        overlapsNext: rect.bottom > rectB.top,
        hitInsideMenu: !!(hit && menu.contains(hit)),
        hitDesc: hit ? (hit.className || hit.tagName) : null,
        menuBottom: Math.round(rect.bottom),
        viewportH: window.innerHeight
      });
    })()`);
  const stackObj = JSON.parse(stackSeed);

  check('展開選單時卡片本身取得較高的堆疊層級',
    stackObj.hasMenuOpen === true && Number(stackObj.cardZ) > 0, stackSeed);
  check('提升後的層級高於同欄其他卡片',
    Number(stackObj.cardZ) > Number(stackObj.siblingZ || 0) ||
    (Number(stackObj.cardZ) > 0 && stackObj.siblingZ === 'auto'), stackSeed);
  check('選單確實疊在下一張卡片之上(命中測試而非只看 z-index)',
    stackObj.menuVisible === true && stackObj.hitInsideMenu === true, stackSeed);
  check('這張選單真的與下方卡片重疊(證明測試點選得有針對性)',
    stackObj.overlapsNext === true && stackObj.flipped === false, stackSeed);
  check('選單仍完整落在視窗內, 沒有為了壓過卡片而跑出畫面',
    stackObj.menuBottom <= stackObj.viewportH, stackSeed);

  const stackCross = await evaluate(`
    (()=>{
      const now = Date.now();
      const mk = function (id, title, status) {
        return {
          id: id, title: title, dueDate: '', priority: 'medium', tags: [], notes: '',
          type: 'other', subject: '', estimateMin: 0, registered: false,
          subtasks: [], completedAt: null, status: status,
          createdAt: now, updatedAt: now
        };
      };
      APP_STATE.cards = [
        mk('cross-a', '第一欄卡片', 'todo'),
        mk('cross-b', '第二欄卡片', 'inProgress'),
        mk('cross-c', '第二欄另一張', 'inProgress')
      ];
      render();

      const cardA = document.querySelector('.card[data-card-id="cross-a"]');
      cardA.querySelector('.card-menu-btn').click();
      const menu = cardA.querySelector('.card-menu');
      const rect = menu.getBoundingClientRect();

      // 往右下找一個實際落在第二欄卡片上的點
      const otherRect = document.querySelector('.card[data-card-id="cross-b"]')
        .getBoundingClientRect();
      const px = Math.round(Math.min(rect.right - 6, otherRect.right - 6));
      const py = Math.round(Math.max(rect.top + 6, otherRect.top + 6));
      const hit = document.elementFromPoint(px, py);

      const insideOtherCardX = px > otherRect.left && px < otherRect.right;
      return JSON.stringify({
        crossOverlaps: insideOtherCardX,
        hitInsideMenu: !!(hit && menu.contains(hit)),
        hitDesc: hit ? (hit.className || hit.tagName) : null
      });
    })()`);
  const crossObj = JSON.parse(stackCross);
  check('選單可以跨欄蓋過別欄的卡片, 不受欄位 DOM 順序影響',
    crossObj.hitInsideMenu === true, stackCross);

  const stackClose = await evaluate(`
    (()=>{
      closeAllCardMenus();
      const leftovers = document.querySelectorAll('.card.menu-open').length;
      const zAfter = getComputedStyle(
        document.querySelector('.card[data-card-id="stack-a"]') ||
        document.querySelector('.card')
      ).zIndex;
      const expanded = document.querySelectorAll('.card-menu-btn[aria-expanded="true"]').length;
      const visibleMenus = Array.prototype.slice
        .call(document.querySelectorAll('.card-menu'))
        .filter(m => m.hidden === false).length;
      return JSON.stringify({
        leftovers: leftovers, zAfter: zAfter,
        expanded: expanded, visibleMenus: visibleMenus
      });
    })()`);
  const closeObj = JSON.parse(stackClose);
  check('收合選單後卡片層級完全還原, 不殘留提升的 z-index',
    closeObj.leftovers === 0 && (closeObj.zAfter === 'auto' || Number(closeObj.zAfter) === 0),
    stackClose);
  check('收合後沒有任何 aria-expanded=true 或仍顯示的選單',
    closeObj.expanded === 0 && closeObj.visibleMenus === 0, stackClose);

  // 60 張滿版時,最上面那張卡片的選單同樣不能被下方卡片蓋掉
  const stackDense = await evaluate(`
    (()=>{
      const st = ['todo', 'inProgress', 'done'];
      const pr = ['high', 'medium', 'low'];
      const cards = [];
      const now = Date.now();
      for (let i = 0; i < 60; i++) {
        cards.push({
          id: 'dense-' + i, title: '密集任務 ' + i, dueDate: '',
          priority: pr[i % 3], tags: [], notes: '', type: 'other', subject: '',
          estimateMin: 0, registered: false, subtasks: [], completedAt: null,
          status: st[i % 3], createdAt: now, updatedAt: now
        });
      }
      localStorage.setItem('weeklyTaskBoard', JSON.stringify({
        cards: cards, wipLimit: 25, initialized: true, version: 2
      }));
      return JSON.stringify({seeded: cards.length});
    })()`);
  await reload();
  await sleep(200);

  const stackDenseCheck = await evaluate(`
    (()=>{
      const first = document.querySelector('#list-todo .card');
      if (!first) return JSON.stringify({error: 'no todo card'});
      first.querySelector('.card-menu-btn').click();
      const menu = first.querySelector('.card-menu');
      const rect = menu.getBoundingClientRect();
      const px = Math.round(rect.left + rect.width / 2);
      const py = Math.round(rect.bottom - 6);
      const hit = document.elementFromPoint(px, py);
      const total = document.querySelectorAll('.card').length;
      return JSON.stringify({
        total: total,
        hitInsideMenu: !!(hit && menu.contains(hit)),
        hitDesc: hit ? (hit.className || hit.tagName) : null,
        menuBottom: Math.round(rect.bottom),
        viewportH: window.innerHeight
      });
    })()`);
  const denseObj = JSON.parse(stackDenseCheck);
  check('60 張卡片滿版時, 最上方卡片的選單仍完整顯示在最上層',
    denseObj.total === 60 && denseObj.hitInsideMenu === true, stackDenseCheck);

  // =================================================== 20. retention (AC-22)
  await evaluate(`localStorage.clear()`);
  await sleep(50);

  const retentionSeed = await evaluate(`
    (()=>{
      const now = Date.now();
      const DAY = 86400000;
      const mk = function (id, title, status, completedAgo, legacyUpdatedAgo) {
        const card = {
          id: id, title: title, dueDate: '', priority: 'medium', tags: [], notes: '',
          type: 'other', subject: '', estimateMin: 0, registered: false,
          subtasks: [], status: status, createdAt: now, updatedAt: now
        };
        if (completedAgo !== null) {
          card.completedAt = now - completedAgo;
        }
        if (legacyUpdatedAgo !== null) {
          // 模擬舊資料:完全没有 completedAt, 只有 updatedAt
          delete card.completedAt;
          card.updatedAt = now - legacyUpdatedAgo;
        }
        return card;
      };
      const cards = [
        mk('ret-16', '完成 16 天', 'done', 16 * DAY, null),
        mk('ret-15', '完成剛好 15 天', 'done', 15 * DAY, null),
        mk('ret-14', '完成 14 天', 'done', 14 * DAY, null),
        mk('ret-todo', '待辦但很舊', 'todo', 90 * DAY, null),
        mk('ret-inprog', '進行中但很舊', 'inProgress', 90 * DAY, null),
        mk('ret-legacy-old', '舊資料完成很久', 'done', null, 16 * DAY),
        mk('ret-legacy-new', '舊資料剛完成', 'done', null, 0)
      ];
      localStorage.setItem('weeklyTaskBoard', JSON.stringify({
        cards: cards, wipLimit: 25, initialized: true, version: 2
      }));
      return JSON.stringify({seeded: cards.length});
    })()`);
  await reload();
  await sleep(300);

  const retentionState = await evaluate(`
    (()=>{
      const ids = APP_STATE.cards.map(c => c.id);
      const byId = {};
      APP_STATE.cards.forEach(c => { byId[c.id] = c; });
      const ret14 = document.querySelector('.card[data-card-id="ret-14"]');
      const retentionChip = ret14 ? ret14.querySelector('.card-retention') : null;
      return JSON.stringify({
        total: APP_STATE.cards.length,
        ids: ids,
        has16: ids.indexOf('ret-16') >= 0,
        has15: ids.indexOf('ret-15') >= 0,
        has14: ids.indexOf('ret-14') >= 0,
        hasTodo: ids.indexOf('ret-todo') >= 0,
        hasInProg: ids.indexOf('ret-inprog') >= 0,
        hasLegacyOld: ids.indexOf('ret-legacy-old') >= 0,
        hasLegacyNew: ids.indexOf('ret-legacy-new') >= 0,
        ret14CompletedAtType: byId['ret-14'] ? typeof byId['ret-14'].completedAt : 'missing',
        todoCompletedAt: byId['ret-todo'] ? byId['ret-todo'].completedAt : 'missing',
        retentionText: retentionChip ? retentionChip.textContent : null,
        statDone: document.getElementById('stat-done').textContent,
        statTotal: document.getElementById('stat-total').textContent,
        liveText: document.getElementById('liveRegion').textContent
      });
    })()`);
  const retObj = JSON.parse(retentionState);

  check('完成滿 16 天的卡片在載入時自動移除', retObj.has16 === false, retentionState);
  check('完成剛好 15 天的卡片也會移除(邊界含等於)', retObj.has15 === false, retentionState);
  check('完成 14 天的卡片保留', retObj.has14 === true, retentionState);
  check('待辦卡片放再久也不會被自動刪除',
    retObj.hasTodo === true, retentionState);
  check('進行中卡片放再久也不會被自動刪除',
    retObj.hasInProg === true, retentionState);
  check('舊資料沒有 completedAt 時以 updatedAt 回填, 該清的就清',
    retObj.hasLegacyOld === false, retentionState);
  check('舊資料剛完成(updatedAt 是現在)不會被誤刪',
    retObj.hasLegacyNew === true, retentionState);
  check('非完成狀態的卡片 completedAt 一律清為 null',
    retObj.todoCompletedAt === null, retentionState);
  check('保留中的完成卡片會顯示還剩幾天自動清除',
    typeof retObj.retentionText === 'string' &&
    retObj.retentionText.indexOf('剩') === 0 &&
    retObj.retentionText.indexOf('天後自動清除') > 0, retentionState);
  check('統計數字同步反映自動移除的結果',
    retObj.statDone === '2' && retObj.statTotal === '4', retentionState);
  check('自動移除後以 live region 播報張數',
    retObj.liveText.indexOf('已自動清除') >= 0 &&
    retObj.liveText.indexOf('3') >= 0, retObj.liveText);

  // 期間檢查:不必重新整理,計時器 / 回到前景時也會清
  const runtimePurge = await evaluate(`
    (()=>{
      const now = Date.now();
      const card = APP_STATE.cards.find(c => c.id === 'ret-14');
      if (!card) return JSON.stringify({error: 'ret-14 missing'});
      // 把它的完成時間往前推, 模擬「開著頁面期間剛好滿 15 天」
      card.completedAt = now - 16 * 86400000;
      saveState();
      const before = APP_STATE.cards.length;
      const purged = purgeExpiredDoneCards();
      return JSON.stringify({
        before: before,
        purged: purged,
        after: APP_STATE.cards.length,
        stillThere: APP_STATE.cards.some(c => c.id === 'ret-14')
      });
    })()`);
  const runtimeObj = JSON.parse(runtimePurge);
  check('頁面開著時也能清除剛滿 15 天的完成卡片',
    runtimeObj.purged === 1 && runtimeObj.stillThere === false, runtimePurge);

  // 自動清除不佔用復原歷史
  const historySafe = await evaluate(`
    (()=>{
      const now = Date.now();
      const mk = {
        id: 'hist-exp', title: '歷史測試', dueDate: '', priority: 'medium',
        tags: [], notes: '', type: 'other', subject: '', estimateMin: 0,
        registered: false, subtasks: [], completedAt: now - 16 * 86400000,
        status: 'done', createdAt: now, updatedAt: now
      };
      APP_STATE.cards.push(mk);
      resetHistory();
      const lenBefore = APP_STATE.history.length;
      const idxBefore = APP_STATE.currentHistoryIndex;
      const purged = purgeExpiredDoneCards();
      return JSON.stringify({
        purged: purged,
        lenBefore: lenBefore,
        lenAfter: APP_STATE.history.length,
        idxBefore: idxBefore,
        idxAfter: APP_STATE.currentHistoryIndex
      });
    })()`);
  const histObj = JSON.parse(historySafe);
  check('自動清除不寫入復原歷史(否則 Ctrl+Z 會把過期卡片救回來)',
    histObj.purged === 1 && histObj.lenAfter === histObj.lenBefore &&
    histObj.idxAfter === histObj.idxBefore, historySafe);

  // 復原也不能讓已過期的完成卡片重新出現
  const undoGuard = await evaluate(`
    (()=>{
      const now = Date.now();
      APP_STATE.cards = [
        {
          id: 'undo-exp', title: '過期完成卡', dueDate: '', priority: 'medium',
          tags: [], notes: '', type: 'other', subject: '', estimateMin: 0,
          registered: false, subtasks: [], completedAt: now - 20 * 86400000,
          status: 'done', createdAt: now, updatedAt: now
        },
        {
          id: 'undo-normal', title: '一般卡', dueDate: '', priority: 'medium',
          tags: [], notes: '', type: 'other', subject: '', estimateMin: 0,
          registered: false, subtasks: [], completedAt: null,
          status: 'todo', createdAt: now, updatedAt: now
        }
      ];
      // 基準刻意含著過期卡片, 用來驗證復原路徑也會過濾
      resetHistory();
      moveCard('undo-normal', 'inProgress');
      const idxBeforeUndo = APP_STATE.currentHistoryIndex;
      const undone = undo();
      const ids = APP_STATE.cards.map(c => c.id);
      return JSON.stringify({
        idxBeforeUndo: idxBeforeUndo,
        undone: undone,
        hasExpired: ids.indexOf('undo-exp') >= 0,
        hasNormal: ids.indexOf('undo-normal') >= 0,
        renderedExpired: document.querySelectorAll('.card[data-card-id="undo-exp"]').length
      });
    })()`);
  const undoObj = JSON.parse(undoGuard);
  check('復原到含過期完成卡片的快照時, 該卡片也不會重新出現在看板',
    undoObj.undone === true && undoObj.hasExpired === false &&
    undoObj.renderedExpired === 0, undoGuard);

  // =================================================== 20b. 欄位內手動排序

  const orderObj = JSON.parse(await evaluate(`(() => {
    localStorage.clear();
    APP_STATE.cards = [];
    ['A', 'B', 'C'].forEach(t => createCard({ title: t }));
    render();
    const titles = () => Array.from(document.querySelectorAll('#list-todo .card'))
      .map(el => el.querySelector('.card-title').textContent);
    const initial = titles();

    // 鍵盤路徑:Alt+↓ 把第一張往後推一位
    const first = document.querySelector('#list-todo .card');
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true
    }));
    const afterNudge = titles();

    // 邊界:已經在最後一張時再往下推,順序不變且要有提示
    const ids = APP_STATE.cards.map(c => c.id);
    const last = ids.filter(id => {
      const c = APP_STATE.cards.find(x => x.id === id);
      return c && c.status === 'todo';
    }).sort((a, b) => {
      const ca = APP_STATE.cards.find(x => x.id === a);
      const cb = APP_STATE.cards.find(x => x.id === b);
      return ca.order - cb.order;
    }).pop();
    const movedAtEdge = nudgeCardInColumn(last, 1);
    const afterEdge = titles();

    // 跨欄拖曳時插入中段
    const todoIds = Array.from(document.querySelectorAll('#list-todo .card'))
      .map(el => el.dataset.cardId);
    moveCard(todoIds[todoIds.length - 1], 'inProgress');
    moveCard(APP_STATE.cards.find(c => c.status === 'inProgress').id, 'todo', 0);
    render();
    const afterCross = titles();

    // order 一律是整數且該欄內不重複
    const todoOrders = APP_STATE.cards.filter(c => c.status === 'todo')
      .map(c => c.order).sort((a, b) => a - b);
    const ordersClean = todoOrders.every((v, i) => Number.isInteger(v) && (i === 0 || v > todoOrders[i - 1]));

    return JSON.stringify({
      initial: initial, afterNudge: afterNudge, afterEdge: afterEdge,
      afterCross: afterCross, edgeBlocked: movedAtEdge === false,
      ordersClean: ordersClean
    });
  })()`));

  check('新卡片依建立順序排在最下方',
    JSON.stringify(orderObj.initial) === JSON.stringify(['A', 'B', 'C']),
    JSON.stringify(orderObj.initial));
  check('Alt+↓ 會把卡片往後推一位',
    JSON.stringify(orderObj.afterNudge) === JSON.stringify(['B', 'A', 'C']),
    JSON.stringify(orderObj.afterNudge));
  check('已在最後一張時不再往下移動',
    orderObj.edgeBlocked === true &&
    JSON.stringify(orderObj.afterEdge) === JSON.stringify(['B', 'A', 'C']),
    JSON.stringify(orderObj.afterEdge));
  check('跨欄再移回來可以指定插入到最前面',
    JSON.stringify(orderObj.afterCross) === JSON.stringify(['C', 'B', 'A']),
    JSON.stringify(orderObj.afterCross));
  check('排序後 order 為整數且遞增', orderObj.ordersClean === true,
    orderObj.ordersClean);

  // ---------------------------------------------------------------- reset for the error check
  await evaluate(`localStorage.clear()`);
  await reload();
  await sleep(120);

  // =================================================== 21. no errors overall

  const realErrors = pageErrors.filter(e => e && !/favicon/i.test(e));
  check('no uncaught exceptions for the whole run',
    realErrors.length === 0, realErrors.slice(0, 3).join(' | '));

  // ---------------------------------------------------------------- summary
  const failed = results.filter(r => !r.ok);
  console.log('\n================================');
  console.log(`TOTAL ${results.length}   PASS ${results.length - failed.length}   FAIL ${failed.length}`);
  if (failed.length) {
    console.log('FAILED:');
    failed.forEach(f => console.log('  - ' + f.name + (f.detail ? ' :: ' + f.detail : '')));
  }
  console.log(failed.length === 0 ? 'ALL_BEHAVIOUR_PASS' : 'BEHAVIOUR_FAIL');

  ws.close();
  chrome.kill();
  await sleep(300);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch(e => {
  console.error('HARNESS ERROR:', e.message);
  process.exit(2);
});
