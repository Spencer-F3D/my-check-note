/*
 * 65-student.js
 *
 * 學生層:類型篩選、今日焦點、本週負荷與子任務勾選。
 * 這一層回答「現在先做哪一個」「這週還有多滿」,是學生情境的核心價值。
 */



// ---------- 類型篩選(選項帶件數) ----------
function updateTypeFilter() {
  const counts = {};
  TYPE_ORDER.forEach(type => { counts[type] = 0; });
  APP_STATE.cards.forEach(card => {
    const type = normalizeType(card.type);
    counts[type] = (counts[type] || 0) + 1;
  });

  const options = [{ value: '', label: '所有類型' }];
  TYPE_ORDER.forEach(type => {
    options.push({
      value: type,
      label: TASK_TYPES[type].icon + ' ' +
        TASK_TYPES[type].label + '(' + counts[type] + ')'
    });
  });

  syncSelectOptions(
    document.getElementById('typeFilter'),
    options,
    APP_STATE.filters.type
  );
}


// ---------- 今日焦點 ----------
// 學生最常卡住的是「現在先做哪一個」,所以排序理由必須一起回傳並顯示,
// 否則使用者只會看到一個不明所以的清單。
function getFocusCards(limit) {
  const scored = APP_STATE.cards
    .filter(card => card.status !== 'done')
    .map(card => {
      const days = daysUntil(card.dueDate);
      let bucket;
      let reason;

      if (days !== null && days < 0) {
        bucket = 0;
        reason = '已逾期 ' + Math.abs(days) + ' 天';
      } else if (days === 0) {
        bucket = 1;
        reason = '今天到期';
      } else if (days === 1) {
        bucket = 2;
        reason = '明天到期';
      } else if (card.priority === 'high') {
        bucket = 3;
        reason = '高優先順序';
      } else if (days !== null && days <= 6) {
        bucket = 4;
        reason = '這週內到期,剩 ' + days + ' 天';
      } else if (days !== null) {
        bucket = 5;
        reason = '還有 ' + days + ' 天';
      } else {
        bucket = 6;
        reason = '尚未設定截止日';
      }

      return { card: card, bucket: bucket, reason: reason, days: days };
    })
    .sort((a, b) => {
      if (a.bucket !== b.bucket) return a.bucket - b.bucket;
      const aDays = a.days === null ? 9999 : a.days;
      const bDays = b.days === null ? 9999 : b.days;
      if (aDays !== bDays) return aDays - bDays;
      return (b.card.updatedAt || 0) - (a.card.updatedAt || 0);
    });

  return scored.slice(0, limit);
}

// 今日焦點總計時數。只算「有填預估」的卡片,並誠實說出少了幾張,
// 不讓使用者以為那個數字代表全部。
function updateFocusSummary(focus) {
  const sub = document.getElementById('focusSub');
  if (!sub) return;

  const baseText = '依逾期、期限與優先順序自動挑出最該先做的 ' + FOCUS_LIMIT + ' 項';

  if (!focus.length) {
    sub.textContent = baseText;
    return;
  }

  let totalMin = 0;
  let estimated = 0;
  focus.forEach(entry => {
    const minutes = normalizeEstimate(entry.card.estimateMin);
    if (minutes > 0) {
      totalMin += minutes;
      estimated++;
    }
  });

  const parts = [];
  if (estimated > 0) {
    parts.push('這 ' + focus.length + ' 項共 ' + formatMinutes(totalMin));
    if (estimated < focus.length) {
      parts.push('其中 ' + (focus.length - estimated) + ' 項未估時');
    }
  } else {
    parts.push('這 ' + focus.length + ' 項都還沒填預估時數');
  }

  sub.textContent = baseText + ' · ' + parts.join(',');
}


