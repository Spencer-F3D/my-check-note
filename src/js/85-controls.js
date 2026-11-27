/*
 * 85-controls.js
 *
 * 控制列行為:搜尋、優先順序/標籤/類型篩選、WIP 上限與清空資料。
 */


// ==================== 篩選 ====================
function handleSearchChange(e) {
  APP_STATE.filters.search = e.target.value.trim();
  render();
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
