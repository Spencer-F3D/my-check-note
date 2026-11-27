/*
 * 90-bootstrap.js
 *
 * 啟動:載入資料、清除過期卡片、綁定所有事件、首次渲染與啟動播報。
 * 檔尾的 init() 是整個應用程式的進入點,因此本檔必須最後載入。
 */

// 載入時自動清除的張數,供啟動播報使用
let retentionPurgedAtLoad = 0;


// ==================== 初始化 ====================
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

  document.getElementById('addCardBtn').addEventListener('click', openAddModal);
  document.getElementById('closeModalBtn').addEventListener('click', closeModal);
  document.getElementById('cancelModalBtn').addEventListener('click', closeModal);
  document.getElementById('cardForm').addEventListener('submit', handleFormSubmit);

  document.getElementById('deleteCardBtn').addEventListener('click', () => {
    const id = document.getElementById('cardId').value;
    const card = APP_STATE.cards.find(c => c.id === id);
    if (card && confirm('確定要刪除「' + card.title + '」嗎?')) {
      deleteCard(id);
      closeModal();
    }
  });

  document.getElementById('searchBox').addEventListener('input', handleSearchChange);
  document.getElementById('priorityFilter').addEventListener('change', handlePriorityFilterChange);
  document.getElementById('tagFilter').addEventListener('change', handleTagFilterChange);
  document.getElementById('resetFilterBtn').addEventListener('click', resetFilters);
  document.getElementById('typeFilter').addEventListener('change', handleTypeFilterChange);

  // 學生情境:類型切換時才顯示「我已報名」,批量新增同理
  document.getElementById('cardType').addEventListener('change', syncFormTypeVisibility);
  document.getElementById('bulkType').addEventListener('change', syncBulkTypeVisibility);
  document.getElementById('addSubtaskBtn').addEventListener('click', () => {
    modalSubtasks.push({
      id: 'sub-' + Math.random().toString(36).substr(2, 9),
      title: '',
      done: false
    });
    renderSubtaskEditor();
    const inputs = document.querySelectorAll('#subtaskEditor input[type="text"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  document.getElementById('bulkAddBtn').addEventListener('click', openBulkModal);
  document.getElementById('bulkForm').addEventListener('submit', handleBulkSubmit);
  document.getElementById('closeBulkBtn').addEventListener('click', closeBulkModal);
  document.getElementById('cancelBulkBtn').addEventListener('click', closeBulkModal);
  document.getElementById('bulkModal').addEventListener('click', e => {
    if (e.target.id === 'bulkModal') closeBulkModal();
  });

  // 今日焦點:點一下直接跳到看板上那張卡片
  document.getElementById('focusList').addEventListener('click', e => {
    if (!e.target || typeof e.target.closest !== 'function') return;
    const item = e.target.closest('.focus-item');
    if (!item) return;
    const cardId = item.dataset.focusCardId;
    APP_STATE.selectedCardId = cardId;
    render();
    focusCard(cardId);
    announce('已跳到卡片');
  });

  const wipInput = document.getElementById('wipLimitInput');
  wipInput.addEventListener('change', handleWipLimitChange);
  wipInput.addEventListener('blur', handleWipLimitChange);

  document.getElementById('undoBtn').addEventListener('click', undo);
  document.getElementById('clearBtn').addEventListener('click', handleClearData);

  // 點擊對話框背景關閉
  document.getElementById('cardModal').addEventListener('click', e => {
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
        const btn = document.querySelector(
          '.card[data-card-id="' + openMenuCardId + '"] .card-menu-btn'
        );
        closeAllCardMenus();
        if (btn) btn.focus();
        return;
      }

      const bulkModal = document.getElementById('bulkModal');
      if (bulkModal.classList.contains('active')) {
        closeBulkModal();
        return;
      }

      const modal = document.getElementById('cardModal');
      if (modal.classList.contains('active')) closeModal();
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

  const startupNotes = [];
  if (retentionPurgedAtLoad > 0) {
    startupNotes.push('已自動清除 ' + retentionPurgedAtLoad +
      ' 張完成超過 ' + RETENTION_DONE_DAYS + ' 天的卡片');
  }
  if (skippedUnregisteredCount > 0) {
    startupNotes.push('有 ' + skippedUnregisteredCount +
      ' 張未報名的比賽沒有寫入看板,原始資料已備份');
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
