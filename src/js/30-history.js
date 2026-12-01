/*
 * 30-history.js
 *
 * 復原歷史:以「每次變更後的完整快照」保存,currentHistoryIndex 永遠指向
 * 目前畫面所對應的那一格,因此復原後畫面、計數與統計必然一致。
 */


// ==================== 歷史(復原) ====================
// 歷史以「每次變更後的完整狀態快照」保存,currentHistoryIndex 永遠指向目前畫面
// 所對應的快照。這樣復原之後,畫面、欄位計數與統計數字必然一致。
function snapshotCards() {
  return JSON.parse(JSON.stringify(APP_STATE.cards));
}

function resetHistory() {
  APP_STATE.history = [snapshotCards()];
  APP_STATE.currentHistoryIndex = 0;
  updateUndoButton();
}


// 套用一次變更 → 存檔 → 重繪 → 記錄歷史
function commitChange(mutator) {
  // 變更追蹤需要「改動前」的樣子才能算出哪些卡被動過,因此在 mutator 之前留一份。
  //
  // 這裡一定要深拷貝,不能只 slice():mutator 幾乎都是就地修改卡片物件
  // (target.title = ...),而 slice() 只複製陣列、元素仍是同一批物件參照。
  // 用淺拷貝的話,「改動前」會跟著一起被改掉,trackChange 比對不出差異,
  // 結果是 rev 不增加、pending 不會有這個 id —— 編輯永遠不會同步出去。
  // 新增與刪除因為陣列長度變了才會被偵測到,所以症狀是「新增會同步、編輯不會」。
  const beforeCards = JSON.parse(JSON.stringify(APP_STATE.cards));

  mutator();

  // 標記 rev / updatedAt / updatedBy 與墓碑,並把 id 放進待同步清單。
  // 這一步只改本機狀態、不發任何請求 —— 離線時才不會卡住使用者。
  trackChange(beforeCards);

  APP_STATE.history = APP_STATE.history.slice(0, APP_STATE.currentHistoryIndex + 1);
  APP_STATE.history.push(snapshotCards());
  while (APP_STATE.history.length > HISTORY_CAPACITY) {
    APP_STATE.history.shift();
  }
  APP_STATE.currentHistoryIndex = APP_STATE.history.length - 1;

  saveState();
  render();
  updateUndoButton();
}

function undo() {
  if (APP_STATE.currentHistoryIndex <= 0) {
    return false;
  }

  // 同樣要深拷貝:下面會整批換掉 APP_STATE.cards,
  // 若只留參照陣列,復原前的樣子會在換掉的瞬間就沒了。
  const beforeCards = JSON.parse(JSON.stringify(APP_STATE.cards));

  APP_STATE.currentHistoryIndex--;
  APP_STATE.cards = JSON.parse(
    JSON.stringify(APP_STATE.history[APP_STATE.currentHistoryIndex])
  );

  // 快照裡可能含著「已完成超過 15 天」的卡片(它們是在更早之前完成的),
  // 復原後仍然不能讓它們出現在畫面上。
  const expiredIds = getExpiredDoneCards().map(card => card.id);
  if (expiredIds.length > 0) {
    APP_STATE.cards = APP_STATE.cards.filter(
      card => expiredIds.indexOf(card.id) === -1
    );
  }

  // 復原也是一種變更:把差異算進 rev、更新待同步清單,
  // 並移除已在畫面上復活的卡片對應的墓碑。
  trackChange(beforeCards);

  saveState();
  render();
  updateUndoButton();
  announce('已復原上一步操作');
  return true;
}

function updateUndoButton() {
  const undoBtn = document.getElementById('undoBtn');
  if (undoBtn) {
    undoBtn.disabled = APP_STATE.currentHistoryIndex <= 0;
  }
}
