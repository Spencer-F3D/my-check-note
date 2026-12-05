/*
 * 40-cards.js
 *
 * 卡片本身的建立、修改、刪除與狀態流轉(含 WIP 上限與比賽報名規則)。
 * 所有寫入都經過 commitChange,因此每一個操作都能 Ctrl+Z 復原。
 */


// ==================== 欄位內手動排序 ====================
// order 只在「同一個欄位內」有意義,不同欄位之間的數字不需要可比。
// 舊資料沒有 order 時以 createdAt 當基準 —— 這樣升級後既有卡片不會突然大風吹,
// 而且新卡片(createdAt 最大)自然會排在最後,符合直覺。
function getCardOrder(card) {
  if (!card) return 0;
  if (typeof card.order === 'number' && isFinite(card.order)) return card.order;
  return typeof card.createdAt === 'number' ? card.createdAt : 0;
}


function compareCardOrder(a, b) {
  const delta = getCardOrder(a) - getCardOrder(b);
  // 同 order 時用 createdAt 決勝,保證排序穩定、每次重繪順序一致
  if (delta !== 0) return delta;
  return (a.createdAt || 0) - (b.createdAt || 0);
}


// 新卡片一律排到最後:取全表最大值 + 1
function nextCardOrder() {
  let max = 0;
  APP_STATE.cards.forEach(card => {
    const value = getCardOrder(card);
    if (value > max) max = value;
  });
  return max + 1;
}


// 依「由前到後」的 id 清單重編某一欄的 order。
// 整欄重編而不是只算插入點,是為了避免浮點中位數反覆插入後精度耗盡。
function renumberColumn(orderedIds) {
  orderedIds.forEach((id, index) => {
    const card = APP_STATE.cards.find(c => c.id === id);
    if (card) card.order = index;
  });
}


function columnCardIds(status, excludeId) {
  return APP_STATE.cards
    .filter(card => card.status === status && card.id !== excludeId)
    .sort(compareCardOrder)
    .map(card => card.id);
}


// 把一張卡放到指定欄位的指定位置。index 為 null 時排到最後。
function placeCardInColumn(card, status, index) {
  card.status = status;
  const siblings = columnCardIds(status, card.id);
  const at = (typeof index === 'number' && index >= 0 && index <= siblings.length)
    ? index
    : siblings.length;
  siblings.splice(at, 0, card.id);
  renumberColumn(siblings);
}


