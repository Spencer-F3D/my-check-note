/*
 * 78-sync-ui.js
 *
 * 同步狀態的呈現:離線/已連線、待同步項目數、最後同步時間、錯誤與重試。
 *
 * 這一層刻意只做「把 APP_STATE 的同步欄位畫出來 + 接使用者的動作」,
 * 不含任何合併或網路邏輯。分開的理由:狀態顯示的文案與時機很容易出錯
 * (例如把「尚未同步過」說成「已同步」),單獨一層才好逐一驗證。
 */

// 同步狀態列的四種視覺狀態
//   offline  —— 沒有網路,變更都存在本機
//   local    —— 有網路但沒啟用跨裝置同步
//   pending  —— 有未推送的變更
//   synced   —— 全部同步完成
//   error    —— 上次同步失敗
//   syncing  —— 正在同步

const SYNC_STATUS_LABELS = {
  offline: '離線',
  local: '僅本機',
  pending: '待同步',
  synced: '已同步',
  error: '同步失敗',
  syncing: '同步中'
};


// 依目前狀態算出「應該顯示什麼」。
// 純函式:不碰 DOM,方便測試直接餵各種狀態組合進來驗文案。
function computeSyncStatusView(options) {
  const opts = options || {};
  const isOnline = opts.online !== false;
  const transport = opts.transport || 'local';
  const pendingCount = Array.isArray(opts.pending) ? opts.pending.length : 0;
  const lastSyncAt = typeof opts.lastSyncAt === 'number' ? opts.lastSyncAt : null;
  const error = opts.error || null;
  const syncing = opts.syncing === true;
  const retry = opts.retry || {};

  const view = {
    state: 'local',
    label: SYNC_STATUS_LABELS.local,
    detail: '',
    pendingCount: pendingCount,
    lastSyncText: '',
    errorText: '',
    canRetry: false,
    showPending: false
  };

  // 最後同步時間的說明。沒同步過要明確說「從未」,不能留白讓人誤會。
  if (lastSyncAt) {
    view.lastSyncText = '上次同步 ' + formatSyncTime(lastSyncAt);
  } else if (transport !== 'local') {
    view.lastSyncText = '尚未同步過';
  } else {
    view.lastSyncText = '';
  }

  // 離線優先於一切:即使有錯誤,使用者現在最需要知道的是「沒網路」
  if (!isOnline) {
    view.state = 'offline';
    view.label = SYNC_STATUS_LABELS.offline;
    view.detail = pendingCount > 0
      ? '有 ' + pendingCount + ' 項變更已存在本機,恢復連線後會自動同步'
      : '目前沒有網路,操作都會存在本機';
    view.showPending = pendingCount > 0;
    return view;
  }

  if (transport === 'local') {
    view.state = 'local';
    view.label = SYNC_STATUS_LABELS.local;
    view.detail = '資料只存在這台裝置,未啟用跨裝置同步';
    return view;
  }

  if (syncing) {
    view.state = 'syncing';
    view.label = SYNC_STATUS_LABELS.syncing;
    view.detail = '正在與其他裝置同步…';
    return view;
  }

  if (error) {
    view.state = 'error';
    view.label = SYNC_STATUS_LABELS.error;
    view.errorText = error;
    const attempts = typeof retry.attempts === 'number' ? retry.attempts : 0;
    if (retry.nextRetryAt) {
      view.detail = '第 ' + attempts + ' 次嘗試失敗,將於 ' +
        formatSyncTime(retry.nextRetryAt) + ' 自動重試';
      view.canRetry = true;
    } else {
      view.detail = '同步失敗,請檢查設定';
      view.canRetry = true;
    }
    view.showPending = pendingCount > 0;
    return view;
  }

  // 已設定傳輸層但還沒同步過,且有本機變更 → 算是待同步
  if (!lastSyncAt && pendingCount > 0) {
    view.state = 'pending';
    view.label = SYNC_STATUS_LABELS.pending;
    view.detail = '有 ' + pendingCount + ' 項變更等待同步';
    view.showPending = true;
    return view;
  }

  if (pendingCount > 0) {
    view.state = 'pending';
    view.label = SYNC_STATUS_LABELS.pending;
    view.detail = '有 ' + pendingCount + ' 項變更等待同步';
    view.showPending = true;
    return view;
  }

  view.state = 'synced';
  view.label = SYNC_STATUS_LABELS.synced;
  view.detail = lastSyncAt ? '所有變更都已同步' : '已連線,尚無變更需要同步';
  return view;
}


// 時間只顯示到分鐘,並用「今天/昨天」降低閱讀負擔
function formatSyncTime(timestamp) {
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDiff = Math.round((today.getTime() - target.getTime()) / 86400000);

  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const time = hh + ':' + mm;

  if (dayDiff === 0) return '今天 ' + time;
  if (dayDiff === 1) return '昨天 ' + time;
  return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + time;
}


