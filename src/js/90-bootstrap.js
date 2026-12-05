/*
 * 90-bootstrap.js
 *
 * 啟動:載入資料、清除過期卡片、綁定所有事件、首次渲染與啟動播報。
 * 檔尾的 init() 是整個應用程式的進入點,因此本檔必須最後載入。
 */

// 載入時自動清除的張數,供啟動播報使用
let retentionPurgedAtLoad = 0;


// ==================== 初始化 ====================
// 綁定事件的統一入口。原本全篇都是
//   document.getElementById('x').addEventListener(...)
// 只要有一個 id 在 HTML 裡被改名或漏掉,啟動就會在那一行丟出
// TypeError 並中斷,後面所有的事件(包括渲染與同步)全部不會綁上,
// 使用者看到的是「開得起來但每一顆按鈕都沒反應」。
// 走這個入口的話,缺元素只會少一個功能,並留一行 console 警告。
function on(id, eventName, handler) {
  const el = document.getElementById(id);
  if (!el) {
    console.warn('[看板] 找不到元素 #' + id + ',已略過 ' + eventName + ' 事件綁定');
    return null;
  }
  el.addEventListener(eventName, handler);
  return el;
}
// 是否跑在 Android 外殼(APK)內。
// MainActivity 會注入 window.AndroidBridge.isOfflineApp(),回傳 true。
// 用 try/catch 包住:注入失敗時當成一般網頁,不要讓啟動因此中斷。
function isAndroidShell() {
  try {
    return typeof window.AndroidBridge !== 'undefined' &&
      window.AndroidBridge !== null &&
      typeof window.AndroidBridge.isOfflineApp === 'function' &&
      window.AndroidBridge.isOfflineApp() === true;
  } catch (e) {
    return false;
  }
}

// 清掉殘留的 Service Worker 註冊與快取。
// 只在外殼內呼叫;網頁版若被呼叫到,下次載入就會失去離線能力,
// 所以呼叫端一定要先確認 isAndroidShell()。
function unregisterStaleServiceWorkers() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  // 先解除註冊,再清快取 —— 順序反過來的話,還沒解除的 Service Worker
  // 可能在這中間又把自己安裝回去,清了等於白清。
  navigator.serviceWorker.getRegistrations().then(list => {
    if (!list || list.length === 0) return null;
    return Promise.all(list.map(reg => reg.unregister().catch(() => false)))
      .then(() => {
        console.warn('[看板] 已解除 ' + list.length + ' 個殘留的 Service Worker 註冊');
        return null;
      });
  }).then(() => {
    if (typeof caches === 'undefined' || !caches.keys) return null;
    return caches.keys().then(keys => Promise.all(
      keys.map(key => caches.delete(key).catch(() => false))
    ));
  }).catch(() => { /* 清不掉不影響畫面,原生層每次啟動也會再清一次 */ });
}

