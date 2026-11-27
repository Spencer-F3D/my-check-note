/*
 * 40-cards.js
 *
 * 卡片本身的建立、修改、刪除與狀態流轉(含 WIP 上限與比賽報名規則)。
 * 所有寫入都經過 commitChange,因此每一個操作都能 Ctrl+Z 復原。
 */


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

function moveCard(cardId, newStatus) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return false;
  if (STATUS_ORDER.indexOf(newStatus) === -1) return false;

  // 已經在該欄位:不記錄歷史、不重繪
  if (card.status === newStatus) return true;

  // WIP 上限檢查
  if (newStatus === 'inProgress') {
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
    target.status = newStatus;
    // 進入完成才開始計算保留期;移出完成就清掉,避免下次完成時沿用舊時間
    target.completedAt = newStatus === 'done' ? Date.now() : null;
    target.updatedAt = Date.now();
  });
  announce('「' + title + '」已移至「' + STATUS_LABELS[newStatus] + '」');
  return true;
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
