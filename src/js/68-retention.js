/*
 * 68-retention.js
 *
 * 完成卡片保留期:進入「完成」滿 15 天後自動移除。
 * 刻意不經 commitChange —— 這是系統行為,不該佔用使用者的復原歷史。
 */


// ==================== 完成卡片保留期 ====================
// 挑出「已完成且已滿 15 天」的卡片。只認 done,待辦/進行中放再久都不動。
function getExpiredDoneCards(now) {
  const current = typeof now === 'number' ? now : Date.now();
  return APP_STATE.cards.filter(card => {
    if (card.status !== 'done') return false;
    if (typeof card.completedAt !== 'number') return false;
    return current - card.completedAt >= RETENTION_DONE_MS;
  });
}


// 完成卡片還要保留幾天(供卡片上的說明文字用)
function formatRetention(card) {
  if (!card || card.status !== 'done') return '';
  if (typeof card.completedAt !== 'number') return '';
  const elapsedDays = Math.floor((Date.now() - card.completedAt) / 86400000);
  const remaining = RETENTION_DONE_DAYS - elapsedDays;
  if (remaining <= 0) return '即將自動清除';
  return '剩 ' + remaining + ' 天後自動清除';
}


// 真正執行清除。刻意不經 commitChange:這是系統行為,不該佔用使用者的復原歷史,
// 否則 Ctrl+Z 會把已過期的卡片救回來,規則就反覆了。
function purgeExpiredDoneCards(options) {
  const opts = options || {};
  const expired = getExpiredDoneCards(opts.now);
  if (expired.length === 0) return 0;

  const ids = expired.map(card => card.id);
  APP_STATE.cards = APP_STATE.cards.filter(card => ids.indexOf(card.id) === -1);
  if (APP_STATE.selectedCardId && ids.indexOf(APP_STATE.selectedCardId) !== -1) {
    APP_STATE.selectedCardId = null;
  }

  // 自動清除同樣要留墓碑。否則別台裝置下次同步會用它的舊資料把卡片復活,
  // 使用者就會看到「清掉的卡片過幾天又回來了」這種無法解釋的行為。
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  ids.forEach(id => addTombstone(id, now, ensureDeviceId()));

  saveState();
  render();
  if (opts.announce !== false) {
    announce('已自動清除 ' + expired.length + ' 張完成超過 ' +
      RETENTION_DONE_DAYS + ' 天的卡片');
  }
  return expired.length;
}