function init() {
  const loaded = loadState();
  // 只有在「從未存過資料」或「資料壞掉」時才載入範例資料。
  // 使用者主動清空成 0 張後重新整理,不該又冒出範例卡片。
  if (!loaded) {
    loadExampleData();
  }

  // 自動清除要在建立復原基準「之前」跑,否則基準本身就含著已過期的卡片
  retentionPurgedAtLoad = purgeExpiredDoneCards({ announce: false });

  resetHistory();

  on('addCardBtn', 'click', openAddModal);
  on('closeModalBtn', 'click', closeModal);
  on('cancelModalBtn', 'click', closeModal);
  on('cardForm', 'submit', handleFormSubmit);

  on('deleteCardBtn', 'click', () => {
    const idField = document.getElementById('cardId');
    const id = idField ? idField.value : '';
    const card = APP_STATE.cards.find(c => c.id === id);
    if (card && confirm('確定要刪除「' + card.title + '」嗎?')) {
      deleteCard(id);
      closeModal();
    }
  });

  on('searchBox', 'input', handleSearchChange);
  on('priorityFilter', 'change', handlePriorityFilterChange);
  on('tagFilter', 'change', handleTagFilterChange);
  on('resetFilterBtn', 'click', resetFilters);
  on('typeFilter', 'change', handleTypeFilterChange);

  // 學生情境:類型切換時才顯示「我已報名」,批量新增同理
  on('cardType', 'change', syncFormTypeVisibility);
  on('bulkType', 'change', syncBulkTypeVisibility);
  on('addSubtaskBtn', 'click', () => {
    modalSubtasks.push({
      id: 'sub-' + randomToken(9),
      title: '',
      done: false
    });
    renderSubtaskEditor();
    const inputs = document.querySelectorAll('#subtaskEditor input[type="text"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  on('bulkAddBtn', 'click', openBulkModal);
  on('bulkForm', 'submit', handleBulkSubmit);
  on('closeBulkBtn', 'click', closeBulkModal);
  on('cancelBulkBtn', 'click', closeBulkModal);
  on('bulkModal', 'click', e => {
    if (e.target.id === 'bulkModal') closeBulkModal();
  });

  // 今日焦點:點一下直接跳到看板上那張卡片
  on('focusList', 'click', e => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    const item = e.target.closest('.focus-item');
    if (!item) return;
    const cardId = item.dataset.focusCardId;
    setSelectedCard(cardId);
    focusCard(cardId);
    announce('已跳到卡片');
  });

  const wipInput = on('wipLimitInput', 'change', handleWipLimitChange);
  if (wipInput) wipInput.addEventListener('blur', handleWipLimitChange);

  // 儲存失敗提示的兩個動作:一個給出路(匯出),一個只是收起橫幅。
  on('storageAlertExportBtn', 'click', () => {
    handleExport();
  });
  on('storageAlertCloseBtn', 'click', () => {
    syncStorageFailureBanner('');
  });

  on('exportCsvBtn', 'click', handleExportCsv);
  on('exportMarkdownBtn', 'click', handleExportMarkdown);
  on('undoBtn', 'click', undo);
  on('clearBtn', 'click', handleClearData);

  // ---- 同步 ----
  const syncSettingsBtn = document.getElementById('syncSettingsBtn');
  if (syncSettingsBtn) {
    syncSettingsBtn.addEventListener('click', openSyncSettings);
  }
  const syncRetryBtn = document.getElementById('syncRetryBtn');
  if (syncRetryBtn) {
    syncRetryBtn.addEventListener('click', () => {
      announce('正在重試同步');
      requestSyncNow().then(result => {
        if (result.status === 'ok') announce('同步完成');
        else if (result.status === 'error') {
          announce('同步失敗:' + result.error);
          scheduleSyncRetry();
        }
      });
    });
  }
  const syncConflictBtn = document.getElementById('syncConflictBtn');
  if (syncConflictBtn) {
    syncConflictBtn.addEventListener('click', openConflictView);
  }
  const syncForm = document.getElementById('syncForm');
  if (syncForm) syncForm.addEventListener('submit', handleSyncSettingsSubmit);
  const syncTransport = document.getElementById('syncTransport');
  if (syncTransport) {
    syncTransport.addEventListener('change', () => {
      const group = document.getElementById('syncTokenGroup');
      if (group) group.hidden = syncTransport.value !== 'gist';
    });
  }
  ['closeSyncBtn', 'cancelSyncBtn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', closeSyncSettings);
  });
  ['closeConflictBtn', 'closeConflictOkBtn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', closeConflictView);
  });
  const syncModal = document.getElementById('syncModal');
  if (syncModal) {
    syncModal.addEventListener('click', e => {
      if (e.target.id === 'syncModal') closeSyncSettings();
    });
  }
  const conflictModal = document.getElementById('conflictModal');
  if (conflictModal) {
    conflictModal.addEventListener('click', e => {
      if (e.target.id === 'conflictModal') closeConflictView();
      const btn = e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      const cardId = btn.getAttribute('data-card-id');
      if (!cardId) return;
      if (btn.classList.contains('conflict-keep-local')) resolveConflict(cardId, 'local');
      if (btn.classList.contains('conflict-keep-remote')) resolveConflict(cardId, 'remote');
      if (btn.classList.contains('conflict-keep-both')) resolveConflict(cardId, 'both');
    });
  }

  // ---- 資料備份 ----
  const exportBtn = document.getElementById('exportBtn');
  if (exportBtn) exportBtn.addEventListener('click', handleExport);
  const importBtn = document.getElementById('importBtn');
  const importFile = document.getElementById('importFile');
  if (importBtn && importFile) {
    importBtn.addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', () => {
      if (importFile.files && importFile.files[0]) {
        handleImportFile(importFile.files[0]);
        importFile.value = '';
      }
    });
  }

  // 點擊對話框背景關閉
  on('cardModal', 'click', e => {
    if (e.target.id === 'cardModal') closeModal();
  });

  // 點擊選單以外的任何地方都收起選單
  document.addEventListener('click', e => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    if (e.target.closest('.card-menu') || e.target.closest('.card-menu-btn')) return;
    closeAllCardMenus();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      // 選單優先於對話框收合
      if (openMenuCardId) {
        const safeId = (typeof CSS !== 'undefined' && CSS.escape)
          ? CSS.escape(openMenuCardId)
          : String(openMenuCardId).replace(/["\\]/g, '\\$&');
        const btn = document.querySelector(
          '.card[data-card-id="' + safeId + '"] .card-menu-btn'
        );
        closeAllCardMenus();
        if (btn) btn.focus();
        return;
      }

      const bulkModal = document.getElementById('bulkModal');
      if (bulkModal && bulkModal.classList.contains('active')) {
        closeBulkModal();
        return;
      }

      const conflictModalEl = document.getElementById('conflictModal');
      if (conflictModalEl && conflictModalEl.classList.contains('active')) {
        closeConflictView();
        return;
      }

      const syncModalEl = document.getElementById('syncModal');
      if (syncModalEl && syncModalEl.classList.contains('active')) {
        closeSyncSettings();
        return;
      }

      const modal = document.getElementById('cardModal');
      if (modal && modal.classList.contains('active')) closeModal();
      return;
    }

    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const typing = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

    // Ctrl+Z / Cmd+Z 復原(在輸入框內保留瀏覽器原生的文字復原)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !typing &&
        String(e.key).toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  });

  render();

  // ---- 同步啟動 ----
  // 裝置身分必須在任何變更之前就有,否則第一次編輯會沒有 updatedBy。
  ensureDeviceId();
  startSyncLoop();
  updateSyncUI({});
  // 上次失敗過就接回退避計時,不必等使用者手動重試
  if (APP_STATE.retry && APP_STATE.retry.nextRetryAt) {
    scheduleSyncRetry();
  }
  // 開機先試一次(離線或未設定時 runSync 會自己早退,不會產生錯誤)
  runSync();

  // 頁尾版本號由 APP_VERSION 這一個來源決定,不在 HTML 裡寫死,
  // 否則改版時很容易只改了一處。
  const versionEl = document.getElementById('appVersion');
  if (versionEl) versionEl.textContent = 'V' + APP_VERSION;

  // 頁面長時間開著時,靠計時器定期檢查是否有完成卡片到期。
  // 另外在分頁重新回到前景時再檢查一次 —— 背景分頁的計時器會被瀏覽器節流,
  // 只靠 setInterval 可能延後很久才清除。
  setInterval(() => { purgeExpiredDoneCards(); }, PURGE_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) purgeExpiredDoneCards();
  });

  // ---- 跨分頁同步 ----
  // 沒有這段的話,兩個分頁同時開著就是「後寫入者全贏」:
  // A 分頁新增一張卡,B 分頁完全不知道,接著 B 做任何操作就拿它那份
  // 舊的 cards 整包寫回去 —— A 剛新增的卡片無聲消失,也沒有任何提示。
  // 這在桌面版很容易踩到(開兩個視窗、或一個視窗一個 PWA)。
  //
  // storage 事件只會在其他分頁寫入時觸發(同一個分頁自己寫不會通知自己),
  // 所以不會形成迴圈。收到之後重新載入狀態再重繪。
  window.addEventListener('storage', e => {
    // key 為 null 代表整個 localStorage 被清掉(clear())
    if (e.key !== null && e.key !== STORAGE_KEY) return;

    // 本機若有尚未推送的變更,直接整份覆蓋會把它們蓋掉。
    // 這種情況保底做法是先把自己存回去…但那又會蓋掉對方的變更。
    // 正確的解法是交給同步機制合併:重載基準、保留 pending,
    // 下一次 runSync 會用 mergeSnapshots 把兩邊併起來。
    const hadPending = (APP_STATE.pending || []).length > 0;
    const previousPending = (APP_STATE.pending || []).slice();

    if (!loadState()) {
      // 對方寫了壞資料 → 保持現狀,不要跟著壞掉
      return;
    }

    if (hadPending) {
      // loadState 會用對方的 pending 覆蓋,這裡把自己的補回去,
      // 否則「還沒推上去的變更」會被對方那份比較舊的清單取代。
      const merged = previousPending.slice();
      (APP_STATE.pending || []).forEach(id => {
        if (merged.indexOf(id) === -1) merged.push(id);
      });
      APP_STATE.pending = merged;
    }

    // 歷史快照是「這個分頁自己的操作軌跡」,外部變更進來後原本的快照
    // 已與現況不符,直接復原會把對方的資料整批洗掉,所以重設。
    resetHistory();
    render();
    updateSyncUI({});
    announce(hadPending
      ? '另一個分頁更新了資料,已重新載入;本機未同步的變更保留'
      : '另一個分頁更新了資料,已重新載入');
  });

  // ---- Service Worker ----
  // APK 內一律不註冊,而且要把舊的註冊清掉。
  //
  // 原因(這是「HTML 出來了但完全沒有樣式」的真正根因):
  // 外殼把頁面放在 https://appassets.androidplatform.net/ 這個假來源站台上,
  // 資源由 MainActivity.shouldInterceptRequest 直接從 assets 讀出來。
  // 但 Service Worker 自己發出的請求「不會」經過 shouldInterceptRequest,
  // 它會真的去打 DNS 查這個不存在的網域 → 全部失敗。
  // 於是:install 時 cache.add() 全滅,fetch 時又快取不到東西,
  // 每一個 CSS / JS 都變成失敗回應 —— HTML 有渲染,樣式與腳本全滅。
  // APK 內的資源本來就在本機,不需要離線快取,所以直接不註冊最乾淨。
  if (isAndroidShell()) {
    // 已經安裝過的舊版可能留下註冊(而且可能正卡在上面那個失敗狀態),
    // 這裡主動解除,讓下一次載入回到直接走 assets 的路徑。
    unregisterStaleServiceWorkers();
  } else if ('serviceWorker' in navigator &&
      (location.protocol === 'https:' || location.protocol === 'http:')) {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      // 註冊失敗不影響 App:最壞情況只是離線時網頁版打不開
      console.warn('Service Worker 註冊失敗:', err);
    });
  }

  const startupNotes = [];
  if (retentionPurgedAtLoad > 0) {
    startupNotes.push('已自動清除 ' + retentionPurgedAtLoad +
      ' 張完成超過 ' + RETENTION_DONE_DAYS + ' 天的卡片');
  }
  if (skippedUnregisteredCount > 0) {
    startupNotes.push('有 ' + skippedUnregisteredCount +
      ' 張未報名的比賽沒有寫入看板,原始資料已備份');
  }
  if (skippedInvalidCount > 0) {
    startupNotes.push('有 ' + skippedInvalidCount +
      ' 張卡片資料損壞已略過(其餘資料正常載入),原始內容已備份');
    console.warn('[看板] 略過 ' + skippedInvalidCount + ' 張損壞的卡片');
  }
  if (migratedCount > 0) {
    startupNotes.push('已將 ' + migratedCount + ' 張「待確認」卡片移至「待辦」');
    console.info('[看板] 已遷移 ' + migratedCount + ' 張舊版「待確認」卡片');
  }
  if (startupNotes.length > 0) {
    announce(startupNotes.join(';'));
  }
}

// 進入點:所有函式都已宣告(會提升),此時才真正啟動應用程式。
init();