// ==================== DOM 更新 ====================
function updateSyncUI(extra) {
  const bar = document.getElementById('syncBar');
  if (!bar) return;

  const config = loadSyncConfig();
  const view = computeSyncStatusView({
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    transport: config.transport,
    pending: APP_STATE.pending || [],
    lastSyncAt: APP_STATE.lastSyncAt,
    error: APP_STATE.syncError,
    syncing: syncInFlight,
    retry: APP_STATE.retry
  });

  // 狀態列本身用 aria-live=polite,讓螢幕報讀器知道同步狀態變了,
  // 但不必每次都打斷使用者,所以不是 assertive。
  bar.setAttribute('data-state', view.state);

  const label = document.getElementById('syncStatusLabel');
  if (label) label.textContent = view.label;

  const pendingEl = document.getElementById('syncPending');
  if (pendingEl) {
    pendingEl.textContent = view.showPending ? ('待同步 ' + view.pendingCount + ' 項') : '';
    pendingEl.hidden = !view.showPending;
  }

  const lastEl = document.getElementById('syncLast');
  if (lastEl) {
    lastEl.textContent = view.lastSyncText;
    lastEl.hidden = !view.lastSyncText;
  }

  const detailEl = document.getElementById('syncDetail');
  if (detailEl) {
    // 錯誤訊息比一般說明重要,直接放在同一行而不是另開區塊,
    // 否則手機上會多佔一行高度。
    detailEl.textContent = view.errorText
      ? (view.errorText + (view.detail ? ' · ' + view.detail : ''))
      : view.detail;
  }

  const retryBtn = document.getElementById('syncRetryBtn');
  if (retryBtn) {
    retryBtn.hidden = !view.canRetry || config.transport === 'local';
  }

  const conflictBtn = document.getElementById('syncConflictBtn');
  if (conflictBtn) {
    const count = (APP_STATE.conflicts || []).length;
    conflictBtn.hidden = count === 0;
    conflictBtn.textContent = '檢視衝突(' + count + ')';
  }

  // 設定按鈕的無障礙名稱要反映目前狀態,不能只有「同步設定」三個字
  const settingsBtn = document.getElementById('syncSettingsBtn');
  if (settingsBtn) {
    settingsBtn.setAttribute('aria-label',
      '同步設定,目前狀態:' + view.label);
  }
}


// ==================== 同步設定對話框 ====================
let lastFocusedBeforeSyncModal = null;


function openSyncSettings() {
  const modal = document.getElementById('syncModal');
  if (!modal) return;

  const config = loadSyncConfig();
  const transportSelect = document.getElementById('syncTransport');
  const tokenInput = document.getElementById('syncToken');
  const gistHint = document.getElementById('syncGistHint');
  const tokenGroup = document.getElementById('syncTokenGroup');

  if (transportSelect) transportSelect.value = config.transport;
  if (tokenInput) tokenInput.value = config.gistToken || '';
  if (tokenGroup) tokenGroup.hidden = config.transport !== 'gist';
  if (gistHint) {
    gistHint.textContent = config.gistId
      ? '已連線到既有的同步要點。換一台裝置時,填入同一組 token 即可接上同一份資料。'
      : '第一次同步會在你的 GitHub 帳號下建立一個私有要點(private gist)存放看板資料。' +
        '另一台裝置填入同一組 token 就會接到同一份資料。';
  }

  lastFocusedBeforeSyncModal = document.activeElement;
  modal.classList.add('active');
  if (transportSelect) transportSelect.focus();
}


function closeSyncSettings() {
  const modal = document.getElementById('syncModal');
  if (!modal) return;
  modal.classList.remove('active');
  if (lastFocusedBeforeSyncModal && lastFocusedBeforeSyncModal.focus) {
    lastFocusedBeforeSyncModal.focus();
  }
  lastFocusedBeforeSyncModal = null;
}


function handleSyncSettingsSubmit(event) {
  event.preventDefault();

  const transportSelect = document.getElementById('syncTransport');
  const tokenInput = document.getElementById('syncToken');
  const transport = transportSelect ? transportSelect.value : 'local';
  const token = tokenInput ? tokenInput.value.trim() : '';

  if (transport === 'gist' && !token) {
    announce('請貼上 GitHub token,或改回「僅本機」');
    if (tokenInput) tokenInput.focus();
    return;
  }

  const previous = loadSyncConfig();
  const next = {
    transport: transport,
    gistToken: token,
    // 換了 token 就等於換了帳號,舊的 gist id 不能沿用
    gistId: (transport === 'gist' && previous.gistToken === token) ? previous.gistId : ''
  };
  saveSyncConfig(next);

  closeSyncSettings();

  if (transport === 'local') {
    announce('已改為僅本機,資料不會離開這台裝置');
    updateSyncUI({});
    return;
  }

  announce('同步設定已儲存,開始同步');
  updateSyncUI({});
  runSync({ force: true }).then(result => {
    if (result.status === 'ok') {
      announce('同步完成');
    } else if (result.status === 'error') {
      announce('同步失敗:' + result.error);
    }
    scheduleSyncRetry();
  });
}


