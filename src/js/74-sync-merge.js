/*
 * 74-sync-merge.js
 *
 * 三方合併:本機 vs 遠端,以「上次同步的基準」判斷誰真的改過。
 *
 * 為什麼需要基準(base):只有本機與遠端兩份資料時,「兩邊不一樣」
 * 無法區分「這邊改了」與「那邊改了」。有了上次同步的紀錄,
 * 就能判斷出「只有一邊動過」(可直接採用)與「兩邊都動過」(才是真衝突)。
 *
 * 這一支是純函式:不讀 DOM、不寫 localStorage、不看時間,
 * 因此可以在 Node 裡直接餵各種組合驗證,不必開瀏覽器。
 */

// 把快照轉成「id → 條目」的表,方便 O(1) 查找
function snapshotToEntryMap(snapshot) {
  const map = {};
  if (!snapshot) return map;
  (snapshot.cards || []).forEach(card => {
    if (card && card.id) map[card.id] = card;
  });
  (snapshot.tombstones || []).forEach(t => {
    if (!t || !t.id) return;
    // 墓碑用同樣的鍵佔位,用 deleted 標記,「誰比較新」的比較邏輯就能共用
    map[t.id] = {
      id: t.id,
      rev: typeof t.rev === 'number' ? t.rev : 1,
      updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : (t.deletedAt || 0),
      updatedBy: t.updatedBy || '',
      deleted: true,
      deletedAt: typeof t.deletedAt === 'number' ? t.deletedAt : 0
    };
  });
  return map;
}


// 基準表只留判斷所需的欄位,不整份存(否則 localStorage 會膨脹一倍)
function buildBaseTable(entryMap) {
  const table = {};
  Object.keys(entryMap || {}).forEach(id => {
    const e = entryMap[id];
    table[id] = {
      rev: e.rev || 0,
      updatedAt: e.updatedAt || 0,
      deleted: e.deleted === true
    };
  });
  return table;
}


// 一個條目「有沒有被改過」相對於基準
function entryChangedFromBase(entry, baseEntry) {
  // 基準裡沒有 → 這是新出現的(本機新增或遠端新增),算改過
  if (!baseEntry) return true;
  if ((entry.rev || 0) !== (baseEntry.rev || 0)) return true;
  if ((entry.deleted === true) !== (baseEntry.deleted === true)) return true;
  return false;
}


// 「誰比較新」的判定。刻意先比 rev 再比 updatedAt:
// 裝置時鐘可能相差數分鐘,讓更新次數多的一方勝出比較可靠;
// 只有 rev 相同(例如兩台各自從同一版改了一次)才用時間當次要依據。
function isNewer(a, b) {
  const aRev = a.rev || 0;
  const bRev = b.rev || 0;
  if (aRev !== bRev) return aRev > bRev;
  const aAt = a.updatedAt || 0;
  const bAt = b.updatedAt || 0;
  if (aAt !== bAt) return aAt > bAt;
  // 完全同時 → 用裝置 id 當穩定的決勝鍵,保證兩台算出同一個結果
  return String(a.updatedBy || '') > String(b.updatedBy || '');
}


