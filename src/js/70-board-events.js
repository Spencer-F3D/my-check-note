/*
 * 70-board-events.js
 *
 * 看板層級的事件:拖曳、點擊委派與鍵盤導航。
 * 事件一律委派綁在 .board 上且只綁一次,重繪不會造成監聽器堆疊。
 */


// ==================== 拖曳功能 ====================
let draggedCard = null;

let boardEventsBound = false;

function attachCardEvents() {
  // 事件用委派綁在看板容器上,只綁一次:
  // 卡片每次重繪都會重建,逐一綁定會造成監聽器重複堆疊。
  if (boardEventsBound) return;

  const board = document.querySelector('.board');
  if (!board) return;

  boardEventsBound = true;
  board.addEventListener('click', handleBoardClick);
  board.addEventListener('keydown', handleBoardKeydown);
  board.addEventListener('dragstart', handleDragStart);
  board.addEventListener('dragend', handleDragEnd);
  board.addEventListener('dragover', handleDragOver);
  board.addEventListener('dragleave', handleDragLeave);
  board.addEventListener('drop', handleDrop);
}

function cardFromEvent(e) {
  if (!e.target || typeof e.target.closest !== 'function') return null;
  return e.target.closest('.card');
}

function listFromEvent(e) {
  if (!e.target || typeof e.target.closest !== 'function') return null;
  return e.target.closest('.card-list');
}

function handleDragStart(e) {
  const cardEl = cardFromEvent(e);
  if (!cardEl) return;

  draggedCard = cardEl;
  cardEl.classList.add('dragging');
  APP_STATE.selectedCardId = cardEl.dataset.cardId;
  cardEl.classList.add('selected');

  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', cardEl.dataset.cardId);
  }
}

function handleDragEnd() {
  if (draggedCard) draggedCard.classList.remove('dragging');
  draggedCard = null;
  clearDragOver();
  clearDropMarker();
}

function clearDragOver() {
  document.querySelectorAll('.card-list.drag-over').forEach(el => {
    el.classList.remove('drag-over');
  });
}

// 依游標在「卡片中線」的上下方,算出放開後會插入第幾位。
// 拖曳中的卡片仍在 DOM 裡,若它原本就在這個位置之前,插入點要往前扣一位,
// 否則「往下拖一格」會被算成原地不動。
function dropIndexFromEvent(list, e) {
  const cards = Array.from(list.querySelectorAll('.card'));
  const y = e.clientY;
  let index = cards.length;

  for (let i = 0; i < cards.length; i++) {
    const rect = cards[i].getBoundingClientRect();
    if (y < rect.top + rect.height / 2) {
      index = i;
      break;
    }
  }

  const draggedIndex = cards.indexOf(draggedCard);
  if (draggedIndex !== -1 && draggedIndex < index) index -= 1;
  return index;
}


function showDropMarker(list, index) {
  clearDropMarker();
  const cards = Array.from(list.querySelectorAll('.card:not(.dragging)'));
  if (!cards.length) {
    list.classList.add('drop-into-empty');
    return;
  }
  if (index >= cards.length) {
    cards[cards.length - 1].classList.add('drop-after');
  } else {
    cards[index].classList.add('drop-before');
  }
}


function clearDropMarker() {
  document.querySelectorAll('.card.drop-before, .card.drop-after').forEach(el => {
    el.classList.remove('drop-before');
    el.classList.remove('drop-after');
  });
  document.querySelectorAll('.card-list.drop-into-empty').forEach(el => {
    el.classList.remove('drop-into-empty');
  });
}


function handleDragOver(e) {
  const list = listFromEvent(e);
  if (!list || !draggedCard) return;

  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';

  if (!list.classList.contains('drag-over')) {
    clearDragOver();
    list.classList.add('drag-over');
  }

  // 即時顯示「會插在哪裡」,不然同欄位內拖曳完全看不出效果
  showDropMarker(list, dropIndexFromEvent(list, e));
}

function handleDragLeave(e) {
  const list = listFromEvent(e);
  if (!list) return;
  // 只有真的離開整個清單時才取消高亮(在卡片之間移動會不斷觸發 dragleave)
  if (e.relatedTarget && list.contains(e.relatedTarget)) return;
  list.classList.remove('drag-over');
  clearDropMarker();
}

function handleDrop(e) {
  const list = listFromEvent(e);
  if (!list || !draggedCard) return;

  e.preventDefault();

  const targetStatus = list.dataset.status;
  const cardId = draggedCard.dataset.cardId;
  const dropIndex = dropIndexFromEvent(list, e);

  list.classList.remove('drag-over');
  clearDropMarker();
  draggedCard.classList.remove('dragging');
  draggedCard = null;

  moveCard(cardId, targetStatus, dropIndex);
}


