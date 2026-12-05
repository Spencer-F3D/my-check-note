/*
 * 60-render.js
 *
 * 看板渲染與統計:把卡片資料變成 DOM,並同步欄位計數、統計列與焦點定位。
 * render() 是唯一的重繪入口,任何改動資料的流程最後都會回到這裡。
 */

function renderCard(card) {
  const div = document.createElement('div');
  div.className = 'card';
  div.draggable = true;
  div.tabIndex = 0;
  div.dataset.cardId = card.id;
  div.setAttribute('role', 'listitem');

  const priorityText = PRIORITY_LABELS[card.priority] || '中';

  if (APP_STATE.selectedCardId === card.id) {
    div.classList.add('selected');
    div.setAttribute('aria-current', 'true');
  }

  let dueDateHtml = '';
  let dueLabel = '';
  if (card.dueDate) {
    const overdue = isOverdue(card.dueDate);
    const today = isToday(card.dueDate);
    const dateClass = overdue ? 'overdue' : today ? 'today' : 'upcoming';
    // 不只靠顏色:逾期與今天到期都另有圖示與文字
    const icon = overdue ? '⚠' : today ? '⏰' : '📅';
    const suffix = overdue ? ' (已逾期)' : today ? ' (今天到期)' : '';
    dueLabel = overdue ? '已逾期 ' : today ? '今天到期 ' : '到期日 ';
    dueDateHtml =
      '<span class="card-due ' + dateClass + '">' +
        icon + ' ' + escapeHtml(card.dueDate) + escapeHtml(suffix) +
      '</span>';
  }

  let notesHtml = '';
  if (card.notes) {
    // 備註也可能命中搜尋關鍵字,同樣標出來
    notesHtml = '<div class="card-notes">' +
      highlightMatch(card.notes, APP_STATE.filters.search) + '</div>';
  }

  // ---- 學生情境:類型徽章(圖示 + 文字)、科目、相對期限、預估時間 ----
  const cardType = normalizeType(card.type);
  const typeInfo = TASK_TYPES[cardType];
  const typeBadgeHtml =
    '<span class="type-badge type-' + cardType + '">' +
      '<span aria-hidden="true">' + typeInfo.icon + '</span>' +
      escapeHtml(typeInfo.label) +
    '</span>';

  const subjectHtml = card.subject
    ? '<span class="card-subject">' + escapeHtml(card.subject) + '</span>'
    : '';

  let countdownText = '';
  let countdownHtml = '';
  if (card.dueDate) {
    const days = daysUntil(card.dueDate);
    if (days !== null) {
      countdownText = formatDueRelative(card.dueDate);
      const countdownClass = days < 0 ? 'overdue' : days <= 2 ? 'soon' : '';
      countdownHtml =
        '<span class="card-countdown' + (countdownClass ? ' ' + countdownClass : '') + '">' +
          escapeHtml(countdownText) +
        '</span>';
    }
  }

  const estimateHtml = card.estimateMin > 0
    ? '<span class="card-estimate">預估 ' + escapeHtml(formatMinutes(card.estimateMin)) + '</span>'
    : '';

  // 完成卡片告訴使用者「還剩幾天就會消失」,不要讓它默默被清掉
  let retentionHtml = '';
  const retentionText = formatRetention(card);
  if (retentionText) {
    retentionHtml = '<span class="card-retention">' +
      escapeHtml(retentionText) + '</span>';
  }

  // ---- 分階段子任務:進度條 + 可勾選清單 ----
  let subtasksHtml = '';
  const subtasks = card.subtasks || [];
  if (subtasks.length) {
    const total = subtasks.length;
    const doneCount = subtasks.filter(sub => sub.done).length;
    const percent = Math.round((doneCount / total) * 100);
    const rows = subtasks.map(sub => {
      const inputId = 'subtask-' + card.id + '-' + sub.id;
      return '<li>' +
        '<label class="subtask-item' + (sub.done ? ' subtask-done' : '') + '"' +
          ' for="' + escapeHtml(inputId) + '">' +
          '<input type="checkbox" id="' + escapeHtml(inputId) + '"' +
            ' data-subtask-id="' + escapeHtml(sub.id) + '"' +
            (sub.done ? ' checked' : '') +
            ' aria-label="' + escapeHtml(sub.title) + '">' +
          '<span class="subtask-item-label">' + escapeHtml(sub.title) + '</span>' +
        '</label>' +
      '</li>';
    }).join('');

    subtasksHtml =
      '<div class="card-subtasks">' +
        '<div class="subtask-summary">' +
          '<span>' + doneCount + ' / ' + total + '</span>' +
          '<span class="subtask-bar" role="progressbar" aria-valuemin="0"' +
            ' aria-valuemax="' + total + '" aria-valuenow="' + doneCount + '"' +
            ' aria-label="步驟進度 ' + doneCount + ' / ' + total + '">' +
            '<span class="subtask-bar-fill" style="width:' + percent + '%"></span>' +
          '</span>' +
        '</div>' +
        '<ul class="subtask-list">' + rows + '</ul>' +
        (doneCount === total
          ? '<div class="subtask-all-done">✓ 所有步驟已完成</div>'
          : '') +
      '</div>';
  }

  // 「更多」選單:把次要操作收進選單,卡片表面只留一個 ⋯ 按鈕。
  // 目前狀態/目前優先順序會在選單中停用,避免產生無效操作。
  const menuItems = [
    '<button type="button" class="card-menu-item" role="menuitem" data-action="edit">編輯</button>'
  ];

  STATUS_ORDER.forEach(st => {
    const isCurrent = st === card.status;
    menuItems.push(
      '<button type="button" class="card-menu-item" role="menuitem" ' +
        'data-action="move:' + st + '"' +
        (isCurrent ? ' disabled aria-disabled="true"' : '') + '>' +
        '移到「' + STATUS_LABELS[st] + '」' + (isCurrent ? '(目前)' : '') +
      '</button>'
    );
  });

  ['high', 'medium', 'low'].forEach(pr => {
    const isCurrent = pr === card.priority;
    menuItems.push(
      '<button type="button" class="card-menu-item" role="menuitem" ' +
        'data-action="priority:' + pr + '"' +
        (isCurrent ? ' disabled aria-disabled="true"' : '') + '>' +
        '優先順序:' + PRIORITY_LABELS[pr] + (isCurrent ? '(目前)' : '') +
      '</button>'
    );
  });

  menuItems.push(
    '<button type="button" class="card-menu-item" role="menuitem" data-action="duplicate">複製卡片</button>'
  );
  menuItems.push(
    '<button type="button" class="card-menu-item card-menu-danger" role="menuitem" data-action="delete">刪除</button>'
  );

  div.innerHTML =
    '<div class="card-title">' + highlightMatch(card.title, APP_STATE.filters.search) + '</div>' +
    notesHtml +
    '<div class="card-meta">' +
      typeBadgeHtml +
      subjectHtml +
      dueDateHtml +
      countdownHtml +
      '<span class="priority-badge priority-' + card.priority + '">' +
        priorityText +
      '</span>' +
      estimateHtml +
      retentionHtml +
      (card.tags || [])
        .map(tag => '<span class="tag">' + escapeHtml(tag) + '</span>')
        .join('') +
    '</div>' +
    subtasksHtml +
    '<button type="button" class="card-menu-btn" aria-haspopup="menu" ' +
      'aria-expanded="false">&hellip;</button>' +
    '<div class="card-menu" role="menu" hidden>' + menuItems.join('') + '</div>';

  // 標題可能含引號等字元,用 setAttribute 寫入才不會破壞屬性結構
  div.querySelector('.card-menu-btn')
    .setAttribute('aria-label', '更多操作:' + card.title);

  div.setAttribute(
    'aria-label',
    card.title + ',' + typeInfo.label +
    (card.subject ? ',' + card.subject : '') +
    ',' + STATUS_LABELS[card.status] +
    ',優先順序 ' + priorityText +
    (dueLabel ? ',' + dueLabel + card.dueDate : '') +
    (countdownText ? ',' + countdownText : '')
  );

  return div;
}

