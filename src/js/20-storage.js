/*
 * 20-storage.js
 *
 * localStorage 讀寫、舊資料遷移與範例資料。
 * 載入時的「防崩潰 + 補預設值 + 剔除違規資料」全部集中在 loadState,呼叫端不必再防。
 */


// 舊資料遷移筆數(僅用於載入後提示一次)
let migratedCount = 0;

// 載入時被略過的「未報名比賽」筆數:不寫入看板,但要讓使用者知道資料還在
let skippedUnregisteredCount = 0;

function saveState() {
  try {
    const data = {
      cards: APP_STATE.cards,
      wipLimit: APP_STATE.wipLimit,
      // 標記看板已完成初始化:即使之後清空成 0 張,重新整理也不該再塞回範例資料
      initialized: true,
      version: 2
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('儲存失敗:', e);
    alert('資料儲存失敗,請確認瀏覽器儲存空間');
  }
}

function loadState() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch (e) {
    console.error('讀取資料失敗:', e);
    alert('無法存取瀏覽器儲存空間: ' + e.message + '\n\n本次變更將不會被保存');
    return false;
  }

  // 從未存過任何資料 → 交由呼叫端載入範例資料
  if (raw === null) {
    return false;
  }

  try {
    const parsed = JSON.parse(raw);

    // 驗證資料格式
    if (!parsed || !Array.isArray(parsed.cards)) {
      throw new Error('cards 欄位格式錯誤(應為陣列)');
    }

    // 逐張驗證,並就地補齊缺漏的可選欄位
    const unregisteredContests = [];
    parsed.cards.forEach((card, index) => {
      if (!card || typeof card !== 'object') {
        throw new Error('第 ' + (index + 1) + ' 張卡片格式錯誤(應為物件)');
      }
      if (!card.id || !card.title || !card.status) {
        throw new Error('第 ' + (index + 1) + ' 張卡片資料不完整(缺少 id/title/status)');
      }
      if (!Array.isArray(card.tags)) {
        card.tags = [];
      }
      if (typeof card.notes !== 'string') {
        card.notes = '';
      }
      if (typeof card.dueDate !== 'string') {
        card.dueDate = '';
      }
      if (card.priority !== 'high' && card.priority !== 'medium' && card.priority !== 'low') {
        card.priority = 'medium';
      }

      // 學生情境的新欄位:舊資料一律補預設值,不能因為缺欄位就崩潰
      card.type = normalizeType(card.type);
      if (typeof card.subject !== 'string') {
        card.subject = '';
      }
      card.estimateMin = normalizeEstimate(card.estimateMin);
      // 舊資料的比賽卡片沒有報名欄位 → 視為已報名,避免既有卡片消失。
      // 這裡刻意不回填任何報名相關日期,本應用程式完全不處理報名時程。
      if (typeof card.registered !== 'boolean') {
        card.registered = card.type === 'contest';
      }
      card.subtasks = normalizeSubtasks(card.subtasks);

      // 未報名的比賽不得寫入看板:即使資料裡明確存著 registered:false,
      // 也不能讓它繞過新增時的規則重新出現在畫面上。先標記,迴圈結束後統一剔除並備份。
      if (!isContestRegistered(card)) {
        unregisteredContests.push(card);
      }

      // 已移除的狀態(待確認)→ 併回替代欄位,不讓卡片消失
      if (LEGACY_STATUS_MAP[card.status]) {
        card.status = LEGACY_STATUS_MAP[card.status];
        migratedCount++;
      }
      if (STATUS_ORDER.indexOf(card.status) === -1) {
        throw new Error('第 ' + (index + 1) + ' 張卡片的狀態「' + card.status + '」無法辨識');
      }

      // 完成時間:舊資料沒有這個欄位時,以 updatedAt 回填。
      // 若直接補成「現在」,所有既有的完成卡片都會被當成剛完成而躲過清除;
      // 若補成 0,又會一載入就全部被刪掉。用 updatedAt 最接近事實。
      if (card.status === 'done') {
        if (typeof card.completedAt !== 'number') {
          card.completedAt =
            typeof card.updatedAt === 'number' ? card.updatedAt : Date.now();
        }
      } else {
        card.completedAt = null;
      }
    });

    // 剔除未報名的比賽卡片;原始資料另存備份,不靜默刪掉使用者的內容
    if (unregisteredContests.length > 0) {
      parsed.cards = parsed.cards.filter(card => unregisteredContests.indexOf(card) === -1);
      skippedUnregisteredCount = unregisteredContests.length;
      try {
        localStorage.setItem(
          STORAGE_KEY + '-skipped-unregistered',
          JSON.stringify(unregisteredContests)
        );
      } catch (_) { /* 備份失敗不影響主流程 */ }
    }

    APP_STATE.cards = parsed.cards;
    APP_STATE.wipLimit = (typeof parsed.wipLimit === 'number' && parsed.wipLimit > 0)
      ? parsed.wipLimit
      : 3;
    return true;

  } catch (e) {
    console.error('讀取資料失敗:', e);
    // 保留壞資料,避免使用者一按確認就永久遺失
    try {
      localStorage.setItem(STORAGE_KEY + '-corrupt-backup', raw);
    } catch (_) { /* 備份失敗不影響主流程 */ }
    alert('讀取儲存資料時發生錯誤: ' + e.message +
          '\n\n原始資料已備份,將載入範例資料。');
    return false;
  }
}