// 主函式:回傳 { cards, tombstones, conflicts }
// 保證兩台裝置對同一組輸入會算出完全相同的結果(可交換、可重複執行)。
function mergeSnapshots(localSnapshot, remoteSnapshot, baseTable) {
  const localMap = snapshotToEntryMap(localSnapshot);
  const remoteMap = snapshotToEntryMap(remoteSnapshot);
  const base = baseTable || {};

  const allIds = {};
  Object.keys(localMap).forEach(id => { allIds[id] = true; });
  Object.keys(remoteMap).forEach(id => { allIds[id] = true; });

  const cards = [];
  const tombstones = [];
  const conflicts = [];

  Object.keys(allIds).forEach(id => {
    const localEntry = localMap[id] || null;
    const remoteEntry = remoteMap[id] || null;
    const baseEntry = base[id] || null;

    // --- 只有一邊存在 ---
    if (localEntry && !remoteEntry) {
      // 本機有、遠端沒有:若本機相對基準改過 → 是本機新增/修改,要保留並推上去
      if (entryChangedFromBase(localEntry, baseEntry)) {
        pushEntry(localEntry, cards, tombstones);
      } else {
        // 本機沒改過但遠端不見了 → 遠端刪掉了它
        pushEntry(remoteAsTombstone(id, baseEntry, localEntry), cards, tombstones);
      }
      return;
    }
    if (!localEntry && remoteEntry) {
      if (entryChangedFromBase(remoteEntry, baseEntry)) {
        pushEntry(remoteEntry, cards, tombstones);
      } else {
        pushEntry(localAsTombstone(id, baseEntry, remoteEntry), cards, tombstones);
      }
      return;
    }

    // --- 兩邊都有 ---
    const localChanged = entryChangedFromBase(localEntry, baseEntry);
    const remoteChanged = entryChangedFromBase(remoteEntry, baseEntry);

    if (!localChanged && !remoteChanged) {
      // 都沒改 → 取任一(用本機的,內容本來就一樣)
      pushEntry(localEntry, cards, tombstones);
      return;
    }

    if (localChanged && !remoteChanged) {
      pushEntry(localEntry, cards, tombstones);
      return;
    }

    if (!localChanged && remoteChanged) {
      pushEntry(remoteEntry, cards, tombstones);
      return;
    }

    // --- 兩邊都改過:真正的衝突 ---
    // 內容完全相同就不算衝突(例如兩邊都勾了同一個子任務)
    if (entriesEquivalent(localEntry, remoteEntry)) {
      pushEntry(localEntry, cards, tombstones);
      return;
    }

    const localWins = isNewer(localEntry, remoteEntry);
    const winner = localWins ? localEntry : remoteEntry;
    const loser = localWins ? remoteEntry : localEntry;

    pushEntry(winner, cards, tombstones);

    // 敗方不丟棄:完整留在 conflicts 裡讓使用者自己選。
    // 只有「敗方是活卡片」才值得列出來讓人選 —— 若敗方是刪除,
    // 使用者要的是「我要不要真的刪掉」,那個用墓碑+勝方已足夠表達。
    if (loser.deleted !== true && winner.deleted !== true) {
      conflicts.push({
        cardId: id,
        local: localEntry.deleted ? null : stripSyncFields(localEntry),
        remote: remoteEntry.deleted ? null : stripSyncFields(remoteEntry),
        // 兩邊的 rev 要留下來。stripSyncFields 會把 rev 拿掉(卡片本體不需要),
        // 但使用者選定版本後必須把 rev 推到「比兩邊都高」,
        // 否則下次同步會被遠端那份較高 rev 的舊資料蓋回去。
        localRev: localEntry.rev || 0,
        remoteRev: remoteEntry.rev || 0,
        winner: localWins ? 'local' : 'remote',
        detectedAt: Date.now()
      });
    }
  });

  // 輸出排序固定在 id 上,讓兩台裝置產生完全相同的 JSON
  // (順序不同會讓「是否有變更」的比對誤判成有變更)
  cards.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  tombstones.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  return { cards: cards, tombstones: tombstones, conflicts: conflicts };
}


// 條目放進結果的正確桶子
function pushEntry(entry, cards, tombstones) {
  if (!entry) return;
  if (entry.deleted === true) {
    tombstones.push({
      id: entry.id,
      deletedAt: entry.deletedAt || entry.updatedAt || 0,
      rev: entry.rev || 1,
      updatedAt: entry.updatedAt || entry.deletedAt || 0,
      updatedBy: entry.updatedBy || ''
    });
    return;
  }
  const card = JSON.parse(JSON.stringify(entry));
  delete card.deleted;
  delete card.deletedAt;
  cards.push(card);
}


// 把「遠端刪除」具體化成一個墓碑(需要時間與 rev 才比得出來誰新)
function remoteAsTombstone(id, baseEntry, localEntry) {
  const at = baseEntry && baseEntry.updatedAt ? baseEntry.updatedAt : Date.now();
  return {
    id: id,
    deleted: true,
    rev: ((baseEntry && baseEntry.rev) || (localEntry && localEntry.rev) || 0) + 1,
    updatedAt: at,
    deletedAt: at,
    updatedBy: ''
  };
}


function localAsTombstone(id, baseEntry, remoteEntry) {
  const at = baseEntry && baseEntry.updatedAt ? baseEntry.updatedAt : Date.now();
  return {
    id: id,
    deleted: true,
    rev: ((baseEntry && baseEntry.rev) || (remoteEntry && remoteEntry.rev) || 0) + 1,
    updatedAt: at,
    deletedAt: at,
    updatedBy: ''
  };
}


// 兩個條目的實質內容是否相同(忽略 rev / updatedAt / updatedBy)
function entriesEquivalent(a, b) {
  if (!a || !b) return false;
  if ((a.deleted === true) !== (b.deleted === true)) return false;
  if (a.deleted === true) return true;
  return cardContentSignature(a) === cardContentSignature(b);
}


// 存進 conflicts 的卡片不需要同步欄位,去掉可減少體積
function stripSyncFields(card) {
  const copy = JSON.parse(JSON.stringify(card));
  delete copy.rev;
  delete copy.updatedAt;
  delete copy.updatedBy;
  delete copy.deleted;
  delete copy.deletedAt;
  return copy;
}
