/*
 * 80-modal.js
 *
 * 新增/編輯卡片對話框:開啟、關閉、焦點還原、子任務編輯器與表單送出。
 */


// ==================== 表單操作 ====================
let lastFocusedBeforeModal = null;

function openModal() {
  lastFocusedBeforeModal = document.activeElement;
  document.getElementById('cardModal').classList.add('active');
}

function setEstimateInputs(minutes) {
  const value = normalizeEstimate(minutes);
  document.getElementById('cardEstimateH').value = Math.floor(value / 60);
  document.getElementById('cardEstimateM').value = value % 60;
}

function readEstimateInputs() {
  const h = parseInt(document.getElementById('cardEstimateH').value, 10);
  const m = parseInt(document.getElementById('cardEstimateM').value, 10);
  return normalizeEstimate((isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m));
}


// 只有比賽類型才需要「我已報名」;其他類型隱藏,避免多餘欄位
function syncFormTypeVisibility() {
  const type = normalizeType(document.getElementById('cardType').value);
  const group = document.getElementById('registeredGroup');
  if (group) group.hidden = type !== 'contest';
}


// ---------- 對話框內的子任務編輯(先在記憶體改,送出才一次寫入) ----------
let modalSubtasks = [];

function renderSubtaskEditor() {
  const box = document.getElementById('subtaskEditor');
  if (!box) return;

  box.innerHTML = '';

  if (!modalSubtasks.length) {
    const empty = document.createElement('div');
    empty.className = 'subtask-empty';
    empty.textContent = '尚未新增任何步驟。報告與比賽建議拆成幾個階段。';
    box.appendChild(empty);
    return;
  }

  modalSubtasks.forEach((sub, index) => {
    const row = document.createElement('div');
    row.className = 'subtask-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input';
    input.value = sub.title;
    input.setAttribute('aria-label', '步驟 ' + (index + 1) + ' 說明');
    input.addEventListener('input', () => {
      modalSubtasks[index].title = input.value;
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-secondary';
    del.textContent = '刪除';
    del.setAttribute('aria-label', '刪除步驟 ' + (index + 1));
    del.addEventListener('click', () => {
      modalSubtasks.splice(index, 1);
      renderSubtaskEditor();
    });

    row.appendChild(input);
    row.appendChild(del);
    box.appendChild(row);
  });
}

function openAddModal() {
  document.getElementById('modalTitle').textContent = '新增卡片';
  document.getElementById('cardForm').reset();
  document.getElementById('cardId').value = '';
  document.getElementById('cardPriority').value = 'medium';
  document.getElementById('cardType').value = 'other';
  document.getElementById('cardSubject').value = '';
  document.getElementById('cardRegistered').checked = false;
  setEstimateInputs(0);
  modalSubtasks = [];
  renderSubtaskEditor();
  syncFormTypeVisibility();
  document.getElementById('deleteCardBtn').style.display = 'none';
  openModal();
  document.getElementById('cardTitle').focus();
}

function openEditModal(cardId) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return;

  document.getElementById('modalTitle').textContent = '編輯卡片';
  document.getElementById('cardId').value = card.id;
  document.getElementById('cardTitle').value = card.title;
  document.getElementById('cardDueDate').value = card.dueDate || '';
  document.getElementById('cardPriority').value = card.priority;
  document.getElementById('cardTags').value = (card.tags || []).join(', ');
  document.getElementById('cardNotes').value = card.notes || '';
  document.getElementById('cardType').value = normalizeType(card.type);
  document.getElementById('cardSubject').value = card.subject || '';
  document.getElementById('cardRegistered').checked = card.registered === true;
  setEstimateInputs(card.estimateMin);
  modalSubtasks = (card.subtasks || []).map(sub => ({
    id: sub.id, title: sub.title, done: sub.done === true
  }));
  renderSubtaskEditor();
  syncFormTypeVisibility();
  document.getElementById('deleteCardBtn').style.display = 'inline-block';
  openModal();
  document.getElementById('cardTitle').focus();
}

function closeModal() {
  document.getElementById('cardModal').classList.remove('active');
  // 關閉後把焦點還給開啟前的元素,鍵盤使用者才不會迷失位置
  if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === 'function') {
    lastFocusedBeforeModal.focus();
  }
  lastFocusedBeforeModal = null;
}


// 標籤同時支援半形逗號、全形逗號、頓號與分號
function parseTags(raw) {
  return raw
    .split(/[,、,;]+/)
    .map(tag => tag.trim())
    .filter(tag => tag);
}

function handleFormSubmit(e) {
  e.preventDefault();

  const id = document.getElementById('cardId').value;
  const type = normalizeType(document.getElementById('cardType').value);
  const data = {
    title: document.getElementById('cardTitle').value.trim(),
    dueDate: document.getElementById('cardDueDate').value,
    priority: document.getElementById('cardPriority').value,
    tags: parseTags(document.getElementById('cardTags').value),
    notes: document.getElementById('cardNotes').value.trim(),
    type: type,
    subject: document.getElementById('cardSubject').value.trim(),
    estimateMin: readEstimateInputs(),
    registered: document.getElementById('cardRegistered').checked,
    // 保留原本的勾選狀態,只更新文字
    subtasks: modalSubtasks.map(sub => ({
      id: sub.id, title: sub.title, done: sub.done === true
    }))
  };

  if (!data.title) {
    document.getElementById('cardTitle').focus();
    announce('請先輸入標題');
    return;
  }

  // 比賽必須已報名:未勾選時留在對話框,讓使用者知道原因而不是資料被默默丟掉
  if (type === 'contest' && !canAddAsContest(data.registered)) {
    document.getElementById('cardRegistered').focus();
    announce('請先確認已報名這場比賽,未報名的比賽不會寫入看板');
    return;
  }

  const ok = id ? updateCard(id, data) : createCard(data);
  if (ok === false) {
    // 被規則拒絕時不關閉對話框,避免使用者以為已儲存
    return;
  }
  closeModal();
}
