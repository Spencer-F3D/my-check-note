/*
 * 88-bulk.js
 *
 * 批量新增對話框:一次貼上多行建立多張卡片,整批視為一次可復原的變更。
 */

function syncBulkTypeVisibility() {
  const type = normalizeType(document.getElementById('bulkType').value);
  const group = document.getElementById('bulkRegisteredGroup');
  if (group) group.hidden = type !== 'contest';
}


// ---------- 批量新增 ----------
let lastFocusedBeforeBulk = null;

function openBulkModal() {
  lastFocusedBeforeBulk = document.activeElement;
  document.getElementById('bulkForm').reset();
  document.getElementById('bulkText').value = '';
  document.getElementById('bulkType').value = 'homework';
  document.getElementById('bulkRegistered').checked = false;
  syncBulkTypeVisibility();
  document.getElementById('bulkModal').classList.add('active');
  document.getElementById('bulkText').focus();
}

function closeBulkModal() {
  document.getElementById('bulkModal').classList.remove('active');
  if (lastFocusedBeforeBulk && typeof lastFocusedBeforeBulk.focus === 'function') {
    lastFocusedBeforeBulk.focus();
  }
  lastFocusedBeforeBulk = null;
}

function handleBulkSubmit(e) {
  e.preventDefault();

  const raw = document.getElementById('bulkText').value;
  const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

  if (!lines.length) {
    document.getElementById('bulkText').focus();
    announce('請先輸入至少一項');
    return;
  }
  if (lines.length > MAX_BULK_LINES) {
    document.getElementById('bulkText').focus();
    announce('一次最多 ' + MAX_BULK_LINES + ' 項,請分批貼上');
    return;
  }

  const type = normalizeType(document.getElementById('bulkType').value);
  const registered = document.getElementById('bulkRegistered').checked;

  if (type === 'contest' && !canAddAsContest(registered)) {
    document.getElementById('bulkRegistered').focus();
    announce('請先確認已報名這批比賽,未報名的比賽不會寫入看板');
    return;
  }

  const subject = document.getElementById('bulkSubject').value.trim();
  const dueDate = document.getElementById('bulkDueDate').value;
  const count = lines.length;

  // 整批視為「一次」變更:一次 Ctrl+Z 就能全部復原
  commitChange(() => {
    lines.forEach(title => {
      APP_STATE.cards.push({
        id: generateId(),
        title: title,
        dueDate: dueDate || '',
        priority: 'medium',
        tags: [],
        notes: '',
        type: type,
        subject: subject,
        estimateMin: 0,
        registered: type === 'contest' ? registered : false,
        subtasks: [],
        status: 'todo',
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
    });
  });

  closeBulkModal();
  announce('已新增 ' + count + ' 項');
}
