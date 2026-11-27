/*
 * 50-filters.js
 *
 * 篩選條件的判定與套用。篩選不改變資料,只決定哪些卡片要出現在畫面上。
 */


// ==================== 渲染 ====================
function filtersActive() {
  return Boolean(
    APP_STATE.filters.search ||
    APP_STATE.filters.priority ||
    APP_STATE.filters.tag ||
    APP_STATE.filters.type
  );
}

function getFilteredCards() {
  let filtered = APP_STATE.cards;

  if (APP_STATE.filters.search) {
    const search = APP_STATE.filters.search.toLowerCase();
    filtered = filtered.filter(card =>
      String(card.title || '').toLowerCase().includes(search) ||
      String(card.notes || '').toLowerCase().includes(search) ||
      String(card.subject || '').toLowerCase().includes(search) ||
      (card.tags || []).some(tag => String(tag).toLowerCase().includes(search))
    );
  }

  if (APP_STATE.filters.type) {
    filtered = filtered.filter(
      card => normalizeType(card.type) === APP_STATE.filters.type
    );
  }

  if (APP_STATE.filters.priority) {
    filtered = filtered.filter(card => card.priority === APP_STATE.filters.priority);
  }

  if (APP_STATE.filters.tag) {
    filtered = filtered.filter(card => (card.tags || []).includes(APP_STATE.filters.tag));
  }

  return filtered;
}


// 若目前篩選的標籤已經不存在(例如最後一張帶該標籤的卡片被刪除),
// 篩選會讓看板永遠空白 → 自動解除。
function pruneStaleFilters() {
  if (!APP_STATE.filters.tag) return;

  const stillExists = APP_STATE.cards.some(
    card => (card.tags || []).includes(APP_STATE.filters.tag)
  );
  if (!stillExists) {
    APP_STATE.filters.tag = '';
    const select = document.getElementById('tagFilter');
    if (select) select.value = '';
  }
}
