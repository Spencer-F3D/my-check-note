/*
 * 45-card-menu.js
 *
 * 卡片右上「更多」選單:展開/收合、圖層提升、鍵盤焦點移動與動作分派。
 */


// ==================== 卡片「更多」選單 ====================
// 同時只允許一個選單展開;選單是卡片內的 DOM,重繪後自然回到收合狀態。
let openMenuCardId = null;

function closeAllCardMenus() {
  document.querySelectorAll('.card-menu').forEach(menu => {
    menu.hidden = true;
  });
  // 收合後把提升過的層級還原,不讓卡片一直浮在別人身上
  document.querySelectorAll('.card.menu-open').forEach(cardEl => {
    cardEl.classList.remove('menu-open');
  });
  document.querySelectorAll('.card-menu-btn').forEach(btn => {
    btn.setAttribute('aria-expanded', 'false');
  });
  openMenuCardId = null;
}

function toggleCardMenu(cardEl) {
  if (!cardEl) return;
  const cardId = cardEl.dataset.cardId;
  const wasOpen = openMenuCardId === cardId;

  closeAllCardMenus();
  if (wasOpen) return;

  const menu = cardEl.querySelector('.card-menu');
  const btn = cardEl.querySelector('.card-menu-btn');
  if (!menu || !btn) return;

  menu.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  openMenuCardId = cardId;

  // 提升卡片本身的層級,選單才蓋得過下方卡片(只調選單的 z-index 無效)
  cardEl.classList.add('menu-open');

  // 空間不足時改向上展開:手機上卡片常落在視窗底部,
  // 一律往下開會讓選單超出可視範圍(實測 375x667 時底部超出 186px)。
  menu.classList.remove('card-menu-up');
  const rect = menu.getBoundingClientRect();
  if (rect.bottom > window.innerHeight && rect.top > window.innerHeight - rect.bottom) {
    menu.classList.add('card-menu-up');
    const flipped = menu.getBoundingClientRect();
    // 向上展開仍然放不下時(極矮的視窗), 退回原本的向下展開
    if (flipped.top < 0) menu.classList.remove('card-menu-up');
  }
}

function focusableMenuItems(cardEl) {
  if (!cardEl) return [];
  return Array.prototype.slice.call(
    cardEl.querySelectorAll('.card-menu-item:not([disabled])')
  );
}

function setPriority(cardId, priority) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return false;
  if (!PRIORITY_LABELS[priority]) return false;
  // 已經是該優先順序:不佔用一格復原歷史
  if (card.priority === priority) return true;

  const title = card.title;
  commitChange(() => {
    const target = APP_STATE.cards.find(c => c.id === cardId);
    target.priority = priority;
    target.updatedAt = Date.now();
  });
  announce('「' + title + '」優先順序已設為「' + PRIORITY_LABELS[priority] + '」');
  return true;
}

function duplicateCard(cardId) {
  const source = APP_STATE.cards.find(c => c.id === cardId);
  if (!source) return false;

  // 複製也不能成為繞道:來源若是未報名的比賽,一樣不得產生新卡片
  if (!isContestRegistered(source)) {
    announce('這張比賽卡片標記為未報名,無法複製;請先編輯並確認已報名');
    return false;
  }

  // 複製到「進行中」同樣受 WIP 上限約束,不能藉此繞過限制
  if (source.status === 'inProgress') {
    const inProgressCount =
      APP_STATE.cards.filter(c => c.status === 'inProgress').length;
    if (inProgressCount >= APP_STATE.wipLimit) {
      showWipWarning();
      announce('無法複製:「進行中」已達上限 ' + APP_STATE.wipLimit + ' 張');
      return false;
    }
  }

  const newId = generateId();
  const title = source.title;
  commitChange(() => {
    const index = APP_STATE.cards.findIndex(c => c.id === cardId);
    const copy = {
      id: newId,
      title: source.title,
      dueDate: source.dueDate || '',
      priority: source.priority,
      tags: (source.tags || []).slice(),
      notes: source.notes || '',
      type: normalizeType(source.type),
      subject: source.subject || '',
      estimateMin: normalizeEstimate(source.estimateMin),
      registered: source.registered === true,
      // 子任務要深拷貝並換新 id,否則勾選副本會連動到原卡片
      subtasks: (source.subtasks || []).map(sub => ({
        id: 'sub-' + Math.random().toString(36).substr(2, 9),
        title: sub.title,
        done: sub.done === true
      })),
      // 副本是「現在」才完成的,不能沿用來源的完成時間
      completedAt: source.status === 'done' ? Date.now() : null,
      status: source.status,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    APP_STATE.cards.splice(index + 1, 0, copy);
  });
  announce('已複製卡片:' + title);
  return newId;
}

function runCardMenuAction(cardId, action) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) {
    closeAllCardMenus();
    return;
  }

  const parts = String(action || '').split(':');
  const verb = parts[0];
  const arg = parts[1];

  closeAllCardMenus();

  if (verb === 'edit') {
    openEditModal(cardId);
    return;
  }
  if (verb === 'move') {
    if (moveCard(cardId, arg)) focusCard(cardId);
    return;
  }
  if (verb === 'priority') {
    setPriority(cardId, arg);
    focusCard(cardId);
    return;
  }
  if (verb === 'duplicate') {
    const newId = duplicateCard(cardId);
    if (newId) focusCard(newId);
    return;
  }
  if (verb === 'delete') {
    if (confirm('確定要刪除「' + card.title + '」嗎?')) {
      deleteCard(cardId);
    }
    return;
  }
}