function render() {
  // 重繪會重建所有卡片節點,舊選單節點一併作廢
  openMenuCardId = null;

  pruneStaleFilters();
  const filtered = getFilteredCards();

  updateStats();
  updateFilterSummary(filtered.length);

  STATUS_ORDER.forEach(status => {
    const list = document.getElementById('list-' + status);
    const countEl = document.getElementById('count-' + status);
    if (!list) return;

    // 同一欄內的順序由 card.order 決定(拖曳/鍵盤調整的結果),
    // 篩選只影響「出現哪些卡」,不影響它們之間的相對順序。
    const visible = filtered
      .filter(c => c.status === status)
      .sort(compareCardOrder);
    list.innerHTML = '';

    if (visible.length === 0) {
      list.innerHTML = '<div class="empty-state">無任務</div>';
    } else {
      visible.forEach(card => list.appendChild(renderCard(card)));
    }

    if (countEl) {
      countEl.textContent = visible.length;
      countEl.setAttribute(
        'aria-label',
        STATUS_LABELS[status] + ' ' + visible.length + ' 張'
      );
    }
  });

  updateTagFilter();
  updateTypeFilter();
  updateFocusPanel();
  updateWorkload();
  updateWipState();
  attachCardEvents();
}

function updateWipState() {
  const input = document.getElementById('wipLimitInput');
  if (input && document.activeElement !== input) {
    input.value = APP_STATE.wipLimit;
  }

  const column = document.querySelector('.column[data-status="inProgress"]');
  if (!column) return;

  const count = APP_STATE.cards.filter(c => c.status === 'inProgress').length;
  column.classList.toggle('at-limit', count >= APP_STATE.wipLimit);
}