// ==================== 卡片操作 ====================
function createCard(data) {
  const type = normalizeType(data.type);
  const registered = data.registered === true;

  // 比賽必須已報名才寫入看板:未報名時連卡片都不產生
  if (type === 'contest' && !canAddAsContest(registered)) {
    announce('這場比賽還沒有報名,不會寫入看板');
    return false;
  }

  commitChange(() => {
    APP_STATE.cards.push({
      id: generateId(),
      title: data.title,
      dueDate: data.dueDate || '',
      priority: data.priority || 'medium',
      tags: data.tags || [],
      notes: data.notes || '',
      type: type,
      subject: data.subject || '',
      estimateMin: normalizeEstimate(data.estimateMin),
      registered: type === 'contest' ? registered : false,
      subtasks: normalizeSubtasks(data.subtasks),
      // 新卡片一律從「待辦」開始,所以還沒有完成時間
      completedAt: null,
      status: 'todo',
      // 新卡片排在「待辦」最下面,不搶走使用者原本的排序
      order: nextCardOrder(),
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  });
  announce('已新增卡片:' + data.title);
  return true;
}

function updateCard(id, data) {
  const card = APP_STATE.cards.find(c => c.id === id);
  if (!card) return false;

  const nextType = normalizeType(data.type);
  const nextRegistered = data.registered === true;

  // 改成比賽類型時同樣要求已報名;未報名的比賽不留在看板
  if (nextType === 'contest' && !canAddAsContest(nextRegistered)) {
    announce('未報名的比賽不會留在看板;若已不打算參加,請直接刪除這張卡片');
    return false;
  }

  const nextSubtasks = normalizeSubtasks(data.subtasks);

  // 內容沒有任何變化時,不浪費一格復原歷史
  const unchanged =
    card.title === data.title &&
    card.dueDate === (data.dueDate || '') &&
    card.priority === data.priority &&
    card.notes === (data.notes || '') &&
    (card.tags || []).join(',') === (data.tags || []).join(',') &&
    normalizeType(card.type) === nextType &&
    (card.subject || '') === (data.subject || '') &&
    normalizeEstimate(card.estimateMin) === normalizeEstimate(data.estimateMin) &&
    (card.registered === true) === nextRegistered &&
    JSON.stringify(card.subtasks || []) === JSON.stringify(nextSubtasks);
  if (unchanged) return true;

  commitChange(() => {
    const target = APP_STATE.cards.find(c => c.id === id);
    target.title = data.title;
    target.dueDate = data.dueDate || '';
    target.priority = data.priority;
    target.tags = data.tags || [];
    target.notes = data.notes || '';
    target.type = nextType;
    target.subject = data.subject || '';
    target.estimateMin = normalizeEstimate(data.estimateMin);
    target.registered = nextType === 'contest' ? nextRegistered : false;
    target.subtasks = nextSubtasks;
    target.updatedAt = Date.now();
  });
  announce('已更新卡片:' + data.title);
  return true;
}

function deleteCard(id) {
  const card = APP_STATE.cards.find(c => c.id === id);
  if (!card) return false;

  const title = card.title;
  if (APP_STATE.selectedCardId === id) {
    APP_STATE.selectedCardId = null;
  }

  commitChange(() => {
    APP_STATE.cards = APP_STATE.cards.filter(c => c.id !== id);
  });
  announce('已刪除卡片:' + title + ',可按復原救回');
  return true;
}

// index 是「在目標欄位中的插入位置」(null = 排到最後)。
// 同欄位拖曳時 index 有值,代表是單純的排序調整,不記為跨欄移動。
function moveCard(cardId, newStatus, index) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return false;
  if (STATUS_ORDER.indexOf(newStatus) === -1) return false;

  const sameColumn = card.status === newStatus;

  // 同欄位但沒指定位置 = 什麼都沒變,不記錄歷史、不重繪
  if (sameColumn && typeof index !== 'number') return true;

  // WIP 上限檢查(只在真的跨欄進來時檢查)
  if (!sameColumn && newStatus === 'inProgress') {
    const inProgressCount = APP_STATE.cards.filter(c => c.status === 'inProgress').length;
    if (inProgressCount >= APP_STATE.wipLimit) {
      showWipWarning();
      announce('無法移入「進行中」:已達上限 ' + APP_STATE.wipLimit + ' 張');
      return false;
    }
  }

  const title = card.title;
  commitChange(() => {
    const target = APP_STATE.cards.find(c => c.id === cardId);
    // 進入完成才開始計算保留期;移出完成就清掉,避免下次完成時沿用舊時間
    if (!sameColumn) {
      target.completedAt = newStatus === 'done' ? Date.now() : null;
    }
    target.updatedAt = Date.now();
    placeCardInColumn(target, newStatus, index);
  });

  if (sameColumn) {
    const position = columnCardIds(newStatus).indexOf(cardId) + 1;
    announce('「' + title + '」已移到第 ' + position + ' 位');
  } else {
    announce('「' + title + '」已移至「' + STATUS_LABELS[newStatus] + '」');
  }
  return true;
}


// 鍵盤版的同欄位排序:Alt/Ctrl + ↑↓ 一次移動一位。
// 滑鼠拖曳有的能力,鍵盤也要有,否則只用鍵盤的人無法調整順序。
function nudgeCardInColumn(cardId, delta) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return false;

  const ids = columnCardIds(card.status);
  const from = ids.indexOf(cardId);
  if (from === -1) return false;

  const to = from + delta;
  if (to < 0 || to >= ids.length) {
    announce(delta < 0 ? '已經在這一欄的最前面' : '已經在這一欄的最後面');
    return false;
  }
  return moveCard(cardId, card.status, to);
}

function showWipWarning() {
  const warning = document.getElementById('wip-warning');
  if (!warning) return;

  warning.textContent =
    '進行中任務已達上限(' + APP_STATE.wipLimit + ' 張),請先完成或移出其他卡片';
  warning.classList.add('active');

  clearTimeout(showWipWarning.timer);
  showWipWarning.timer = setTimeout(() => {
    warning.classList.remove('active');
  }, 4000);
}