// ==================== 衝突檢視 ====================
// 衝突不自動解決,但也不能只丟一句「有衝突」。這裡逐筆列出
// 「本機版本 / 另一台裝置的版本」讓使用者自己判斷。
function openConflictView() {
  const modal = document.getElementById('conflictModal');
  const list = document.getElementById('conflictList');
  if (!modal || !list) return;

  const conflicts = APP_STATE.conflicts || [];
  list.innerHTML = '';

  if (conflicts.length === 0) {
    list.innerHTML = '<p class="conflict-empty">目前沒有需要處理的衝突。</p>';
  } else {
    conflicts.forEach(conflict => {
      const item = document.createElement('div');
      item.className = 'conflict-item';

      const localTitle = conflict.local ? conflict.local.title : '(已刪除)';
      const remoteTitle = conflict.remote ? conflict.remote.title : '(已刪除)';

      // 用「保留哪一邊」當主要動作,而不是讓使用者編輯 JSON
      item.innerHTML =
        '<div class="conflict-head">' +
          '<span class="conflict-title">' + escapeHtml(localTitle) + '</span>' +
          '<span class="conflict-badge">' +
            (conflict.winner === 'local' ? '目前保留本機版本' : '目前保留另一台版本') +
          '</span>' +
        '</div>' +
        '<div class="conflict-compare">' +
          '<div class="conflict-side">' +
            '<div class="conflict-side-label">這台裝置</div>' +
            '<div class="conflict-side-body">' + describeConflictSide(conflict.local) + '</div>' +
          '</div>' +
          '<div class="conflict-side">' +
            '<div class="conflict-side-label">另一台裝置</div>' +
            '<div class="conflict-side-body">' + describeConflictSide(conflict.remote) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="conflict-actions">' +
          '<button type="button" class="btn btn-secondary conflict-keep-local" ' +
            'data-card-id="' + escapeHtml(conflict.cardId) + '">保留這台裝置的版本</button>' +
          '<button type="button" class="btn btn-secondary conflict-keep-remote" ' +
            'data-card-id="' + escapeHtml(conflict.cardId) + '">保留另一台的版本</button>' +
        '</div>' +
        '<div class="conflict-note">' + escapeHtml(remoteTitle === localTitle ? '' :
          ('另一台的標題是「' + remoteTitle + '」')) + '</div>';

      list.appendChild(item);
    });
  }

  modal.classList.add('active');
  const firstBtn = list.querySelector('button');
  if (firstBtn) firstBtn.focus();
}


function describeConflictSide(card) {
  if (!card) return '<span class="conflict-missing">已刪除</span>';
  const rows = [
    ['狀態', STATUS_LABELS[card.status] || card.status],
    ['優先順序', PRIORITY_LABELS[card.priority] || card.priority],
    ['截止日', card.dueDate || '未設定']
  ];
  return rows.map(row =>
    '<div class="conflict-row"><span>' + escapeHtml(row[0]) + '</span>' +
    '<span>' + escapeHtml(row[1]) + '</span></div>'
  ).join('');
}


function closeConflictView() {
  const modal = document.getElementById('conflictModal');
  if (modal) modal.classList.remove('active');
}


// 使用者選定要保留哪一邊 → 把該版本寫回本機,並把這筆衝突標記為已解決
function resolveConflict(cardId, keep) {
  const conflicts = APP_STATE.conflicts || [];
  const conflict = conflicts.filter(c => c.cardId === cardId)[0];
  if (!conflict) return false;

  const chosen = keep === 'local' ? conflict.local : conflict.remote;

  // 選定版本的 rev 必須高過「兩邊原本的 rev」,不能只用 1。
  // conflict.local / conflict.remote 是 stripSyncFields 過的(rev 已被移除),
  // 若在這裡從 0 往上加,產生的 rev=1 會低於遠端那份,下次同步立刻被蓋回去,
  // 使用者會覺得「我明明選了,過一會又變回來」。
  const baseRev = Math.max(conflict.localRev || 0, conflict.remoteRev || 0);

  commitChange(() => {
    APP_STATE.cards = APP_STATE.cards.filter(c => c.id !== cardId);
    if (chosen) {
      const restored = JSON.parse(JSON.stringify(chosen));
      restored.id = cardId;
      restored.rev = baseRev + 1;
      restored.updatedAt = Date.now();
      restored.updatedBy = ensureDeviceId();
      APP_STATE.cards.push(restored);
    } else {
      addTombstone(cardId, Date.now(), ensureDeviceId());
    }
  });

  APP_STATE.conflicts = conflicts.filter(c => c.cardId !== cardId);
  saveState();
  updateSyncUI({});

  if (APP_STATE.conflicts.length === 0) closeConflictView();
  else openConflictView();

  announce(chosen ? '已保留選擇的版本' : '已刪除這張卡片');
  return true;
}
