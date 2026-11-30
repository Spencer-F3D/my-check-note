// 響應式稽核 v2:修掉三個誤報 —
//   1) hidden 元素(rect 為 0)不該算成「重疊」
//   2) checkbox/radio 的 font-size 與 iOS 縮放無關
//   3) 包在 <label> 裡的 checkbox,有效熱區是整個 label,不是 13px 的方框
const { spawn } = require('child_process');
const path = require('path');

// 可用環境變數覆寫,換機器時不必改原始碼
const CHROME = process.env.CHROME_BIN ||
  'C:/Users/user/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9461);
// 本檔位於 dsh-orchestration/tools/,專案根目錄要往上兩層
const PAGE = 'file:///' +
  path.resolve(__dirname, '..', '..', 'index.html').replace(/\\/g, '/');

const SIZES = [
  ['iPhone SE', 320, 568], ['Galaxy S8', 360, 740], ['iPhone SE2/8', 375, 667],
  ['iPhone 12/13', 390, 844], ['iPhone 14 Pro Max', 430, 932],
  ['iPhone 旋轉', 667, 375],
  ['iPad mini', 768, 1024], ['iPad Air', 820, 1180], ['iPad Pro', 1024, 1366],
  ['Laptop', 1280, 800], ['Desktop', 1440, 900], ['Wide', 1920, 1080],
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars',
    'about:blank',
  ], { stdio: 'ignore' });

  let ws = null;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        break;
      }
    } catch (e) {}
    await sleep(250);
  }
  if (!ws) { console.error('CDP 連不上'); process.exit(1); }

  let id = 0;
  const pending = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const myId = ++id;
    pending.set(myId, { res, rej });
    ws.send(JSON.stringify({ id: myId, method, params }));
    setTimeout(() => { if (pending.has(myId)) { pending.delete(myId); rej(new Error('TIMEOUT ' + method)); } }, 20000);
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' :: ' + expr.slice(0, 120));
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: PAGE });
  await sleep(800);
  await ev('localStorage.clear()');

  const PROBE = String.raw`(() => {
  const out = { issues: [], info: {} };
  const vw = document.documentElement.clientWidth;
  const sel = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
    (el.className && typeof el.className === 'string' && el.className.trim()
      ? '.' + el.className.trim().split(/\s+/)[0] : '');
  const shown = el => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' &&
           cs.display !== 'none' && Number(cs.opacity) > 0;
  };

  // 1. 水平溢出
  out.info.overflowX = document.documentElement.scrollWidth - vw;
  if (out.info.overflowX > 1) {
    const bad = [];
    document.querySelectorAll('*').forEach(el => {
      if (!shown(el)) return;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 1) bad.push(sel(el) + ' right=' + Math.round(r.right));
    });
    out.issues.push({ kind: 'h-overflow', px: out.info.overflowX, culprits: bad.slice(0, 5) });
  }

  // 2. 有效觸控目標
  //    包在 <label> 裡的 checkbox:有效熱區是 label;有 ::before 熱區的取聯集
  const targets = [...document.querySelectorAll(
    'button, input:not([type=hidden]), select, textarea, a[href], .card-menu-item'
  )].filter(shown);
  const small = [];
  for (const el of targets) {
    let w, h;
    if (el.type === 'checkbox' || el.type === 'radio') {
      const lab = el.closest('label');
      const lb = lab ? lab.getBoundingClientRect() : el.getBoundingClientRect();
      // 子任務列用 label 的 ::before 把熱區撐到 44px 高,
      // 只量 label 本身會低估成一行字的高度(19px),所以取聯集。
      let ow = 0, oh = 0;
      if (lab) {
        const bs = getComputedStyle(lab, '::before');
        if (bs.content && bs.content !== 'none') {
          ow = parseFloat(bs.width) || 0;
          oh = parseFloat(bs.minHeight) || parseFloat(bs.height) || 0;
        }
      }
      w = Math.max(lb.width, ow);
      h = Math.max(lb.height, oh);
    } else {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el, '::before');
      // 熱區可能用 ::before 撐大,取兩者較大者
      const hw = parseFloat(cs.width) || 0;
      const hh = parseFloat(cs.height) || 0;
      w = Math.max(r.width, hw);
      h = Math.max(r.height, hh);
    }
    if (h < 24 || w < 24) small.push(sel(el) + ' ' + Math.round(w) + 'x' + Math.round(h));
  }
  out.info.targets = targets.length;
  if (small.length) out.issues.push({ kind: 'small-target', count: small.length, which: small.slice(0, 6) });

  // 3. 輸入框字級(iOS 會自動放大)— checkbox/radio 不適用
  //    只在 1024px 及以下(手機/平板)視為問題:桌機刻意用 14px 的緊湊排版,
  //    而且桌機沒有「聚焦自動放大」的行為。判定放回外層,因為這裡拿不到視窗寬度決策。
  const tiny = [];
  for (const el of document.querySelectorAll('input:not([type=hidden]), select, textarea')) {
    if (el.type === 'checkbox' || el.type === 'radio') continue;
    if (!shown(el)) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 16) tiny.push((el.id || el.tagName) + '=' + fs.toFixed(1) + 'px');
  }

  // 3b. 選取器被壓窄時,選中的文字會被裁掉 —— 只剩一個箭頭,看不出在篩什麼。
  //     用 canvas 量文字實際寬度,扣掉左右內距與箭頭空間後比較,比看截圖可靠。
  const clipped = [];
  for (const sel of document.querySelectorAll('select')) {
    if (!shown(sel)) continue;
    const rc = sel.getBoundingClientRect();
    const cs = getComputedStyle(sel);
    const opt = sel.options[sel.selectedIndex];
    const cv = document.createElement('canvas').getContext('2d');
    cv.font = cs.fontSize + ' ' + cs.fontFamily;
    const textW = cv.measureText(opt ? opt.textContent : '').width;
    const avail = rc.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 22;
    if (textW > avail) {
      clipped.push((sel.id || sel.tagName) + ' w=' + Math.round(rc.width) +
                   ' text=' + Math.round(textW));
    }
  }

  // 3c. 統計五項必須排在同一行:被擠成 3+2 時「逾期」會孤零零掉到第二行,
  //     看起來像頁面壞掉。同時檢查標籤自己有沒有換行或被格子裁掉。
  const statItems = [...document.querySelectorAll('.stat-item')].filter(shown);
  if (statItems.length) {
    out.info.statRows = new Set(statItems.map(i => Math.round(i.getBoundingClientRect().top))).size;
    out.info.statWrapped = statItems
      .map(i => i.querySelector('.stat-label'))
      .filter(el => {
        if (!el) return false;
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 16;
        return el.getBoundingClientRect().height > lh * 1.6;
      })
      .map(el => el.textContent.trim());
  }
  out.info.clippedSelects = clipped;
  out.info.tinyInputs = tiny;

  // 4. 主要區塊不得重疊(只比可見的)
  const blocks = ['header', '.stats', '.workload', '.controls', '#filterSummary', '.focus-panel', '.board'];
  const vis = blocks.map(s => ({ s, el: document.querySelector(s) }))
    .filter(x => x.el && shown(x.el))
    .map(x => ({ s: x.s, r: x.el.getBoundingClientRect() }));
  for (let i = 0; i < vis.length - 1; i++) {
    if (vis[i + 1].r.top < vis[i].r.bottom - 2) {
      out.issues.push({ kind: 'block-overlap', pair: vis[i].s + ' / ' + vis[i + 1].s,
                        aBottom: Math.round(vis[i].r.bottom), bTop: Math.round(vis[i + 1].r.top) });
    }
  }

  // 5. 版面資訊
  const board = document.querySelector('.board');
  out.info.cols = getComputedStyle(board).gridTemplateColumns.split(' ').length;
  const card = document.querySelector('.card');
  out.info.cardW = card ? Math.round(card.getBoundingClientRect().width) : null;
  out.info.h1 = getComputedStyle(document.querySelector('h1')).fontSize;
  // 最小實際可點面積(按鈕)
  const btns = [...document.querySelectorAll('.btn')].filter(shown).map(b => b.getBoundingClientRect());
  out.info.btnMinH = btns.length ? Math.round(Math.min(...btns.map(r => r.height))) : null;
  return out;
})()`;

  let totalIssues = 0;
  for (const [name, w, h] of SIZES) {
    await send('Emulation.setDeviceMetricsOverride', {
      width: w, height: h, deviceScaleFactor: 1, mobile: w < 820,
    });
    await sleep(320);
    const r = await ev(PROBE);
    // iOS 只會在觸控裝置(手機/平板)上自動放大輸入框;桌機 14px 是刻意設計。
    // 用觸控視窗(<=1024px)判斷,而不是看 pointer 能力 —— 模擬器不一定回報。
    if (w <= 1024 && r.info.tinyInputs && r.info.tinyInputs.length) {
      r.issues.push({ kind: 'input-font<16', which: r.info.tinyInputs.slice(0, 8) });
    }
    if (r.info.clippedSelects && r.info.clippedSelects.length) {
      r.issues.push({ kind: 'select-text-clipped', which: r.info.clippedSelects.slice(0, 6) });
    }
    if (r.info.statRows && r.info.statRows !== 1) {
      r.issues.push({ kind: 'stats-wrap', rows: r.info.statRows });
    }
    if (r.info.statWrapped && r.info.statWrapped.length) {
      r.issues.push({ kind: 'stat-label-wrapped', which: r.info.statWrapped });
    }
    totalIssues += r.issues.length;
    console.log(`${r.issues.length ? 'ISSUE' : 'ok   '} ${name.padEnd(18)} ${String(w).padStart(4)}x${h}` +
      `  cols=${r.info.cols} cardW=${r.info.cardW} overX=${r.info.overflowX}` +
      ` btnMinH=${r.info.btnMinH} h1=${r.info.h1}`);
    for (const it of r.issues) console.log('        - ' + JSON.stringify(it));
  }

  // 對話框:內容是否超出、送出鍵是否可見可點
  for (const [name, w, h] of [['iPhone SE', 320, 568], ['iPhone 12/13', 390, 844],
                               ['iPhone 旋轉', 667, 375], ['iPad mini', 768, 1024]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 820 });
    await sleep(250);
    await ev(`document.getElementById('addCardBtn').click()`);
    await sleep(320);
    const m = await ev(String.raw`(() => {
      const modal = document.getElementById('cardModal');
      const box = modal.querySelector('.modal-content');
      const b = box.getBoundingClientRect();
      const save = modal.querySelector('button[type=submit]');
      const sb = save.getBoundingClientRect();
      const hit = document.elementFromPoint(sb.left + sb.width / 2, sb.top + sb.height / 2);
      return {
        fits: b.top >= -1 && b.bottom <= window.innerHeight + 1,
        boxH: Math.round(b.height), vh: window.innerHeight,
        scrollable: box.scrollHeight > box.clientHeight + 1,
        saveBtn: Math.round(sb.width) + 'x' + Math.round(sb.height),
        saveInView: sb.top >= 0 && sb.bottom <= window.innerHeight,
        saveHittable: !!hit && (hit === save || save.contains(hit)),
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    })()`);
    const bad = !m.fits || !m.saveInView || !m.saveHittable || m.docOverflow > 1;
    if (bad) totalIssues++;
    console.log(`${bad ? 'ISSUE' : 'ok   '} MODAL ${name.padEnd(14)} ${w}x${h}  ` + JSON.stringify(m));
    await ev(`document.getElementById('cancelModalBtn').click()`);
    await sleep(150);
  }

  console.log(`\nTOTAL_RWD_ISSUES ${totalIssues}`);
  ws.close();
  proc.kill();
  // 有問題就必須回非零,否則 verify.sh 會把「印了 ISSUE」當成通過。
  process.exitCode = totalIssues > 0 ? 1 : 0;
})().catch(e => { console.error('HARNESS ERROR:', e.message); process.exit(1); });