// ==================== 鍵盤導航 ====================
function handleBoardClick(e) {
  // 選單相關的點擊要先處理,而且不能冒泡成「選取卡片」或「開啟編輯」
  if (e.target && typeof e.target.closest === 'function') {
    const menuBtn = e.target.closest('.card-menu-btn');
    if (menuBtn) {
      e.stopPropagation();
      toggleCardMenu(menuBtn.closest('.card'));
      return;
    }

    const menuItem = e.target.closest('.card-menu-item');
    if (menuItem) {
      e.stopPropagation();
      const ownerCard = menuItem.closest('.card');
      if (ownerCard && !menuItem.disabled) {
        runCardMenuAction(ownerCard.dataset.cardId, menuItem.dataset.action);
      }
      return;
    }

    // 子任務勾選:阻止原生切換與冒泡,一律走 toggleSubtask 由狀態重繪,
    // 這樣 Ctrl+Z 才能把它當成一次可復原的變更。
    const subtaskRow = e.target.closest('.subtask-item');
    if (subtaskRow) {
      e.stopPropagation();
      e.preventDefault();
      const ownerCard = subtaskRow.closest('.card');
      const checkbox = subtaskRow.querySelector('input[data-subtask-id]');
      if (ownerCard && checkbox) {
        toggleSubtask(ownerCard.dataset.cardId, checkbox.dataset.subtaskId);
      }
      return;
    }
  }

  const cardEl = cardFromEvent(e);
  if (!cardEl) {
    closeAllCardMenus();
    return;
  }

  // 點在卡片其他地方就是收起選單,再進行選取
  closeAllCardMenus();

  const cardId = cardEl.dataset.cardId;
  // 只切換選取狀態,不重繪。
  // 選取在畫面上只是一個 class;整頁重繪會把剛展開的選單關掉、
  // 讓滑鼠底下的節點消失,而且對螢幕報讀器是一次無謂的內容變動。
  setSelectedCard(cardId);
  focusCard(cardId);
}

function handleBoardKeydown(e) {
  const cardEl = cardFromEvent(e);
  if (!cardEl) return;

  // 焦點落在卡片內的核取方塊時,交給 click 流程處理(空白鍵會觸發 click),
  // 不要在這裡攔成「開編輯」或「移動欄位」
  if (e.target && e.target.tagName === 'INPUT') return;

  // ---- 選單按鈕:Enter/空白/↓ 展開 ----
  if (e.target && typeof e.target.closest === 'function') {
    const menuBtn = e.target.closest('.card-menu-btn');
    if (menuBtn) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        const owner = menuBtn.closest('.card');
        toggleCardMenu(owner);
        if (e.key === 'ArrowDown') {
          const items = focusableMenuItems(owner);
          if (items.length) items[0].focus();
        }
      }
      return;
    }

    // ---- 選單項目:方向鍵移動、Esc 收合 ----
    const menuItem = e.target.closest('.card-menu-item');
    if (menuItem) {
      const owner = menuItem.closest('.card');
      const items = focusableMenuItems(owner);
      const index = items.indexOf(menuItem);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (items.length) items[index + 1] ? items[index + 1].focus() : items[0].focus();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (items.length) {
          items[index - 1] ? items[index - 1].focus() : items[items.length - 1].focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        const btn = owner ? owner.querySelector('.card-menu-btn') : null;
        closeAllCardMenus();
        if (btn) btn.focus();
        return;
      }
      // Enter / 空白鍵交給按鈕原生的 click 行為
      return;
    }
  }

  const cardId = cardEl.dataset.cardId;
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return;

  const currentIndex = STATUS_ORDER.indexOf(card.status);

  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const next = currentIndex + delta;

    if (next < 0 || next >= STATUS_ORDER.length) {
      announce(delta < 0 ? '已經在第一個欄位' : '已經在最後一個欄位');
      return;
    }
    if (moveCard(cardId, STATUS_ORDER[next])) {
      focusCard(cardId);
    }
    return;
  }

  // Alt + ↑/↓(Ctrl 亦可):在同一個欄位內上下移動一位。
  // 滑鼠可以拖曳排序,鍵盤也必須有等價操作。
  if ((e.altKey || e.ctrlKey) && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    if (nudgeCardInColumn(cardId, e.key === 'ArrowUp' ? -1 : 1)) {
      focusCard(cardId);
    }
    return;
  }

  if (e.key === 'Enter') {
    e.preventDefault();
    openEditModal(cardId);
    return;
  }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    if (confirm('確定要刪除「' + card.title + '」嗎?')) {
      deleteCard(cardId);
    }
    return;
  }
}
