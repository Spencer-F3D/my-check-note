/*
 * 85-controls.js
 *
 * 控制列行為:搜尋、優先順序/標籤/類型篩選、WIP 上限與清空資料。
 */


// ==================== 篩選 ====================
// 搜尋框每按一鍵都重新過濾一次。卡片多時,每個按鍵都要重建整份 DOM,
// 在較慢的手機上會讓輸入感變得黏滯,而且中間態(打到一半的關鍵字)本來
// 就不需要立刻反映。這裡用一個短延遲把連續輸入合併成一次重繪;
// 清空或貼上這種「一次到位」的變更仍然會很快反映。
const SEARCH_DEBOUNCE_MS = 150;
let searchTimer = null;

function handleSearchChange(e) {
  APP_STATE.filters.search = e.target.value.trim();
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchTimer = null;
    render();
  }, SEARCH_DEBOUNCE_MS);
}

// 篩選條件被程式改掉時(清除篩選、匯入備份),要取消尚未執行的重繪,
// 否則舊的計時器會在狀態已變之後又重繪一次。
function cancelPendingSearch() {
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}

function handlePriorityFilterChange(e) {
  APP_STATE.filters.priority = e.target.value;
  render();
}

function handleTagFilterChange(e) {
  APP_STATE.filters.tag = e.target.value;
  render();
}

function handleTypeFilterChange(e) {
  APP_STATE.filters.type = e.target.value;
  render();
}

function resetFilters() {
  cancelPendingSearch();
  APP_STATE.filters.search = '';
  APP_STATE.filters.priority = '';
  APP_STATE.filters.tag = '';
  APP_STATE.filters.type = '';

  document.getElementById('searchBox').value = '';
  document.getElementById('priorityFilter').value = '';
  document.getElementById('tagFilter').value = '';
  document.getElementById('typeFilter').value = '';

  render();
  announce('已清除所有篩選條件');
}


// ==================== WIP 上限 ====================
function handleWipLimitChange(e) {
  const parsed = parseInt(e.target.value, 10);

  if (isNaN(parsed)) {
    e.target.value = APP_STATE.wipLimit;
    return;
  }

  const value = Math.min(20, Math.max(1, parsed));
  e.target.value = value;

  if (value === APP_STATE.wipLimit) return;

  APP_STATE.wipLimit = value;
  saveState();
  render();
  announce('進行中上限已設為 ' + value + ' 張');
}


// ==================== 清空 ====================
function handleClearData() {
  if (APP_STATE.cards.length === 0) {
    announce('看板已經是空的');
    return;
  }

  const count = APP_STATE.cards.length;
  if (!confirm('確定要清空全部 ' + count + ' 張卡片嗎?可用「復原」救回。')) {
    return;
  }

  APP_STATE.selectedCardId = null;
  commitChange(() => {
    APP_STATE.cards = [];
  });
  announce('已清空 ' + count + ' 張卡片,可按復原救回');
}