function updateFocusPanel() {
  const list = document.getElementById('focusList');
  if (!list) return;

  const focus = getFocusCards(FOCUS_LIMIT);
  list.innerHTML = '';

  // 三張焦點各自有預估時數時,把總計寫在標題旁。
  // 「今天還要多久」是學生真正在問的問題,但它必須清楚標明是「有估時的部分」,
  // 否則會變成一個看起來很精確、其實只涵蓋一半的數字。
  updateFocusSummary(focus);

  if (!focus.length) {
    const empty = document.createElement('li');
    empty.className = 'focus-empty';
    empty.textContent = '目前沒有待處理的事項,先休息一下。';
    list.appendChild(empty);
    return;
  }

  focus.forEach(entry => {
    const typeInfo = TASK_TYPES[normalizeType(entry.card.type)];
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'focus-item';
    btn.dataset.focusCardId = entry.card.id;
    // 排序理由直接寫在按鈕上,使用者才知道為什麼是這三項
    btn.innerHTML =
      '<span class="focus-item-title">' + escapeHtml(entry.card.title) + '</span>' +
      '<span class="focus-item-why">' + typeInfo.icon + ' ' +
        escapeHtml(typeInfo.label) + ' · ' + escapeHtml(entry.reason) +
      '</span>';
    btn.setAttribute(
      'aria-label',
      entry.card.title + ',' + typeInfo.label + ',' + entry.reason
    );
    li.appendChild(btn);
    list.appendChild(li);
  });
}


// ---------- 本週負荷 ----------
function computeWorkload() {
  const byType = {};
  TYPE_ORDER.forEach(type => { byType[type] = 0; });

  let total = 0;
  let unestimated = 0;

  APP_STATE.cards.forEach(card => {
    if (card.status === 'done') return;
    const days = daysUntil(card.dueDate);
    if (days === null || days < 0 || days >= WORKLOAD_WEEK_DAYS) return;

    const minutes = normalizeEstimate(card.estimateMin);
    if (minutes > 0) {
      total += minutes;
      byType[normalizeType(card.type)] += minutes;
    } else {
      unestimated++;
    }
  });

  return { total: total, byType: byType, unestimated: unestimated };
}

function updateWorkload() {
  const hoursEl = document.getElementById('workloadHours');
  const detailEl = document.getElementById('workloadDetail');
  const warnEl = document.getElementById('workloadWarn');
  if (!hoursEl || !detailEl || !warnEl) return;

  const workload = computeWorkload();
  hoursEl.textContent = formatMinutes(workload.total);

  const parts = [];
  TYPE_ORDER.forEach(type => {
    if (workload.byType[type] > 0) {
      parts.push(TASK_TYPES[type].label + ' ' + formatMinutes(workload.byType[type]));
    }
  });

  let detail = parts.length
    ? '分項:' + parts.join('、')
    : '未來 7 天內還沒有填了預估時數的事項';

  if (workload.unestimated > 0) {
    detail += ';另有 ' + workload.unestimated + ' 張未估時';
  }
  detailEl.textContent = detail;

  if (workload.total > WORKLOAD_WARN_MIN) {
    warnEl.hidden = false;
    warnEl.textContent = '本週負荷偏重:已超過 ' + formatMinutes(WORKLOAD_WARN_MIN) +
      ',建議把部分事項改期或拆小';
  } else {
    warnEl.hidden = true;
    warnEl.textContent = '';
  }
}


// ---------- 子任務 ----------
function toggleSubtask(cardId, subtaskId) {
  const card = APP_STATE.cards.find(c => c.id === cardId);
  if (!card) return false;

  const sub = (card.subtasks || []).find(item => item.id === subtaskId);
  if (!sub) return false;

  const nextDone = !sub.done;
  const title = card.title;
  const subTitle = sub.title;

  commitChange(() => {
    const target = APP_STATE.cards.find(c => c.id === cardId);
    if (!target) return;
    const item = (target.subtasks || []).find(s => s.id === subtaskId);
    if (item) item.done = nextDone;
    target.updatedAt = Date.now();
  });

  announce('「' + title + '」的步驟「' + subTitle + '」' +
    (nextDone ? '已完成' : '已取消完成'));
  return true;
}