function loadExampleData() {
  // 範例資料就是學生真正會遇到的事:四類事項各至少一張,
  // 報告與比賽帶分階段子任務,並且都有預估時數。
  APP_STATE.cards = [
    {
      id: generateId(),
      title: '數學測驗溫習(第 5 章)',
      dueDate: dateOffset(2),
      priority: 'high',
      tags: ['測驗', '溫習'],
      notes: '先重做課本例題,再複習錯題本',
      type: 'exam',
      subject: '數學',
      estimateMin: 90,
      registered: false,
      subtasks: [
        { id: 'sub-exam-1', title: '重做課本第 5 章例題', done: false },
        { id: 'sub-exam-2', title: '複習錯題本', done: false },
        { id: 'sub-exam-3', title: '做一份模擬卷', done: false }
      ],
      status: 'todo',
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    {
      id: generateId(),
      title: '校際編程比賽決賽(提交作品)',
      dueDate: dateOffset(10),
      priority: 'high',
      tags: ['比賽'],
      notes: '已報名,決賽當天要提交可執行的成品',
      type: 'contest',
      subject: '電腦',
      estimateMin: 240,
      // 範例中的比賽一律是「已報名」,才符合寫入看板的規則
      registered: true,
      subtasks: [
        { id: 'sub-contest-1', title: '完成題目練習', done: true },
        { id: 'sub-contest-2', title: '整理程式碼與說明文件', done: false },
        { id: 'sub-contest-3', title: '準備當天演示', done: false }
      ],
      status: 'inProgress',
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    {
      id: generateId(),
      title: '通識科專題報告',
      dueDate: dateOffset(5),
      priority: 'medium',
      tags: ['報告'],
      notes: '主題:城市固體廢物處理',
      type: 'report',
      subject: '通識',
      estimateMin: 300,
      registered: false,
      subtasks: [
        { id: 'sub-report-1', title: '找資料與整理來源', done: true },
        { id: 'sub-report-2', title: '寫出大綱', done: true },
        { id: 'sub-report-3', title: '完成初稿', done: false },
        { id: 'sub-report-4', title: '校對與排版', done: false }
      ],
      status: 'inProgress',
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    {
      id: generateId(),
      title: '英文作文初稿',
      dueDate: getTodayDate(),
      priority: 'medium',
      tags: ['功課'],
      notes: '題目:My Future Career,至少 300 字',
      type: 'homework',
      subject: '英文',
      estimateMin: 45,
      registered: false,
      subtasks: [],
      status: 'todo',
      createdAt: Date.now(),
      updatedAt: Date.now()
    },
    {
      id: generateId(),
      title: '物理習題 4.2',
      dueDate: dateOffset(1),
      priority: 'low',
      tags: ['功課'],
      notes: '',
      type: 'homework',
      subject: '物理',
      estimateMin: 40,
      registered: false,
      subtasks: [],
      status: 'done',
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
  ];
  saveState();
}