// 統計一律反映「全部」卡片,不受篩選影響,避免數字隨篩選跳動造成誤解
function updateStats() {
  const cards = APP_STATE.cards;
  document.getElementById('stat-total').textContent = cards.length;
  document.getElementById('stat-todo').textContent =
    cards.filter(c => c.status === 'todo').length;
  document.getElementById('stat-inProgress').textContent =
    cards.filter(c => c.status === 'inProgress').length;
  document.getElementById('stat-done').textContent =
    cards.filter(c => c.status === 'done').length;
  document.getElementById('stat-overdue').textContent =
    cards.filter(c => c.dueDate && isOverdue(c.dueDate)).length;
}

function updateFilterSummary(visibleCount) {
  const box = document.getElementById('filterSummary');
  if (!box) return;

  if (!filtersActive()) {
    box.hidden = true;
    return;
  }

  box.hidden = false;
  document.getElementById('filterCount').textContent = visibleCount;
  document.getElementById('filterTotal').textContent = APP_STATE.cards.length;
}

function updateTagFilter() {
  const allTags = new Set();
  APP_STATE.cards.forEach(card => {
    (card.tags || []).forEach(tag => allTags.add(tag));
  });

  const options = [{ value: '', label: '所有標籤' }];
  Array.from(allTags).sort().forEach(tag => {
    options.push({ value: tag, label: tag });
  });

  syncSelectOptions(
    document.getElementById('tagFilter'),
    options,
    APP_STATE.filters.tag
  );
}

// 選取一張卡片。
//
// 原本的寫法是 `APP_STATE.selectedCardId = id; render(); focusCard(id);`。
// 但「選取」在畫面上只是一個 .selected class,為了加上這個 class 而整頁重繪,
// 代價是:所有卡片節點重建、展開中的選單被關掉、滑鼠位置下的元素消失、
// 螢幕報讀器被整份內容變動打斷,而且還要再查一次 DOM 才能把焦點放回去。
// 這裡只切換 class,不重建任何節點。
function setSelectedCard(cardId) {
  const next = cardId || null;
  if (APP_STATE.selectedCardId === next) return;
  APP_STATE.selectedCardId = next;

  const cards = document.querySelectorAll('.board .card');
  for (let i = 0; i < cards.length; i++) {
    const isSelected = cards[i].dataset.cardId === next;
    cards[i].classList.toggle('selected', isSelected);
    // role=listitem 沒有 aria-selected,用 aria-current 表達「目前這一張」,
    // 螢幕報讀器才不會只靠顏色差異。
    if (isSelected) {
      cards[i].setAttribute('aria-current', 'true');
    } else {
      cards[i].removeAttribute('aria-current');
    }
  }
}

function focusCard(cardId) {
  if (!cardId) return;
  // cardId 會進到 CSS 選擇器裡,必須先跳脫。若不是用 CSS.escape,
  // 任何含引號或反斜線的 id 都會讓 querySelector 丟出 SyntaxError,
  // 整個「新增/編輯後把焦點移回卡片」的流程就中斷了。
  const safeId = (typeof CSS !== 'undefined' && CSS.escape)
    ? CSS.escape(cardId)
    : String(cardId).replace(/["\\]/g, '\\$&');
  const el = document.querySelector('.card[data-card-id="' + safeId + '"]');
  if (el) el.focus();
}
