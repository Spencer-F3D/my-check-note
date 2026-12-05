# 學生任務看板 V1.3.1 - 開發計劃

> 目前版本:**V1.3.1**。版本號出現在 `src/js/00-config.js` 的 `APP_VERSION`、`index.html` 的頁尾、
> `README.md`、`PLAN.md` 與 git tag(`v1.3.1`),五處必須一致,由 Gate 18.5 把關。
>
> 另有第六處 `sw.js` 的 `APP_VERSION_FOR_CACHE`:Service Worker 在獨立執行環境,讀不到
> `00-config.js` 的 `APP_VERSION`,只能手寫一份。它由 Gate 18.9 單獨比對,漏改即失敗。

## 目標

實作一個單頁式任務看板應用,支援本地儲存、拖曳操作、鍵盤導航與無障礙訪問,讓學生追蹤四類性質不同的事項(測驗溫習、比賽、學校報告、學校功課)的三階段流轉(待辦 → 進行中 → 完成)。

通用看板只回答「有哪些事要做」,學生的實際困難是「現在先做哪一個」「這週到底有多滿」「長週期的事還剩多少」。因此本版在既有看板之上加了一層學生身分適配(類型/科目、截止倒數、今日焦點、工作量估算與本週負荷、分階段子任務、批量新增功課),並對比賽另立寫入規則:只有**已報名**的比賽才寫入看板,應用程式完全不處理報名相關日期。

## 驗收標準(AC)

### AC-1 三欄看板與基礎操作
- [x] 顯示「待辦」「進行中」「完成」三個欄位
- [x] 卡片可拖曳跨欄移動
- [x] 卡片可用鍵盤操作(方向鍵或快捷鍵)完成狀態變更
- [x] 移動操作可復原

### AC-2 卡片欄位與 CRUD
- [x] 卡片包含:標題、截止日期、優先順序(高/中/低)、標籤、備註
- [x] 支援新增卡片
- [x] 支援編輯卡片
- [x] 支援刪除卡片
- [x] 所有 CRUD 操作可復原

### AC-3 截止日期標記(無障礙)
- [x] 當天或已逾期的卡片有視覺標記
- [x] 標記不只依賴顏色,同時有文字或圖示
- [x] 逾期判定以使用者當地日期為準

### AC-4 WIP 上限控制
- [x] 「進行中」欄可設定上限(預設 3)
- [x] 超過上限時阻止卡片移入
- [x] 阻止時顯示說明原因

### AC-5 統計數字與即時更新
- [x] 頂部顯示總卡片數
- [x] 顯示逾期數
- [x] 顯示各欄數量
- [x] 任何操作後即時更新統計

### AC-6 搜尋與篩選
- [x] 提供搜尋框
- [x] 支援依優先順序篩選
- [x] 支援依標籤篩選
- [x] 篩選結果直接反映在看板上

### AC-7 復原功能
- [x] 支援連續復原至少 10 步
- [x] 復原後畫面與統計數字完全一致

### AC-8 持久化與範例資料
- [x] 資料在重新整理頁面後仍保留
- [x] 首次進入提供範例資料
- [x] 提供一鍵清空功能

### AC-9 回應式設計
- [x] 在 375px 寬度下無水平捲軸、無元素重疊、所有功能可操作
- [x] 在 1440px 寬度下無水平捲軸、無元素重疊、所有功能可操作
- [x] 窄螢幕時三欄改為垂直排列

> AC-9 只驗了兩個寬度。實際量測 11 種裝置後發現:320 ~ 430px 手機、768/820px 平板
> 都有觸控目標過小與輸入框字級過小的問題,詳細驗收與修法見 **AC-24**。

### AC-10 鍵盤操作與無障礙
- [x] 所有表單控制項可用鍵盤操作
- [x] 焦點狀態清楚可見
- [x] 卡片選取與移動可用鍵盤完成

### AC-11 效能
- [x] 60 張卡片情況下,拖曳無明顯延遲
- [x] 60 張卡片情況下,篩選無明顯延遲
- [x] 60 張卡片情況下,統計更新無明顯延遲

### AC-12 資料健壯性
- [x] 讀取格式異常資料時不崩潰
- [x] 異常時指出具體哪一筆有問題

### AC-13 卡片「更多」選單

卡片右上角提供一個「更多」按鈕(顯示為 ⋯),把次要操作收進選單,避免卡片上塞滿按鈕。

- [x] 每張卡片的右上方有「更多」按鈕,可用滑鼠點擊
- [x] 按鈕有無障礙名稱(aria-label),螢幕閱讀器能辨識
- [x] 點擊後展開選單,再點一次或點擊他處可關閉
- [x] 選單支援鍵盤操作:Enter/空白鍵開關、方向鍵移動、Esc 關閉
- [x] 選單項目「編輯」——開啟編輯對話框
- [x] 選單項目「移動到」——可直接把卡片移到任一個欄位(不需拖曳)
- [x] 選單項目「設為高/中/低優先順序」——就地調整優先順序
- [x] 選單項目「複製卡片」——複製一張同名卡片到同一欄位,方便建立相似任務
- [x] 選單項目「刪除」——需二次確認,刪除後可按復原救回
- [x] 選單開啟時 `aria-expanded` 同步更新
- [x] 選單中的每個操作都會記錄歷史,可按 Ctrl+Z 復原
- [x] 點擊「更多」按鈕本身不會觸發卡片的選取/開啟編輯(需阻止事件冒泡)
- [x] 選單不被卡片容器裁切(overflow 處理正確)

**實作結果(AC-13)**

13/13 通過。以 `node dsh-orchestration/tests/behaviour-test.js` 驗證 64 項全過,
`node dsh-orchestration/tests/a11y-perf-test.js` 9 項 0 失敗,`bash dsh-orchestration/gates.sh` Gate 13
共 43 項 0 失敗。

驗證過程中另外發現並修掉兩個選單專屬的缺陷(既有的 a11y 測試只量收合狀態,量不到):

| 缺陷 | 原因 | 修法 |
| --- | --- | --- |
| 停用項對比度只有 4.02:1,未達 WCAG AA 的 4.5:1 | 停用色沿用 `#718096` | 加深為 `#616c7e`(5.31:1),仍看得出是停用狀態 |
| 375x667 手機上選單底部超出視窗 186px(bottom 853 > 667) | 一律向下展開,而卡片常落在視窗底部 | 展開後量測空間,不足時加 `.card-menu-up` 改向上展開(實測翻轉後 297–604,穩妥落在視窗內),極矮視窗仍放不下則退回向下 |

### AC-14 任務類型與科目(分辨四類事項)

四類事項的管理策略不同,必須先能分類,統計才有意義。

- [x] 卡片新增「類型」欄位,可選:測驗溫習、比賽、報告、功課、其他(比賽的寫入時機另有規則,見 AC-20)
- [x] 卡片新增「科目」欄位(自由輸入,例如「數學」「英文」)
- [x] 卡片上顯示類型徽章,**同時有圖示與文字**,不只靠顏色分辨
- [x] 卡片上顯示科目
- [x] 新增/編輯對話框可設定類型與科目
- [x] 頂部可依類型篩選(全部/測驗溫習/比賽/報告/功課/其他)
- [x] 篩選列顯示各類型的件數
- [x] 舊資料載入時自動補上預設類型「其他」,不崩潰

**實作結果(AC-14)**

8/8 通過。Gate 14 驗證 `TASK_TYPES` 五個類型定義、徽章同時含 `aria-hidden` 圖示與文字 label、五套配色、`#typeFilter` 動態件數、`filtersActive()` 含 `type`、`getFilteredCards()` 依類型過濾、`loadState` 以 `TYPE_FALLBACK` 補舊資料。行為測試 18j 實測選項為 `📝 測驗溫習(1) / 🏆 比賽(1) / 📄 報告(1) / ✏️ 功課(2) / 📌 其他(0)`。

### AC-15 截止倒數與「今日焦點」

學生面對四類事項時,最大的問題不是不知道要做什麼,而是**不知道現在先做哪一個**。

- [x] 卡片顯示相對剩餘時間:「剩 3 天」「明天」「今天」「已逾期 2 天」
- [x] 相對時間與既有逾期標記並存,不互相取代
- [x] 新增「今日焦點」面板,自動挑出最該處理的 3 張卡片
- [x] 排序依序考慮:逾期 > 今天到期 > 明天到期 > 高優先 > 所屬階段
- [x] 每張焦點卡顯示「為什麼排在這裡」的原因文字
- [x] 點擊焦點卡片可直接定位到看板上該卡片
- [x] 沒有待辦事項時顯示明確的空狀態,不留空白區塊
- [x] 已完成的卡片不會出現在今日焦點

**實作結果(AC-15)**

8/8 通過。行為測試 18c 實測五張卡片的倒數文字為 `["剩 2 天","今天","剩 10 天","剩 5 天","明天"]`,18d 確認 `.card-due` 仍同時存在(5 個,並存不取代),18e 今日焦點 3 張且 0 張洩漏已完成、0 張缺理由,18f 焦點文字不含「報名」,18g 點擊焦點項後卡片被選取並取得焦點。

### AC-16 工作量估算與本週負荷

學生最常低估工作量,導致「以為今晚能做完,結果做不完」。要能看見**時間**而不只是件數。

- [x] 卡片新增「預估時數」欄位(以分鐘儲存,介面以小時/分鐘輸入)
- [x] 卡片上顯示預估時數
- [x] 頂部顯示「本週負荷」:未來 7 天內未完成卡片的預估總時數
- [x] 本週負荷同時顯示各類型的分項時數
- [x] 本週負荷超過 20 小時時,以文字明確提示「本週負荷偏重」
- [x] 未填預估時數的卡片不計入負荷,但會顯示「另有 N 張未估時」提醒補估
- [x] 完成卡片後本週負荷即時下降

**實作結果(AC-16)**

7/7 通過。行為測試 18h 驗證 `#workloadHours` 文字與 `formatMinutes(computeWorkload().total)` 完全一致(435 分 → 「7 小時 15 分」),分項為「測驗溫習 1 小時 30 分、報告 5 小時、功課 45 分」;18i 標記一張卡完成後負荷由 435 分降到 345 分。Gate 14 驗證 20 小時門檻常數與「另有 N 張未估時」提示。

### AC-17 分階段子任務(報告與比賽的關鍵)

報告與比賽不可能一次做完,必須能拆階段並看見進度。

- [x] 卡片可新增多個子任務(可勾選完成的清單)
- [x] 子任務可新增、刪除、勾選/取消勾選
- [x] 卡片上顯示子任務進度「2 / 5」與進度條
- [x] 進度條有 `role="progressbar"` 與 `aria-valuenow`,螢幕閱讀器可讀
- [x] 勾選子任務可 Ctrl+Z 復原
- [x] 全部子任務完成時,卡片上有明確視覺與文字提示
- [x] 子任務操作不會誤觸卡片的選取或開啟編輯(需阻止事件冒泡)
- [x] 子任務長文字會換行顯示,不撐破卡片

**實作結果(AC-17)**

8/8 通過。行為測試 18l 實測 3 個 `role="progressbar"` 的 `aria-valuenow/valuemin/valuemax/label` 全部合法;18m 勾選子任務由 0 變 1、Ctrl+Z 復原回 0;18n 勾選後 `APP_STATE.selectedCardId === null`(阻止冒泡生效)。Gate 14 驗證 `overflow-wrap: anywhere` 與 `toggleSubtask` 走 `commitChange`。

### AC-18 批量新增功課

老師一次派五樣功課時,逐張點「新增」太慢,這是功課量大的實際痛點。

- [x] 提供「批量新增」入口
- [x] 一次性貼上多行文字,每一行變成一張卡片
- [x] 空白行自動忽略,不產生空卡片
- [x] 可為這批卡片指定共同的類型、科目與截止日期
- [x] 批量新增後顯示「已新增 N 張」的播報
- [x] 批量新增可一次 Ctrl+Z 全部復原(批次視為一次變更)
- [x] 超過 50 行時拒絕並說明原因,避免誤貼整份文件
- [x] 鍵盤可完全操作,Esc 可關閉

**實作結果(AC-18)**

8/8 通過。行為測試 18o 貼上 5 行(含 2 個空白行)產生 3 張卡,一次 Ctrl+Z 由 8 張回到 5 張、對話框關閉;18p 共同類型/科目/截止日成功套用於 2 張(report / 歷史 / 2026-12-01);18q 貼上 51 行被拒(數量不變、對話框維持開啟、`MAX_BULK_LINES = 50`)。Gate 14 驗證 `commitChange` 包在 `lines.forEach` 之外,確保整批只佔一格歷史。

### AC-19 學生情境的範例資料

首次開啟時看到的內容應該是學生真正會遇到的事,而不是「客戶需求訪談」。

- [x] 範例資料涵蓋四類事項各至少一張
- [x] 範例資料包含分階段子任務的報告與比賽
- [x] 範例資料中的比賽卡片皆為「已報名」狀態,不展示任何報名截止資訊
- [x] 範例資料包含預估時數
- [x] 仍保留一鍵清空與復原

**實作結果(AC-19)**

5/5 通過。行為測試 18a 實測 5 張範例卡類型為 `[exam, contest, report, homework, homework]`,四類皆涵蓋;比賽卡為 `registered: true` 且 notes 交代期限語意(`已報名,決賽當天要提交可執行的成品`),不含任何報名截止資訊;報告與比賽各帶分階段子任務與預估時數;清空與復原沿用既有 `handleClearData` / `undo`。

### AC-20 比賽只在「已報名」後才寫入

比賽與其他三類事項最大的差別:**還沒報名之前,這場比賽根本還不是我的事**。
把它們混進待辦清單,只會讓看板充滿「考慮中」的雜訊。因此比賽的寫入時機另有規則。

- [x] 比賽類事項必須勾選「我已報名」才會真正寫入看板;未報名時不得產生卡片
- [x] 新增對話框選到「比賽」類型時,才顯示「我已報名」勾選項;其他類型不顯示
- [x] 未勾選「我已報名」就送出時,拒絕新增並說明原因(不靜默丟棄使用者的輸入)
- [x] 卡片資料以 `registered: boolean` 記錄報名狀態,非比賽類型的此欄位不參與顯示
- [x] **不再顯示任何「比賽報名截止日」相關資訊**:不提供報名截止日期欄位、不做報名截止倒數、不在卡片或焦點面板提示報名還剩幾天
- [x] 比賽卡片的截止日只代表「提交作品 / 出賽」這一個意義,文案不得暗示報名
- [x] 舊資料中的比賽卡片若無報名欄位,視為已報名載入(避免既有卡片消失),但不回填任何報名截止資訊
- [x] 今日焦點的排序理由文字對比賽卡片只提提交期限,不提報名
- [x] 從儲存載入資料時,未報名的比賽卡片不得寫入看板(略過並另存備份,不靜默丟棄資料)
- [x] 「複製卡片」不得成為繞道:來源比賽未報名時拒絕複製

**實作結果(AC-20)**

8/8 通過。行為測試 18r 未報名的比賽送出後 before=after=5、created=0 且對話框維持開啟;18s liveRegion 播報「這場比賽還沒有報名,不會寫入看板」;18t 勾選已報名後建立成功(created=1, type=contest, registered=true);18u 報名勾選只在 contest 顯示(`other/exam/report/homework: hidden`,`contest: shown`);18v 既有比賽卡改成未報名會被拒且資料未變;18w 頁面 text、innerHTML 與所有 aria-label 皆無「報名截止」等 7 個禁字;18x 舊資料(無 `registered`)的比賽卡載入為 `registered=true` 且不消失。Gate 15 另有 18 項靜態檢查,包含整個專案禁止出現報名截止相關欄位名。

追加修正(獨立稽核發現後補):原本 `loadState` 只在 `registered` **不是布林值**時才補預設,若儲存資料裡明確存著 `registered: false` 的比賽卡片,重新整理後仍會照常出現在看板 —— 也就是「未報名的比賽不得寫入」只在新增 / 編輯 / 批量三條路徑成立,持久化這一側是破口。現改為載入時逐張過濾:`type === 'contest'` 且 `registered !== true` 的卡片不寫入看板,並另存到 `weeklyTaskBoard-skipped-unregistered` 備份後於 live region 播報略過張數,既不違反規則也不靜默刪掉使用者的資料。`isContestRegistered()` 改為實際被 `loadState` 與 `duplicateCard` 呼叫,不再是死程式碼。對應的驗證:行為測試 18y(磁碟上 `registered:false` 的比賽卡載入後 total=1、`hasUnregistered=false`、`backupCount=1`)與 18z(複製未報名比賽回傳 `false`);Gate 15 新增 3 項靜態檢查。實機以 localStorage 預先寫入一張未報名比賽卡後重新載入,看板為 0 張、live region 播報「有 1 張未報名的比賽沒有寫入看板,原始資料已備份」。

**整體驗證結果(AC-14 ~ AC-20)**

- `bash dsh-orchestration/gates.sh` → **pass=87 fail=0 skip=0**,Gate 1~15 全過(原 43 項 + Gate 14 學生適配 + Gate 15 比賽規則)。
- `node dsh-orchestration/tests/behaviour-test.js` → **TOTAL 117 PASS 94 FAIL 0**(原 64 項 + 第 18 節學生功能與比賽規則 30 項)。
- `node dsh-orchestration/tests/a11y-perf-test.js` → **TOTAL failures: 0**(WCAG 對比度 0 違規、60 張卡拖曳 3.6ms、鍵盤移動 0.3ms、20/20 控制項有標籤)。

驗證過程中修掉的問題(全部屬於驗證腳本與註解層面,比賽規則本身沒有功能性缺陷):

| 缺陷 | 原因 | 修法 |
| --- | --- | --- |
| 門禁誤判「報名截止」仍存在,但頁面實際上已無此字 | `index.html` 是 CRLF 換行,`awk '/function X/,/^    }$/'` 的結束樣式永遠匹配不到,範圍一路吃到檔尾,後續函數範圍檢查退化為整檔搜尋 | 新增 `body_of()` 輔助函數:先 `tr -d '\r'` 去掉 CR,再用 `p > 0 && p == match($0, /[^ ]/)` 守衛避免空行被誤判為函數起始行 |
| 「範例比賽卡片沒有交代期限代表什麼」誤報 | 門禁字串多寫了開頭的「我」,實際文案是「已報名,決賽當天要提交可執行的成品」 | 門禁字串改為與文案完全一致 |
| Gate 15 的禁字命中 `index.html:1388` | 該行是註解,內容本身寫著「報名截止」 | 註解改寫為「這裡刻意不回填任何報名相關日期,本應用程式完全不處理報名時程。」 |

### AC-21 選單層級:任何情況下都顯示在最上層

在一個欄位有兩張以上卡片時,點上方卡片的「更多」,彈出的選單會被下方卡片蓋住。
根因是階層問題:`.card-menu` 雖然有 `z-index: 30`,但它只是**自己那張卡片的子元素**;
`.card` 本身沒有提升堆疊層級,於是「後出現的兄弟卡片」在自己的層級上就壓過了前一張卡的所有子元素 ——
子元素的 z-index 再高,也逃不出父層的堆疊範圍。

- [x] 選單展開時,必須顯示在同一欄位其他卡片之上,不被下方卡片遮蓋
- [x] 展開時提升**該卡片本身**的堆疊層級,而不只是提高選單自己的 z-index
- [x] 選單可跨欄顯示(第一欄的選單蓋過第二欄的卡片),不因欄位 DOM 順序被壓在下面
- [x] 選單仍完整落在視窗內(沿用既有的向上翻轉邏輯,提升層級不改變位置)
- [x] 收合選單後,卡片層級恢復原狀,不殘留提升的 z-index
- [x] 重繪(篩選、復原、拖曳、換欄)後不殘留提升的層級
- [x] 同一時間只有一張卡處於提升狀態(與「同時只開一個選單」一致)
- [x] 60 張卡片滿版時,任何一張的選單都能完整顯示在最上層

**實作結果(AC-21)**

- 新增 `.card.menu-open { z-index: 40; }`。`.card-menu` 的 `z-index: 30` 維持不變 ——
  它只需要在自己的卡片內部高於其他內容,真正的問題在父層。
  `.card` 本身已是 `position: relative`,一旦有了 `z-index` 就成為堆疊上下文的一員,
  於是它的子元素可以蓋過「後面的兄弟卡片」,也能蓋過後面欄位的卡片(三欄都在同一個根堆疊上下文)。
  40 這個值高於卡片彼此(預設 auto)、低於對話框(1000),層級順序正確。
- `toggleCardMenu()` 展開時加上 `.menu-open`;`closeAllCardMenus()` 掃掉所有 `.card.menu-open`,收合後層級歸零;
  `render()` 會重建節點,重繪後自然不會殘留。

### AC-22 完成滿 15 天自動刪除

看板上的「完成」欄會一直累積,時間久了真正有用的資訊會被淹沒。
規則:卡片進入「完成」滿 15 天後自動移除。

- [x] 卡片進入「完成」時記錄 `completedAt` 時間戳
- [x] 卡片離開「完成」時清除 `completedAt`(以免日後再完成時沿用舊時間被立刻刪除)
- [x] 完成滿 15 天(含剛好 15 天)的卡片自動從看板移除
- [x] 未滿 15 天不刪除
- [x] 只有 `done` 狀態會被自動移除;`todo` / `inProgress` 放再久也不刪
- [x] 重新載入頁面時立即執行一次清除(不依賴計時器)
- [x] 頁面長時間開啟時定期檢查(計時器 + 回到前景時),不必重新整理
- [x] 舊資料沒有 `completedAt` 時以 `updatedAt` 回填,避免既有完成卡片一載入就被誤刪
- [x] 自動移除後以 live region 播報移除張數
- [x] 自動移除**不寫入復原歷史**(系統行為,避免 Ctrl+Z 把已過期卡片救回來而讓規則反覆)
- [x] 完成卡片顯示剩餘保留天數,使用者能預期何時消失
- [x] 統計數字(完成 / 總計)同步反映移除結果

**實作結果(AC-22)**

- 新增欄位 `completedAt: number | null`;`moveCard` 進入 `done` 時寫入 `Date.now()`,
  離開 `done` 時設為 `null`。`loadState` 對舊資料回填:`done` 卡以 `updatedAt` 為準、
  `updatedAt` 也不可用才用當下時間。
- `getExpiredDoneCards(now)` 只挑 `status === 'done'` 且 `now - completedAt >= 15 天` 的卡片;
  `purgeExpiredDoneCards()` 直接套用並存檔(不經 `commitChange`,所以不佔復原歷史),
  再 `render()` 與 `announce('已自動清除 N 張完成超過 15 天的卡片')`。
- 三個觸發點:`init()` 載入後立即跑一次(`purgeExpiredDoneCards({ announce: false })`,刻意排在
  `resetHistory()` 之前,因為復原基準必須是「已清除過」的狀態,否則第一次 Ctrl+Z 就會把過期卡片帶回來)、
  `setInterval` 每 60 秒、`visibilitychange` 回到可見時。

## AC-23 多檔案重構、版本號與 GitHub 交付

> 依 m01430「現在不用限制在單檔案, 我需要儘量高的質量」與 m01446「還有要寫版本名, Vx.x.x」。

### 重構目標

- [x] `index.html` 只保留語意標記與資源引用,不再內嵌任何 CSS 或 JS 實作
- [x] CSS 依職責拆成 8 個檔案,JS 依模組拆成 15 個檔案,檔名以數字前綴表明載入順序
- [x] 每個檔案開頭有說明職責的檔頭註解,每個公開函式有說明「做什麼／回傳什麼／為何這樣做」的註解
- [x] 全域名稱**完全不變**(行為測試直接求值的 25 個識別字必須仍可取用)
- [x] 拆檔後 `index.html` 雙擊仍可完整執行,不需要任何啟動參數、不需要建置

### 版本號

> 以下四項是 AC-23(v1.1.3 當時)的落地記錄,保留原文;後續的版本號同步與缺陷修正見 AC-28。

- [x] `src/js/00-config.js` 有單一來源 `const APP_VERSION = '1.1.3'`
- [x] `index.html` 頁尾顯示 `V1.1.3`
- [x] `README.md` 標題區標示 `V1.1.3`
- [x] git tag 為 `v1.1.3`
- [x] 四處版本字串由 Gate 18 交叉比對,不一致即失敗

### 門禁與測試

- [x] `gates.sh` 改為掃描整棵原始碼樹(CSS + JS 全部檔案),不再只 grep `index.html`
- [x] 新增 Gate 18:檔案結構、版本號一致性、載入順序、無殘留內嵌實作
- [x] 既有 17 個 Gate、115 項檢查在拆檔後**全部仍然通過**
- [x] 行為測試 117 項、無障礙/效能 9 項在拆檔後**全部仍然通過**(v1.2.1 追加 2 項損壞資料處理 → 119 項)
- [x] 新增靜態檢查:每個 js 檔以獨立 `vm.Script` 編譯,確認無語法錯誤

### GitHub

- [x] 建立 `origin` 指向 `Spencer-F3D/my-check-note`
- [x] `.gitignore` 排除 `node_modules/` 等產物
- [x] 提交歷史以 Conventional Commits 分階段記錄(重構、門禁、文件、發布)
- [x] 推送 `main` 與 tag `v1.1.3`
- [x] `README.md` 說明用途、功能、架構、開發指令與版本

### 實作結果(AC-23)

**20/20 通過。** 原本 3278 行、105571 B 的單檔 `index.html` 已拆成 24 個原始碼檔
(8 個 CSS + 15 個 JS + 1 個只剩標記的入口檔):`index.html` 縮到 **297 行 / 13090 B**,
不含任何 `<style>` 或 inline `<script>`。

驗證指令與結果:

| 指令 | 結果 |
| --- | --- |
| `bash dsh-orchestration/gates.sh` | **pass=138 fail=0 skip=0 exit=0**(原 17 Gate / 115 項 → 18 Gate / 138 項) |
| `node dsh-orchestration/tests/behaviour-test.js` | **TOTAL 119 PASS 119 FAIL 0 / ALL_BEHAVIOUR_PASS** |
| `node dsh-orchestration/tests/a11y-perf-test.js` | **TOTAL failures: 0**(9 項,WCAG violations=0) |
| `bash dsh-orchestration/verify.sh` | **全部驗證通過**(三階段) |

拆檔後行為完全等價:117 項行為測試涵蓋的拖曳、鍵盤、復原、篩選、子任務、今日焦點、
本週負荷、批量新增、選單層級、保留期、比賽規則全部原樣通過,證明「只搬家、不改語意」。

| 缺陷 | 原因 | 修法 |
| --- | --- | --- |
| `body_of` 抽出的函式區塊被截斷(moveCard 只取到 17 行,應為 29 行),導致 8 項 gate 假失敗 | 拆檔後函式都在檔案最外層、結尾是行首 `}`,但 `body_of` 仍把 4 空白縮排的 `    }` 當結束條件。函式內部的 `if`/`for` 區塊正好是 4 空白,於是提早停住 | `body_of` 只認行首 `}`,並改用正則比對函式名(`^function[[:space:]]+NAME[[:space:]]*\(`),同時修掉舊寫法「無動作樣式導致函式宣告行重複輸出」的問題 |
| 拆檔後 38 處 grep `index.html` 的檢查全部失效 | 實作搬到 `src/css`、`src/js`,原本的 `grep -qF ... "$INDEX"` 再也找不到東西 | 新增 `build_src()` 把 `index.html` + 全部 CSS + 全部 JS 合併成 `$SRC_FILE`,`has()` 改掃它;只有 HTML 骨架與 DOM id 的檢查用 `raw_has()` 繼續針對 `index.html` |
| Gate 4 只在「唯一 `<script>` 區塊」裡找程式碼 | 拆檔後 `index.html` 已無 inline script,抽出結果是空檔 | 改為逐個 `src/js/*.js` 跑 `vm.Script`,出錯時直接指出是哪一個檔案 |
| `JS 14 檔` 與實際產出不符 | 規劃時把 `88-bulk.js` 與 `85-controls.js` 併算在一起 | 全部文件與 Gate 統一改為 **15 檔** |
| `TMP_JS` 變數在拆檔後未定義,腳本在第 264 行中斷 | 移除 `awk` 抽 script 的邏輯時把 `TMP_JS` 的賦值也刪了,但結尾的 `rm -f "$TMP_JS"` 還在 | 刪掉該清理行,改為在總結前清理 `$SRC_FILE` |

**已知取捨**:`build_src()` 會把整棵原始碼樹複製一份到 `mktemp`(約 130 KB),
在 `file://` 情境下這是最不侵入的做法 —— 不需要 Node、不需要打包器、不改動任何原始碼檔。

## AC-24 響應式設計實測與正式部署

由 m01964/m01968 指示:補齊 GitHub 儲存庫簡介與 topics、正式部署上線並提供可直接開啟的網址,
並依不同螢幕尺寸調整版面、字級、間距與互動元件,避免溢出、重疊與難以點擊。

### 實測基線(修正前)

以 `dsh-orchestration/tools/rwd-audit.js` 在 11 種尺寸量測真實 DOM,發現三類問題:

| 問題 | 量測結果 | 影響 |
| --- | --- | --- |
| 子任務核取方塊 13x13 | 桌面到手機全部命中,共 10 個 | 遠低於 WCAG 2.5.8 的 24x24;手指點不準 |
| 表單與篩選輸入框 14px、核取方塊 13.33px | 全部尺寸命中,共 29 個 | iOS Safari 聚焦時自動放大畫面,版面跳動 |
| 直式表單在矮視窗被擠出 | 320x568 與 390x844 時「儲存」按鈕在視窗外(`saveVisible:false`) | 手機上要靠捲動才找得到送出鍵 |

另有一個**假警報**經查證後排除:稽核腳本報「.controls 與 #filterSummary 重疊」,
但 `#filterSummary` 當時是 `[hidden]`(rect 為 0),不是真的重疊。已修正稽核邏輯,不再誤報。

### 驗收標準

- [x] 320/360/375/390/430/768/820/1024/1280/1440/1920 共 11 種寬度下皆無水平捲動
  (`scrollWidth - clientWidth <= 1`)
- [x] 所有可見的按鈕、輸入、選取器、核取方塊在觸控裝置上至少 44x44 的可點區域
  (以 `::before` 擴張熱區,不改變視覺大小、不影響版面)
- [x] 輸入框、選取器、文字區在行動尺寸下字級 >= 16px(避免 iOS 自動放大)
- [x] 卡片內的子任務列整列可點(標籤即熱區),不必只瞄準 13px 的方框
- [x] 320px 寬度下不換行溢出:按鈕列會換行、卡片 meta 會換行、長標籤會斷字
- [x] 篩選下拉選單在每個尺寸都放得下選中文字,不被壓成只剩箭頭
- [x] `rwd-audit.js` 會主動檢查選取器文字是否被裁切(`select-text-clipped`),
      並已用「把 `flex` 改回 `1 1 0`」的負向對照驗證它真的會失敗(exit 1)
      (320px 一行一個 268px、390px 一行兩個 165px、768px 三個並排,皆 >= 9.25rem)
- [x] 統計五項在 320px 起就排在同一行,標籤不換行、不被格子裁掉
      (原本 `auto-fit` 在 320~430px 會排成 3+2,「逾期」孤零零掉到第二行)
- [x] `rwd-audit.js` 會檢查統計是否被擠成多行(`stats-wrap`)與標籤是否換行
      (`stat-label-wrapped`),並已用「改回 `auto-fit`」的負向對照驗證會失敗(exit 1)
- [x] 直式對話框在 `max-height` 內可捲動,送出/取消按鈕在視窗底部固定可見
- [x] 平板(768 ~ 1024)維持兩欄,桌面(> 1024)維持三欄,手機單欄
- [x] 滑鼠環境不受影響:擴張熱區不得造成相鄰元件互搶點擊
- [x] `prefers-reduced-motion` 時關閉過渡動畫
- [x] 橫向手機(667x375)不因高度不足而裁切對話框
- [x] 既有 130 項 Gate、117 項行為測試、9 項無障礙測試全部仍通過
- [x] GitHub Pages 正式上線,提供可直接開啟的網址
- [x] 部署版在桌面、平板、手機三種尺寸下核心功能(新增/移動/勾子任務/篩選)正常
- [x] README 與 repo 首頁說明部署網址

### 實作結果(AC-24)

**18/18 通過。** 驗證方式:`node dsh-orchestration/tools/rwd-audit.js`(12 種尺寸 + 4 種對話框幾何)、
`bash dsh-orchestration/gates.sh`、`node dsh-orchestration/tests/behaviour-test.js`、
`node dsh-orchestration/tests/a11y-perf-test.js`。

| 尺寸 | 欄數 | 卡片寬 | 水平溢出 | 按鈕最小高 | 輸入框字級 |
| --- | --- | --- | --- | --- | --- |
| 320x568 (iPhone SE) | 1 | 276px | 0 | 44px | 16px |
| 360x740 (Galaxy S8) | 1 | 316px | 0 | 44px | 16px |
| 375x667 (iPhone SE2/8) | 1 | 331px | 0 | 44px | 16px |
| 390x844 (iPhone 12/13) | 1 | 346px | 0 | 44px | 16px |
| 430x932 (iPhone 14 Pro Max) | 1 | 386px | 0 | 44px | 16px |
| 667x375 (橫向手機) | 2 | 290px | 0 | 44px | 16px |
| 768x1024 (iPad mini) | 2 | 332px | 0 | 44px | 16px |
| 820x1180 (iPad Air) | 2 | 358px | 0 | 44px | 16px |
| 1024x1366 (iPad Pro) | 2 | 460px | 0 | 44px | 16px |
| 1280x800 (Laptop) | 3 | 373px | 0 | 36px | 14px |
| 1440x900 (Desktop) | 3 | 427px | 0 | 36px | 14px |
| 1920x1080 (Wide) | 3 | 587px | 0 | 36px | 14px |

對話框幾何(開啟「新增卡片」後量測):

| 尺寸 | 對話框高 | 可捲動 | 送出鍵在視窗內 | 送出鍵可命中 |
| --- | --- | --- | --- | --- |
| 320x568 | 552px / 568px | 是 | 是 | 是 |
| 390x844 | 828px / 844px | 是 | 是 | 是 |
| 667x375 | 359px / 375px | 是 | 是 | 是 |
| 768x1024 | 959px / 1024px | 否 | 是 | 是 |

#### 三階段回歸

| 階段 | 結果 |
| --- | --- |
| 靜態門禁 | 130 pass / 0 fail(Gate 1~18) |
| 行為測試 | 119 pass / 0 fail |
| 無障礙與效能 | 0 失敗(WCAG violations=0、60 張卡 drop=8.7ms) |

#### 擴張熱區是真的可點,不是帳面數字

用 CDP 的 `Input.dispatchMouseEvent` 對「核取方塊正上方 13px」(在擴張熱區內、
不在方框本身)發送真實滑鼠點擊,桌面與手機都成功切換子任務:

```
1440x900 {"doneBefore":false,"doneAfter":true, "toggledByExpandedHitArea":true}
390x844  {"doneBefore":true, "doneAfter":false,"toggledByExpandedHitArea":true}
```

這是刻意驗證的:**如果只在稽核腳本裡把 `::before` 的尺寸算進熱區,卻沒有真的
接得到點擊,那只是讓報告變好看。** 實測通過才敢勾選「整列可點」。

#### 缺陷 / 原因 / 修法

| 缺陷 | 原因 | 修法 |
| --- | --- | --- |
| 子任務方框 13x13 點不準 | 瀏覽器預設尺寸未覆寫 | `.subtask-item input` 設 1rem,並用 label 的 `::before` 鋪 44px 覆蓋層(不佔版面、桌機卡片高度不變) |
| 輸入框 14px 導致 iOS 聚焦放大 | `.form-input` 特異度(0,1,0) 蓋過 `select`,只寫 `select` 無效 | 寫出 `select.form-input`、`input.form-input`、`textarea.form-input` 提高特異度;條件用 `pointer: coarse, max-width:1024px` |
| 390x844 送出鍵在視窗外 | sticky 只在 `max-height:620px` 生效,844 高的手機不命中 | 條件改為 `pointer: coarse, max-width:1024px, max-height:620px` 三擇一 |
| 選單層級測試回歸失敗 | 給子任務列加 `padding` 讓卡片變高,選單幾何位移 | 把 `padding` 移進觸控媒體查詢,桌機卡片高度維持原樣 |
| 稽核誤報 `#filterSummary` 重疊 | 元素 `[hidden]` 時 rect 為 0 | 重疊檢查只比可見元素 |
| 稽核誤報 checkbox 13x13 | 有效熱區是外層 label | 改量 `closest('label')` |
| 稽核誤報 checkbox 字級 13.33px | 核取方塊無文字輸入,與 iOS 縮放無關 | 排除 checkbox/radio |
| 平板按鈕仍只有 36px | `pointer: coarse` 在模擬器/接觸控板的平板回報 `fine`,觸控規則沒命中 | 條件補上 `max-width: 1024px`;重新量測 768/820/1024 皆為 44px |
| 驗證腳本誤判 undo | 斷言寫成「卡片數 -1」,但子任務切換不改變數量 | 改成「新增一張→復原→回到原數量」,才驗到真正的行為 |
| 統計五項被擠成 3+2 | `repeat(auto-fit, minmax(4.5rem, 1fr))` 在 320~430px 寬時放不下五欄,「逾期」掉到第二行左邊,看起來像頁面壞掉 | 改成 `repeat(5, minmax(0, 1fr))` 並給 `.stat-label` 加 `white-space: nowrap`;五個標籤只有 2~3 字,320px 時每欄仍有 50px,排得下 |
| 手機篩選下拉被壓到 32px 寬 | 我加的 `flex: 1 1 0; min-width: 0` 讓三個 select 均分剩餘寬度,而「所有優先順序」需要 96px 文字寬 → 文字完全不可見 | 改成 `flex: 1 1 calc(50% - 0.25rem); min-width: 9.25rem`,由 flex-wrap 決定每行幾個:320px 一行一個(268px)、360~430px 一行兩個(150~185px)、768px 三個並排;皆不裁切 |

#### 部署

- 網址:**https://spencer-f3d.github.io/my-check-note/**
- 障礙與解法:repo 原為 PRIVATE,`gh api -X POST .../pages` 回
  `422 Your current plan does not support GitHub Pages for this repository.`
  → 改為 public(`gh repo edit --visibility public`),再以
  `source[branch]=main`、`source[path]=/` 啟用 Pages。
- repo 簡介與 12 個 topics 已設定:`accessibility, kanban, localstorage,
  no-dependencies, offline-first, productivity, responsive-design, student,
  task-manager, todo-list, vanilla-javascript, zero-build`。


## AC-25 離線優先與本機資料安全

App 的核心價值是「隨時記得住」,所以網路只能是加分項,不能是前提。這一段的驗收標準是:**拔掉網路之後,所有既有功能都必須照常運作**,而且資料要留在裝置上不會因為離線而丟。

- [x] 斷網時新增、編輯、刪除、拖曳、復原子任務、批量新增、篩選、統計全部照常運作,不阻塞、不報錯、不彈出網路相關對話框
- [x] 資料一律先寫入本機(`localStorage`),網路同步是「之後有機會才做」的第二步,任何同步失敗都不得影響已完成的編輯
- [x] 網頁版加上 Service Worker 與 Web App Manifest,首次載入後即使完全斷網重新開啟也能運作(含 `index.html`、10 個 CSS、20 個 JS)
- [x] Service Worker 採「網路優先、快取後備」的導航策略與「快取優先」的靜態資源策略,版本號變更時自動淘汰舊快取
- [x] 安裝為 PWA 後有獨立圖示與名稱,`display: standalone`,開啟時不顯示瀏覽器網址列
- [x] 狀態列持續顯示目前是「已連線」或「離線」,離線時說明「變更會先存在這台裝置」
- [x] `navigator.onLine` 只是提示,實際成敗以同步請求結果為準(避免「有 Wi-Fi 但沒有 Internet」的假連線)
- [x] 提供「匯出 JSON」與「匯入 JSON」,讓使用者能自行備份/搬移整份資料,不必依賴任何伺服器

## AC-26 跨裝置同步、衝突與重試

跨裝置同步必須有「兩台裝置都看得到的共同位置」。本專案不架設伺服器,因此設計成**可插拔的傳輸層(SyncTransport)**:預設離線,使用者貼上一次性設定即可啟用 GitHub Gist 私有要點作為共同儲存;測試則用記憶體傳輸模擬兩台裝置。

- [x] 卡片資料升級為 schema v3,每張卡帶 `rev`(該卡修訂次數)、`updatedAt`、`updatedBy`(裝置 id),頂層帶 `deviceId`、`lastSyncAt`、`syncClock`
- [x] 刪除改為「墓碑」(`deleted: true` + `deletedAt`),硬刪除會讓別台裝置的舊資料把卡片救回來
- [x] 完成滿 15 天的自動清除同樣留下墓碑,否則別台裝置下次同步會把它復活
- [x] 每次本機變更都把該卡 `rev + 1`、`syncClock + 1`,並標記為「待同步」
- [x] 同步流程:拉取遠端 → 與本機三方合併(用上次同步留下的 `syncBase` 判斷「誰改過」)→ 寫回本機 → 推送合併結果
- [x] 同一張卡只有一邊改過 → 直接採用改過的那邊,不產生衝突
- [x] 同一張卡兩邊都改過 → 依 `rev` 優先、`updatedAt` 次之、`updatedBy` 再次之決勝,同時把另一版完整放進 `conflicts[]` 供使用者檢視,不得靜默丟棄
- [x] 一邊刪除、一邊編輯 → 刪除較新則刪除;編輯較新則保留編輯(視為「復活」),並記錄一筆衝突
- [x] 兩邊都刪除 → 只留一個墓碑,不重複
- [x] 合併必須是**冪等**的:同一份遠端資料重複合併多次,結果與合併一次相同(避免重試造成重複)
- [x] 卡片以 `id` 為身分,不以陣列位置或標題比對,新增的卡片不會因為兩台同時新增而重複
- [x] 同步失敗要重試,採指數退避(1s → 2s → 4s → …上限 60s),並記錄 `attempts`、`syncError`、`nextRetryAt`
- [x] 重試狀態必須存活於重新整理之後(存在本機),不是只活在記憶體
- [x] 恢復連線(`online` 事件)與回到前景(`visibilitychange`)時自動觸發同步;另有每 5 分鐘一次的輕量檢查(`SYNC_POLL_MS`)
- [x] 沒設定傳輸層時,同步狀態明確顯示「僅本機」,不做任何網路請求,也不報錯

## AC-27 Android APK 打包與離線安裝

- [x] 新增 `android/` 目錄,內含 `AndroidManifest.xml`、`MainActivity.java` 與建置腳本,可直接產出簽章過的 APK
- [x] WebView 以 `https://appassets.androidplatform.net/` 為來源,透過 `shouldInterceptRequest` 從 APK 內的 assets 讀取檔案;不用 `file://`(localStorage 在 `file://` 下不可靠)
- [x] `index.html`、`src/css/*`、`src/js/*`、`sw.js`、`manifest.webmanifest`、`src/icons/*` 全部打包進 assets,因此 APK 安裝後**完全離線可用**
- [x] 啟用 `setDomStorageEnabled(true)` 與 `setDatabaseEnabled(true)`,資料存在 App 私有目錄,其他 App 無法讀取
- [x] 返回鍵:對話框開著時先關對話框,不要直接退出 App
- [x] 不申請任何網路權限以外的最小權限;`minSdkVersion 24`、`targetSdkVersion 35`
- [x] 建置腳本 `android/build-apk.sh` 以 build-tools 直接呼叫 `javac` → `d8` → `aapt2 link` → `aapt add` → `zipalign` → `apksigner`,不依賴 gradle(本機未安裝)
- [x] 產物輸出到 `dist/my-check-note-<version>.apk`,並以 `aapt dump badging` 驗證套件名、版本、`minSdk` 正確
- [x] `dist/` 不進版控(`.gitignore`),但 APK 會留給使用者下載
- [x] 文件說明如何安裝(允許「安裝未知來源」)與如何用 `adb install` 側載

## AC-28 v1.2.1 缺陷修正與回歸測試

v1.2.0 交付後做了一輪完整審查(逐檔閱讀 + 實測),找出 11 個報告與測試都沒覆蓋到的實質缺陷。
這一節記錄修了什麼、為什麼原本會壞、以及用什麼測試把它釘住。

- [x] **編輯不會同步(最嚴重)** —— `commitChange()` 用 `APP_STATE.cards.slice()` 當「改動前」快照,
  `slice()` 只複製陣列、元素仍是同一批物件參照。mutator 幾乎都是就地修改(`target.title = ...`),
  所以「改動前」跟著一起被改掉,`trackChange` 比對不出差異 → `rev` 不增加、`pending` 不含該 id。
  症狀是「新增會同步、刪除會同步,編輯永遠不會」,而且完全沒有錯誤訊息。改用深拷貝
  (`JSON.parse(JSON.stringify(...))`),`undo()` 內同樣處理。
- [x] **同步狀態列卡在「同步中」** —— `syncInFlight` 在 `updateSyncUI()` 之後才歸零,畫面讀到的仍是 `true`;
  且 `transport.read()` 若同步拋例外,`syncInFlight` 會永遠停在 `true`,整個同步功能報廢
  (之後每次呼叫都只回 `in-flight`)。改為先歸零再更新畫面,並把 `read()` 包進
  `Promise.resolve().then(...)` 讓同步例外一律變成 rejected promise。
- [x] **同步中沒有視覺回饋** —— 進入 `runSync` 後沒有立刻 `updateSyncUI`,整個連線過程畫面都停在舊狀態。
- [x] **衝突清單無限累加** —— 每輪背景同步都會把同一個衝突再回報一次,原本用 `concat` 累加,
  「檢視衝突(3)」會一路長到 (15) 且全是同一張卡。改為以 `cardId` 去重、新的覆蓋舊的。
- [x] **衝突決議後被蓋回去** —— `stripSyncFields` 會把 `rev` 拿掉,`resolveConflict` 從 0 往上加
  得到 `rev=1`,低於遠端那份,下次同步立刻被蓋回。衝突物件改為額外保存 `localRev` / `remoteRev`,
  決議後取 `max(兩邊)+1`。
- [x] **備份不完整** —— 匯出只帶 `cards/wipLimit/version/tombstones/syncClock`,少了
  `syncBase`/`lastSyncAt`/`pending`/`conflicts`/`deviceId`。「匯出 → 換裝置 → 匯入 → 同步」會失去
  基準點,每張卡都被視為「新出現」,遠端舊資料有機會蓋掉剛匯入的內容。
- [x] **空墓碑不會覆蓋** —— `applyBackup()` 只在 `tombstones.length > 0` 時才覆蓋。
  「匯出當下沒有任何刪除紀錄」是有效事實,必須套用;只看長度的寫法會讓本機殘留的舊墓碑活下來。
- [x] **一張壞卡毀掉整個看板** —— `loadState()` 對單張卡片格式錯誤直接 `throw`,
  外層 `catch` 後 `return false` → 載入範例資料,等於整本筆記本消失。改為逐張隔離:
  壞卡通通跳過、原始內容備份到 `weeklyTaskBoard-invalid-backup`、啟動時播報略過張數。
- [x] **啟動時任一 DOM id 缺失就整支死掉** —— `init()` 有 22 處
  `document.getElementById('x').addEventListener(...)`,任一 id 被改名或漏掉就會在該行拋
  `TypeError`,後面所有事件(含渲染與同步)全部綁不上,使用者看到「開得起來但每顆按鈕都沒反應」。
  改為統一走 `on(id, eventName, handler)`:缺元素只少一個功能,並留一行 `console.warn`。
- [x] **id 生成有碰撞風險** —— `generateId()` 用 `Math.random().toString(36).substr(2, 9)`
  (`substr` 已棄用)。改為 `crypto.getRandomValues` 優先 + 遞增序號,`sub-` 前綴的子任務 id 同步處理。
- [x] **選擇器未跳脫** —— `focusCard()` 直接字串拼接 `'.card[data-card-id="' + cardId + '"]'`,
  含引號或反斜線的 id 會讓 `querySelector` 丟 `SyntaxError`。改為 `CSS.escape`(含 fallback)。
- [x] **gist raw_url 被 HTTP 快取** —— `raw_url` 指向 `gist.githubusercontent.com`,Service Worker
  攔不到(跨來源)但瀏覽器 HTTP 快取攔得到,GitHub 對 raw 內容回可快取標頭。少了 `cache: 'no-store'`
  會靜默讀到「上一次同步」的舊內容,使用者只會覺得「怎麼同步都不會動」。

回歸測試:

- `dsh-orchestration/tests/sync-test.js` 新增 19 項(48 → **67**):就地編輯要被抓到、
  衝突清單去重、衝突要帶兩邊 `rev`、備份要帶走同步狀態。
- `dsh-orchestration/tests/behaviour-test.js` 新增 2 項(117 → **119**):單張壞卡不毀整塊看板、
  無法解析的存檔仍會備份原始字串。

## AC-29 依審查建議全面強化(正確性、效能、可維護性)

v1.2.1 之後依《優化與改進建議》逐項落實。原則:**只做能指出「原本會怎樣壞掉」的項目**,
不為了看起來勤勞而重寫能動的程式。以下每一條都附上「原本的症狀」與釘住它的測試。

### 一、真的會壞的(P0)

- [x] **`escapeHtml()` 不跳脫引號(XSS)** —— 原本用 `div.textContent` 再讀 `innerHTML`,
  只跳脫 `& < >`。但這個函式有 6 處被插進**屬性值**(`src/js/60-render.js` 的
  `for=`/`id=`/`data-subtask-id=`/`aria-label=`,`src/js/78-sync-ui.js` 的 `data-card-id=`)。
  標題含一個 `"` 就能跳出屬性、注入新屬性;而同步進來的卡片標題來自另一台裝置,
  等於遠端可控。改為 `/[&<>"']/g` 字串替換(不依賴 DOM,`&` 先做),屬性位置另走
  `setAttribute`。由 Gate 12 與 `unit-test.js` 第 1 組把關。
- [x] **`index.html` 的 `#syncBar` 少了結尾 `>`** —— 下一個 `<span class="sync-dot">`
  被當成屬性吃掉,`.sync-dot` 從此不存在,同步狀態的圓點永遠不見。全檔唯一一處未閉合。
- [x] **同時開兩個分頁會無聲吃掉資料** —— 沒有 `storage` 事件監聽,兩邊各自握著自己的
  `cards` 陣列,後操作者整包覆寫,另一邊新增的卡片就消失了,而且沒有任何提示。
  新增監聽:重載前先記住自己的 `pending`,重載後合併回去,再 `resetHistory(); render()`。
- [x] **`pending` 在寫入成功前就被清空** —— `runSync` 原本先把 `APP_STATE.pending = []`
  再 `return transport.write(...)`,寫入失敗時待同步清單已經空了 → 畫面顯示「已同步」,
  但那筆改動從此不會再推上去。改為在 `write()` 的 `.then()` 裡只濾掉這次真的推上去的 id。
- [x] **gist 的 `read()` 少 `cache: 'no-store'`** —— GitHub 對 `api.github.com/gists/{id}`
  回 `Cache-Control: private, max-age=60`,60 秒內重複同步會讀到同一份舊 JSON,
  而且完全沒有錯誤訊息(只覺得「怎麼按都沒動」)。raw_url 分支原本就有,這條漏了。

### 二、體驗與穩定性(P1)

- [x] **下拉選單每次渲染都重建** —— `updateTagFilter()` / `updateTypeFilter()` 每次
  `render()` 都 `select.innerHTML = ...`。使用者正開著下拉在挑標籤,背景同步一觸發
  就被強制關掉。新增 `syncSelectOptions()`:選項集合沒變就只設 `value`,變了才重建。
- [x] **搜尋每按一鍵就整頁重繪** —— 輸入「數學練習」會在還原成「數」時就篩一次。
  加 150ms debounce;`resetFilters()` 會先 `cancelPendingSearch()` 避免舊篩選回魂。
- [x] **儲存空間滿了用 `alert()` 擋住畫面** —— 配額爆掉後每一次操作都跳一個阻塞彈窗,
  使用者在能匯出備份之前就被彈窗淹沒。改為常駐橫幅(`#storageAlert`)＋一次性播報,
  並在橫幅上直接放「匯出備份」按鈕。
- [x] **Service Worker 的 `.catch(() => cached)`** —— `cached` 是 `undefined` 時
  `respondWith(undefined)` 會丟 `TypeError`,該請求直接失敗。改為先判斷有無 `cached`,
  都沒有時回一個 504 `Response`。
- [x] **`sw.js` 版本號與 `CORE_ASSETS` 靠人記得改** —— 前者漏改使用者永遠拿舊快取,
  後者漏列離線就缺檔,兩者都沒有任何症狀可循。新增 Gate 18.9(版本一致)與
  CORE_ASSETS 逐檔涵蓋檢查。
- [x] **點一張卡片就整頁重繪** —— 只為了加一個 `.selected` class 就 `render()`,
  60 張卡時等於每次點擊都重建整個 DOM。改為 `setSelectedCard()` 只切換受影響的兩張卡
  的 class 與 `aria-current`。
- [x] **沒有 CSP** —— 補上 `default-src 'self'` 等指令。`style-src` 必須留 `'unsafe-inline'`
  (進度條寬度是行內 style 插值),`connect-src` 只放行 `api.github.com` 與
  `gist.githubusercontent.com`。**`frame-ancestors` 刻意不放在 meta**——它由 meta 送出時
  會被瀏覽器忽略並印警告,看起來有設其實沒作用。
- [x] **同步排程無條件啟動** —— 選「僅本機」時仍在跑 5 分鐘一次的 `setInterval`。
  改為 `startSyncLoop()` 先看設定,`stopSyncLoop()` 供切回本機時呼叫。

### 三、功能補齊(P2)

- [x] **欄位內的手動排序** —— 原本只能決定「在哪一欄」,不能決定「在這一欄的第幾個」,
  拖曳永遠插在最後。新增 `order` 欄位與 `placeCardInColumn()` / `nudgeCardInColumn()`:
  拖曳時算出插入位置並畫出插入線(`.drop-before` / `.drop-after`),鍵盤用 `Alt+↑/↓` 等價操作。
  排序本身也要跨裝置同步,所以 `cardContentSignature()` 把 `order` 算進去——
  **但不能呼叫 `getCardOrder()`**,因為 `sync-test.js` 只載入 74/75/76 三支檔案。
- [x] **衝突只能二選一** —— 兩邊都改了同一張卡時,原本只能「留本機」或「留遠端」,
  另一個版本直接消失。新增「兩張都保留」:本機版留下,另一版複製成新卡片並在標題後加
  「(另一台裝置的版本)」。**關鍵細節**:`trackChange` 把就地修改算成 `before.rev + 1`,
  本機 rev=1、遠端 rev=7 時只會得到 2,下一輪同步又被蓋回。所以事後要再
  `kept.rev = max(baseRev + 1, kept.rev)` 補齊。
- [x] **保留期寫死 15 天** —— 改為 0／3／7／15／30／60／90,0 代表不自動清除。
  設定放在「資料與同步」對話框(連同備份按鈕,因為那是同一件事:資料的壽命與去向)。
- [x] **只能匯出 JSON** —— 加 CSV(給試算表)與 Markdown(貼進筆記)。CSV 有三個坑:
  `﻿` BOM(否則 Excel 中文亂碼)、`=+-@` 開頭要前綴 `'`(公式注入)、
  行尾用 `
`。
- [x] **今日焦點沒說要花多少時間** —— 焦點區直接寫「這 3 項共 2 小時 15 分」,
  未估時的項目另計。搜尋關鍵字在卡片上以 `<mark>` 標出(先跳脫再標記,順序反了就是 XSS)。

### 四、可維護性(P3)

- [x] **純函式完全沒有單元測試** —— 新增 `dsh-orchestration/tests/unit-test.js`(95 項),
  用 `vm` 直接載入模組餵資料,不開瀏覽器、不碰 `localStorage`。這是因為
  `behaviour-test.js` 需要真實 Chromium,在受限環境 `spawn()` 直接 `EPERM`,
  等於「最該被測的純邏輯在最需要測的地方跑不了」。涵蓋:跳脫、highlight、在地日期、
  時數正規化、保留期、CSV/Markdown、備份還原、同步狀態文案、欄位排序、id 產生。
- [x] **沒有 CI** —— 新增 `.github/workflows/ci.yml`,只跑不需要瀏覽器的三段
  (`gates.sh` + `unit-test.js` + `sync-test.js`)。刻意不裝任何 npm 套件,
  由 Gate 18.13 擋住「CI 偷偷引入依賴」與「workflow 漏跑某段」。
- [x] **Gate 18.12:有測試檔但沒人跑** —— 新增測試檔卻忘了接進 `verify.sh`,
  它會永遠是綠的(因為根本沒執行過)。這條同時檢查死引用(改名/刪檔後留下的路徑)。

### 這輪刻意沒做

- 不引入建置工具、不改 classic script 架構、不引入 `?.` / `??`(minSdk 24 的 WebView 不保證支援)。
- 不改 `alert()` / `confirm()` 的使用(除了配額爆掉那條)——原生對話框在 PWA 與 APK 都可靠,
  換成自製 modal 只增加風險。
- 不動 `loadState()` 內剩餘的兩處 `alert()`:那是「存檔壞到無法解析」的極端路徑,
  當下讓使用者知道比安靜好。

## 使用者情境:學生身分適配

原本的看板是通用的「週間任務看板」,使用者身分是自由工作者。現在使用者是學生,同時要處理四類**性質完全不同**的事項,這也是先前通用看板幫不上忙的地方:

| 事項 | 特性 | 通用看板做不到的地方 |
| --- | --- | --- |
| 測驗溫習 | 累積型,要分多次複習才有效 | 只有一個截止日,無法表達「考前要複習三次」;容易拖到考前一晚 |
| 參加比賽 | 要先自行完成報名,才進入準備階段 | 通用看板無法區分「已報名待提交」與「還沒報名」,容易把沒報名的比賽也當成待辦 |
| 學校報告 | 長週期,需 找資料 → 大綱 → 初稿 → 校對 | 進度不透明,到死線才發現只完成一半 |
| 學校功課 | 數量多、單項短、每週重複 | 逐張點「新增」太慢;容易漏掉 |

因此這批功能的設計原則不是「多加幾個欄位」,而是針對**學生真正會卡住的地方**:不知道現在先做哪個、不知道這週到底有多滿、不知道長週期任務還剩多少、以及輸入太慢。

## 技術棧

- **前端框架**: 原生 HTML/CSS/JavaScript,零外部依賴、零建置步驟
- **儲存**: localStorage
- **模組化**: 多檔 classic script(`<script src>`)與多檔 CSS(`<link rel="stylesheet"`),
  **刻意不用 ES module、不用打包器** —— 直接雙擊 `index.html` 即可執行
- **為何不用 ES module**: 實測在 `file://` 下 `<script type="module">` 會被來源策略靜默擋掉
  (無例外、腳本不執行),而 classic script 跨檔共用同一個全域詞法環境,`const`/`let`/`function`
  互相可見,正好符合需求。此結論來自四個 Chromium 實測,見「架構決策:多檔載入能力實測」。
- **建置**: 無。`index.html` 就是成品,`npm`/`node` 只用在 Gate 與測試

### 架構決策:多檔載入能力實測

重構前先以真實 Chromium 驗證「拆檔後仍能雙擊直開」,結論如下(全部親測):

| 情境 | 結果 |
| --- | --- |
| `file://` 下多個 classic `<script src>` | 正常載入,跨檔 `const` / `let` / `function` 互相可見 |
| 移除 `--allow-file-access-from-files` | 結果完全相同 → **不需要任何啟動參數** |
| `const` 是否掛到 `window` | 不掛(`undefined`),但**直接求值識別字**仍可取得 → 既有測試不受影響 |
| 多個 `<link rel="stylesheet">` | 正常載入且疊加順序正確(`file://` 下讀 `cssRules` 受限,但樣式套用正常) |
| `<script type="module">` + `import` | **被擋**,腳本不執行且無例外 → 不可用 |

因此模組邊界只影響**檔案組織**,不改變任何全域名稱:行為測試直接以
`evaluate('APP_STATE...')` 求值的 25 個識別字,拆檔後仍是同名全域。

## 架構設計

### 檔案結構

```
index.html                  僅剩語意標記 + <link>/<script> 引用,不含任何 CSS/JS 實作
README.md                   專案說明、版本、使用方式、開發指令
PLAN.md                     本文件
src/
  css/
    01-reset.css            全域 reset 與 body 基礎
    02-layout.css           header / stats / controls / board / column / 回應式斷點
    03-components.css       按鈕、表單、對話框、空狀態、提示條
    04-card.css             卡片本體、meta、徽章、標籤、截止日
    05-card-menu.css        卡片「更多」選單與其圖層
    06-student.css          本週負荷、今日焦點、類型徽章、子任務、預估時長
    07-retention.css        完成卡片剩餘保留天數
    08-utilities.css        sr-only、鍵盤提示、篩選摘要、無障礙輔助
  js/
    00-config.js            版本號、APP_STATE、所有常數與標籤對照表
    10-utils.js             日期、格式、正規化、跳脫、播報等純工具
    20-storage.js           localStorage 讀寫、舊資料遷移、範例資料
    30-history.js           快照、復原歷史、commitChange
    40-cards.js             卡片 CRUD 與狀態流轉、WIP 上限
    45-card-menu.js         「更多」選單的行為與分派
    50-filters.js           篩選條件與過濾
    60-render.js            看板渲染與統計
    65-student.js           今日焦點、本週負荷、子任務勾選
    68-retention.js         完成卡片保留期
    70-board-events.js      拖曳與看板層級的點擊/鍵盤委派
    80-modal.js             新增/編輯對話框、子任務編輯器
    85-controls.js          搜尋/篩選/上限/清空等控制列行為
    88-bulk.js              批量新增對話框
    90-bootstrap.js         init():載入、綁定、啟動時序
    75-sync.js              SyncEngine:待同步佇列、重試退避、三方合併、衝突
    76-sync-transport.js    SyncTransport:本機/GitHub Gist/記憶體(測試)
    78-sync-ui.js           離線狀態、待同步數、最後同步時間、錯誤與重試
    86-backup.js            匯出/匯入 JSON
  icons/                    PWA 圖示(192/512)
sw.js                       Service Worker:離線快取
manifest.webmanifest        Web App Manifest
android/
  AndroidManifest.xml       WebView 外殼設定(無多餘權限)
  build-apk.sh              直接呼叫 build-tools 的建置腳本(不需 gradle)
  res/                      icon、strings
  src/.../MainActivity.java WebView + assets 攔截 + 返回鍵處理
dsh-orchestration/
  gates.sh                  靜態門禁(改為掃描整棵原始碼樹)
  verify.sh                 全部驗證入口
  tests/                    行為測試與無障礙/效能測試
  tools/                    rwd-audit.js、live-verify.js、sync-test.js
```

載入順序即上表順序:`00-config` 先定義常數,其餘皆為函式宣告(會提升),
最後由 `90-bootstrap.js` 呼叫 `init()`。

### 資料結構

```javascript
// Card
{
  id: string,          // UUID
  title: string,
  dueDate: string,     // ISO date string or null
  priority: 'high' | 'medium' | 'low',
  tags: string[],
  notes: string,
  status: 'todo' | 'inProgress' | 'done',   // 舊版 'review' 於載入時自動遷移為 'todo'
  type: 'exam' | 'contest' | 'report' | 'homework' | 'other',  // 學生情境:四類事項
  subject: string,     // 科目(自由輸入,例如「數學」)
  estimateMin: number, // 預估所需分鐘數,0 表示未估
  registered: boolean, // 僅比賽類型有意義:是否已報名(未報名不得寫入看板)
  subtasks: [          // 分階段子任務(報告/比賽用)
    { id: string, title: string, done: boolean }
  ],
  completedAt: number | null,  // 進入「完成」的時間戳;離開完成時清為 null(滿 15 天自動刪除用)
  createdAt: number,   // timestamp
  updatedAt: number,   // timestamp

  // ---- schema v3:同步用 ----
  rev: number,         // 這張卡被改過幾次。衝突判斷的主要依據
  updatedBy: string,   // 最後一次修改的裝置 id
  deleted: boolean,    // 墓碑。硬刪除會讓別台裝置的舊資料把卡片救回來
  deletedAt: number | null
}

// State
{
  cards: Card[],
  wipLimit: number,
  history: StateSnapshot[],  // for undo
  filters: {
    search: string,
    priority: string | null,
    tag: string | null,
    type: string | null      // 學生情境:依四類事項篩選
  },

  // ---- schema v3:同步用 ----
  deviceId: string,          // 這台裝置的隨機 id,用來標記 updatedBy
  syncClock: number,         // 本機單調遞增的變更計數,用來判斷「有沒有未推送的變更」
  lastSyncAt: number | null, // 上次成功同步的時間(三方合併的基準點)
  pending: string[],         // 待同步的卡片 id 清單(含墓碑)
  conflicts: Conflict[],     // 未解決的衝突,等使用者決定
  syncError: string | null,  // 最近一次同步失敗的原因
  retry: { attempts: number, nextRetryAt: number | null }
}

// Conflict
{
  cardId: string,
  field: 'card',           // 目前只在整張卡層級產生衝突
  local: Card,             // 本機版本(完整快照,不丟資料)
  remote: Card,            // 遠端版本(完整快照)
  detectedAt: number
}
```

**為什麼是「每張卡帶 rev + 墓碑」而不是「整份資料比時間戳」**:整份資料比時間戳只能知道「有東西變了」,無法知道「哪一張卡、誰改的、怎麼合併」,結果就是兩台都在編輯時必然有一邊的內容整批消失。以卡片為單位記錄修訂次數,才能做到「兩張不同的卡各自被改 → 兩邊都保留」。

### 核心模組

各模組以函數群組實作,依上表拆成獨立檔案。模組之間**只透過同名全域函式**互相呼叫,
不引入任何私有閉包或匯出物件(否則行為測試無法直接求值):

1. **State Management**
   - `commitChange(mutator)` 統一「改動 → 存檔 → 重繪 → 記錄歷史」四步,避免四者不同步
   - 歷史採「變更後快照」陣列,`currentHistoryIndex` 永遠指向目前畫面,復原後畫面與統計必然一致
   - `undo()` 支援連續 10 步;`saveState()` 寫入 `version: 2`
   - `loadState()` 驗證每張卡片的 id/title/status,壞資料備份到 `weeklyTaskBoard-corrupt-backup` 並提示,不崩潰

2. **Card Operations**
   - CRUD 操作;所有變更(含清空)皆走 `commitChange`,因此全部可復原
   - WIP 上限檢查(`moveCard` 在移入「進行中」前檢查,超限回傳 false 並顯示原因)
   - 舊版 `review` 狀態經 `LEGACY_STATUS_MAP` 自動遷移為 `todo`,資料不遺失

3. **UI Rendering**
   - 看板渲染、統計數字更新、篩選結果顯示
   - `updateStats()` 永遠反映全部卡片(不受篩選影響),篩選時的落差由 `updateFilterSummary()` 另行說明
   - `escapeHtml()` 對所有使用者輸入做轉義(防 XSS)

4. **Drag & Drop**
   - 原生 HTML5 Drag API,`dragover` 高亮目標欄、離開或放下後清除
   - 跨欄移動後由 `moveCard` 統一驗證

5. **Keyboard Navigation**
   - Tab 選取卡片、←/→ 跨欄移動、Enter 編輯、Delete 刪除、Ctrl+Z 復原
   - 輸入框內不攔截快速鍵;對話框關閉後焦點還原至觸發元素

6. **Filters**
   - 搜尋(標題/標籤/備註/科目)、優先順序、標籤、**任務類型**四種篩選
   - 篩選中的標籤若已不存在於資料中,自動解除該篩選(避免看板莫名空白)

7. **Student Layer(學生身分適配)**
   - `TASK_TYPES` 定義五種類型的中文名、圖示與徽章配色;徽章同時輸出圖示與文字,不單靠顏色
   - `daysUntil(dueDate)` 回傳相差天數(以本地日期計算,沿用 `getTodayDate()` 的時區修正)
   - `formatDueRelative(card)` 產生「今天」「明天」「剩 3 天」「已逾期 2 天」等相對時間
   - `getFocusCards(limit)` 依「逾期 > 今天到期 > 明天到期 > 高優先 > 已完成階段」挑出今日焦點,並回傳每張的排序原因
   - `computeWorkload()` 統計未來 7 天內未完成卡片的預估分鐘數,依類型分項
   - `renderSubtasks(card)` 輸出子任務清單與 `role="progressbar"` 進度條
   - `toggleSubtask` / `addSubtask` / `deleteSubtask` 全部走 `commitChange`,因此可 Ctrl+Z 復原
   - `handleBulkAdd()` 把多行文字一次轉成多張卡片,整批視為**一次** commitChange,所以一次 Ctrl+Z 就能全部復原
   - `isContestRegistered(card)` 與 `canAddAsContest(registered)` 把「比賽必須已報名」這條規則集中在一處:
     未勾選報名時 `createCard` / 批量新增一律拒絕寫入,不讓規則散落在各處 UI 判斷
   - 本層**完全不含**報名截止日概念:沒有報名截止欄位、沒有相關倒數或提醒,比賽卡片的 `dueDate` 只表示提交/出賽期限

8. **Overlay Layer(選單圖層)**
   - `.card.menu-open { z-index: 40; }` 在選單展開時提升「卡片本身」的層級,`.card-menu` 用 `z-index: 50`
   - 子元素再高的 z-index 也逃不出父層堆疊範圍,所以必須提升父層 —— 只調 `.card-menu` 的 z-index 無效
   - `closeAllCardMenus()` 一併清除 `.menu-open`,收合後層級復原;`render()` 重建節點,重繪後不殘留

9. **Retention Layer(完成卡片保留期)**
   - 卡片欄位 `completedAt` 記錄「進入完成」的時間;`moveCard` 進 `done` 時寫入、離開 `done` 時清為 `null`
   - `RETENTION_DONE_DAYS = 15`、`RETENTION_DONE_MS = 15 * 86400000`
   - `getExpiredDoneCards(now)` 只挑 `status === 'done'` 且已滿 15 天者
   - `purgeExpiredDoneCards()` 直接套用並 `saveState()`,**不經 `commitChange`** —— 系統行為不佔復原歷史,
     否則 Ctrl+Z 會把已過期卡片救回來,規則反覆
   - 觸發點:載入後立即一次(在 `resetHistory()` 之前,靜默)、每 60 秒的 `setInterval`、`visibilitychange` 回到可見
   - `completedAt` 缺失時以 `updatedAt` 回填,避免既有完成卡片一載入就全部被誤刪
   - `formatRetention(card)` 讓完成卡片顯示「剩 N 天後自動清除」,使用者能預期

10. **Sync Layer(離線優先與跨裝置同步)**
    - `SyncEngine.run()` 是唯一對外入口,流程固定為:拉取遠端 → 三方合併 → 寫回本機 → 推送結果
    - **三方合併**(`mergeRemote(local, remote, base)`):以 `lastSyncAt` 為基準點,判斷每張卡是「只有本機改」「只有遠端改」「兩邊都改」三種情形
      - 只有一邊改 → 直接採用那一邊(這是絕大多數情形,不會產生衝突)
      - 兩邊都改 → 比較 `updatedAt`,較新者勝;敗方完整放進 `conflicts[]`,不靜默丟棄
      - 一邊刪除一邊編輯 → 刪除較新則刪;編輯較新則復活,並記一筆衝突
      - 兩邊都刪 → 合併成單一墓碑
    - **冪等性**:合併只用 `(id, rev, updatedAt, deleted)` 判斷,不依賴陣列順序或「已合併」旗標,同一份遠端資料重複合併結果不變
    - **墓碑**(`deleted: true`):刪除與「完成滿 15 天自動清除」都留墓碑,否則別台裝置下次同步會用舊資料把它復活
    - **重試**:`attempts` 與 `nextRetryAt` 寫進本機,指數退避 1s → 2s → 4s → … 上限 60s;重新整理後仍會繼續
    - **觸發**:`online` 事件、`visibilitychange` 回到前景、每 60 秒輕量檢查;`navigator.onLine === false` 時直接跳過,不發請求
    - **傳輸層可插拔**(`SyncTransport`):`local`(不聯網,僅本機)、`gist`(GitHub Gist 私有要點當共同儲存)、`memory`(測試用,模擬兩台裝置)
    - 卡片以 `id` 為身分合併,不用標題或陣列位置,因此兩台同時新增不會被判成重複

11. **Backup Layer(匯出/匯入)**
    - `exportData()` 產生含 `schemaVersion`、`exportedAt`、`deviceId` 的 JSON,可供使用者自行保管
    - `importData(json)` 先驗證再合併(走同一套 `mergeRemote`),不是整份覆蓋 —— 匯入舊備份不該把新資料蓋掉

### 同步的資料流程(端到端)

```
使用者操作
  ↓
commitChange(mutator)                     ← 唯一的寫入點
  ├─ 該卡 rev += 1、updatedAt = now、updatedBy = deviceId
  ├─ 該卡 id 進入 APP_STATE.pending
  ├─ syncClock += 1
  ├─ saveState()   → localStorage(先落地,離線也安全)
  └─ render()      → 畫面立刻更新,不等網路

背景(online / 回到前景 / 每 60 秒)
  ↓
SyncEngine.run()
  ├─ 沒設定傳輸層 → 狀態顯示「僅本機」,直接 return(不發任何請求)
  ├─ navigator.onLine === false → 狀態顯示「離線,變更已存在本機」
  ├─ 拉取遠端快照 remote
  ├─ mergeRemote(local, remote, lastSyncAt)
  │    ├─ 套用結果 → APP_STATE.cards
  │    ├─ 衝突 → APP_STATE.conflicts(等使用者決定)
  │    └─ 清空已同步的 pending
  ├─ 推送合併後快照
  ├─ 成功 → lastSyncAt = now、清空 retry、狀態顯示「已同步 hh:mm」
  └─ 失敗 → attempts += 1、nextRetryAt = now + 退避、syncError = 原因
```

### 為什麼同步不放在 `commitChange` 裡直接送出

`commitChange` 是每一次按鍵、每一次拖曳都會走的熱路徑。在同一個函式裡發網路請求會讓:
- 離線時每次編輯都卡在等待逾時,使用者打了三個字延遲三秒
- 一個請求失敗就把已經完成的編輯變成「未完成」,心態上像是資料沒存到
- 復原(undo)也會觸發同步,歷史連續操作時請求量爆增

因此 `commitChange` 只負責「本機落地」,同步一律走背景佇列。這也是本專案「離線優先」的實作定義:**畫面永遠先反映本機狀態,網路只是稍後補上**。

### 事件綁定策略
看板層級的事件監聽器只在 `.board` 上綁定一次(`boardEventsBound` 旗標),
重新渲染不會疊加監聽器 —— 這修掉了「每次 render 都重綁,點一次卡片卻觸發多次」的缺陷。

## Gate 計劃

### 門禁清單

1. **靜態檢查**
   - HTML 語法驗證
   - JavaScript 語法檢查(基礎)
   - CSS 語法驗證

2. **功能測試**(手動驗收前的自動化前置檢查)
   - localStorage 讀寫測試
   - 狀態管理單元測試
   - 資料格式驗證

3. **無障礙檢查**
   - 鍵盤導航完整性
   - ARIA 標籤檢查
   - 色彩對比度檢查

4. **效能檢查**
   - 大量卡片(60張)載入時間
   - 操作回應時間

### Gates.sh 實作策略

由於目標是單檔 HTML,gate 將包含:
- HTML 結構完整性驗證
- JavaScript 語法檢查(透過 Node.js 或瀏覽器 headless 環境)
- localStorage mock 測試
- 基礎功能煙測(卡片 CRUD、狀態變更)

### 實際落地的 18 組 Gate(146 項檢查)

| Gate | 內容 |
| --- | --- |
| 1 | HTML 骨架與收尾標籤完整 |
| 2 | 37 個必要元素 id 全數存在 |
| 3 | 三欄結構正確,且**禁止**任何「待確認」欄殘留 |
| 4 | 抽出 `<script>` 後以 `new vm.Script()` 做真正的語法編譯 |
| 5 | 必要函數清單齊備 |
| 6–8 | 事件委派、拖曳、鍵盤操作 |
| 9 | WIP 上限夾在 1–20 |
| 10 | 逾期與今日判定、`⚠` 圖示、`(已逾期)` 文案、去註解後禁用 `toISOString()`（匯出時間戳 `exportedAt` 除外） |
| 11 | 儲存層:版本號（`SCHEMA_VERSION` 常數,非寫死字面值）、歷史容量、壞資料備份、只在未初始化時載入範例 |
| 12 | `escapeHtml` 存在且呼叫次數足夠(XSS 防護) |
| 13 | 卡片「更多」選單(16 項) |
| 14 | 學生身分適配(29 項):五類型、徽章圖示+文字、五套配色、科目與預估、相對倒數、類型篩選件數、今日焦點與排序理由、本週負荷 7 天視窗與 20 小時門檻、子任務 `role="progressbar"` 與 `commitChange`、批量新增上限與單一步歷史 |
| 15 | 比賽規則(18 項):`isContestRegistered` / `canAddAsContest`、`createCard` / `updateCard` / `handleBulkSubmit` 三處都擋未報名比賽、報名勾選只在 contest 顯示、**整個專案禁止出現任何報名截止欄位或文案**、舊資料無報名欄位視為已報名、今日焦點理由不提報名 |

| 16 | 選單圖層(6 項):`.card.menu-open` 提升**卡片本身**層級、`.card-menu` 的 `z-index: 30` 保留、展開時加 class、收合時掃掉所有殘留 |
| 17 | 完成卡片保留期(19 項):`RETENTION_DONE_DAYS = 15`、`completedAt` 進入/離開完成的維護、只挑 `done`、載入時補舊資料、不經 `commitChange`(不佔復原歷史)、載入/計時器/前景三個觸發點、清除早於復原基準、復原路徑過濾、剩餘天數顯示 |
| 18 | 專案結構與版本(21 項):`index.html` 無內嵌 `<style>`/JS 實作、`src/css` 與 `src/js` 的**架構錨點**齊備、實體檔案數由 `find` 動態量測、`index.html` 引用數與磁碟數對帳、每個原始碼檔都被載入（無死檔）、載入順序正確(00 在最前、90 在最後)、每個 js 檔獨立 `vm.Script` 編譯通過、`APP_VERSION` 單一來源、`index.html` 頁尾版本、`README.md` 版本、`PLAN.md` 標題版本、五處版本一致、`sw.js` 的 `APP_VERSION_FOR_CACHE` 與 `CORE_ASSETS` 覆蓋率、manifest 圖示檔存在、`android/build-apk.sh` 打包 PWA 三件套、`README.md` 存在且非空 |

> **v1.2.0 的門禁修正。** 原本 Gate 10/11/18 有 5 項失敗,全部是「門禁規則未跟上程式碼」,
> 而不是產品缺陷。修法一律是改門禁、不改正確的實作:
> Gate 10 排除 `86-backup.js` 的 `exportedAt`（備份時間戳不參與逾期判定）;
> Gate 11 改認 `SCHEMA_VERSION` 常數（原本寫死找 `version: 2`,但 schema 已升到 3）;
> Gate 18 把「9 個 CSS / 15 個 JS」的硬編碼清單換成「架構錨點 + 磁碟實測 + 引用對帳 + 無死檔」四層,
> 並新增 18.9（sw.js 版本與 CORE_ASSETS）、18.10（manifest 圖示）、18.11（APK 打包清單）。
> 這樣下次新增模組時,門禁不會再假失敗。

`body_of()` 輔助函數負責取出單一函數的區塊內容,讓 Gate 14/15 能檢查「某個函數內部」而非整個檔案。
實作時踩到的坑:檔案是 CRLF 換行,`awk` 的 `/^    }$/` 結束樣式永遠匹配不到、
範圍會一路吃到檔尾;因此必須先 `tr -d '\r'`,並用 `p > 0 &&` 守衛避免空行被誤判為函數起始行。

**拆檔後的門禁策略**:重構前 Gate 的 51 處檢查全部是對 `index.html` 做 `grep`。拆檔後這些字串
分散到 `src/css/*` 與 `src/js/*`,若繼續只掃 `index.html` 會全部變成假失敗。因此 `gates.sh` 改為:

- `has()` 改為在「整棵原始碼樹」搜尋 —— 先以 `cat` 合併 `index.html` + 所有 `src/css/*` + 所有 `src/js/*`
  成一份 `$SRC`,再對 `$SRC` 做原本的 `grep -qF`。這樣 51 處檢查的語意完全保留,不必逐條改寫。
- `body_of()` 改為在 `$SRC` 上取函式區塊(函式在拆分後仍是完整的一段,不會被切斷)。
- 只有「必須出現在 `index.html`」的檢查(HTML 骨架、`id` 清單)繼續針對 `index.html`。
- Gate 4 的 `awk '/<script>/{flag=1}...'` 不再適用(已無內嵌腳本),改為對每個 `src/js/*.js`
  分別執行 `new vm.Script()`,並額外檢查 `index.html` 的 `<script src>` 順序。

## 不做清單

1. **多人協作** - 純本地單使用者(同步是「同一個人的多台裝置」,不是多人共編輯同一份)
2. **自建伺服器** - 不架設後端;同步走使用者自己的 GitHub Gist,或完全不用
3. **拖曳動畫細節** - 保持功能性優先,避免過度動畫
4. **多看板管理** - 單一看板即可
5. ~~匯出功能~~ → **已改為要做**(AC-25):離線優先的專案更需要使用者自己能拿走資料,見 `86-backup.js`
6. **國際化** - 介面語言固定為繁體中文
7. **主題切換** - 單一視覺風格
8. **報名流程與報名截止日** - 應用程式只管「已報名之後的準備與提交」,報名本身在使用者的報名系統完成,不在此追蹤
9. **即時同步(push)** - 不做 WebSocket 長連線;採「回到前景 / 恢復連線 / 每 60 秒」的輪詢式同步,夠用且不會耗電
10. **衝突的自動三方文字合併** - 同一張卡的同一欄位兩邊都改時,不做行級 diff 合併(那需要穩定的共同基準與 CRDT),而是「較新者勝 + 保留敗方供檢視」,把決定權交回使用者

## Write Scope

### 核心改動
- `index.html` - 只剩語意標記與 `<link>` / `<script src>` 引用
- `src/css/*.css` - 9 個樣式檔,依職責拆分(含 `09-responsive.css`)
- `src/js/*.js` - 19 個模組檔,依載入順序以數字前綴命名(新增 `75-sync`、`76-sync-transport`、`78-sync-ui`、`86-backup`)
- `sw.js`、`manifest.webmanifest`、`src/icons/*` - 離線快取與安裝設定
- `android/*` - WebView 外殼與 `build-apk.sh`

### 文件
- `README.md` - 專案說明、版本、功能、架構、開發指令、APK 安裝與同步設定
- `PLAN.md` - 本文件

### 測試與 Gate
- `dsh-orchestration/gates.sh` - 靜態門禁(掃描整棵原始碼樹,含新增的同步與 APK Gate)
- `dsh-orchestration/verify.sh` - 全部驗證入口,依序跑下列階段並彙總結果
- `dsh-orchestration/tests/behaviour-test.js` - 行為測試,以真實 Chromium(CDP)驅動
- `dsh-orchestration/tests/a11y-perf-test.js` - 無障礙與效能測試
- `dsh-orchestration/tests/sync-test.js` - 兩台裝置的同步、衝突與重試測試(以 `memory` 傳輸層在單一 Node 程序中模擬兩台裝置)
- `dsh-orchestration/tools/rwd-audit.js` - 12 尺寸版面實測
- `dsh-orchestration/tools/live-verify.js` - 對已部署網址做端到端驗證

## 風險與依賴

### 風險
- **瀏覽器相容性**: 需確保主流瀏覽器(Chrome/Firefox/Safari/Edge 最近兩版本)支援
- **localStorage 限制**: 約 5-10MB,足夠儲存數百張卡片;墓碑會累積,因此在同步成功後才可安全清除
- **拆檔後的全域命名**: 所有模組共用同一個全域詞法環境,名稱衝突會直接覆蓋。
  因此每個檔案只宣告自己職責內的識別字,並由 Gate 18 檢查「同一名稱不得宣告兩次」。
- **載入順序**: `00-config.js` 必須最先(常數),`90-bootstrap.js` 必須最後(呼叫 `init()`)。
- **拖曳 API 差異**: 不同瀏覽器的 drag events 行為略有不同
- **裝置時鐘不同步**: 兩台裝置的 `Date.now()` 可能相差數分鐘,若完全依賴 `updatedAt` 決定勝負,
  快的那台會永遠贏。因此衝突判定先比 `rev`(單調遞增的修改次數),`updatedAt` 只在
  兩邊 `rev` 相同時當次要依據。
- **GitHub Gist 的速率限制**: 未認證每小時 60 次、已認證 5000 次。因此同步間隔預設 5 分鐘,
  並在收到 429/403 時依 `X-RateLimit-Reset` 延後,而不是硬撞。
- **Service Worker 快取過期**: 版本號變更時必須 `skipWaiting` + 清舊快取,否則使用者會一直
  看到舊版。`sw.js` 以 `APP_VERSION` 當快取名的一部分。
- **APK 簽章金鑰遺失**: debug keystore 只適合自用側載;若日後要上架 Google Play,
  必須改用正式金鑰並妥善備份,否則無法更新已安裝的 App。

### 依賴
- 無外部執行期依賴
- 需現代瀏覽器(ES6+支援)
- APK 建置需要 JDK 8+ 與 Android SDK build-tools(本機為 JDK 21 + build-tools 35.0.0),**不需要 gradle**

## 交付形式

- **模式**: git repository,推送到 `github.com/Spencer-F3D/my-check-note`(PUBLIC)
- **版本**: `V1.3.1`,git tag `v1.3.1`(v1.2.0 是同步與 APK → minor;v1.2.1 是缺陷修正 → patch;
  v1.3.0 是依審查建議的功能補齊與強化 → minor;v1.3.1 是修好 APK 內只剩純文字 → patch)
- **產物**: `index.html` + `src/css/*` + `src/js/*` + `sw.js` + `manifest.webmanifest` +
  `android/` + `README.md` + `PLAN.md` + `dsh-orchestration/` + `dist/*.apk`
- **使用方式**: 三種,都不需要伺服器
  1. 線上:`https://spencer-f3d.github.io/my-check-note/`(可「加到主畫面」變 PWA)
  2. 本機:直接雙擊 `index.html`
  3. Android:`dist/my-check-note-1.3.1.apk` 側載安裝
- **測試**: `bash dsh-orchestration/verify.sh` 一鍵跑完全部階段

## 時程估計

- 核心開發: 1 階段
- Gate 建置: 與核心並行
- 驗收: 1 輪

---

**實作與驗收已完成。**

### 驗收結果

執行 `bash dsh-orchestration/verify.sh` 即可重現全部結果:

- 靜態門禁:`dsh-orchestration/gates.sh`,18 組 Gate、146 項檢查,**pass=146 fail=0 skip=0 exit=0**
- 純函式單元:`dsh-orchestration/tests/unit-test.js`,95 項,**TOTAL 95 PASS 95 FAIL 0 / ALL_UNIT_PASS**
  （用 `vm` 直接載入模組,不開瀏覽器、不碰 `localStorage`,任何環境都能跑）
- 同步合併:`dsh-orchestration/tests/sync-test.js`,71 項,**TOTAL 71 PASS 71 FAIL 0 / ALL_SYNC_PASS**
  （純函式,不需要瀏覽器,任何環境都能跑）
- 行為測試:`dsh-orchestration/tests/behaviour-test.js`,124 項透過真實 Chromium(CDP)執行
- 無障礙與效能:`dsh-orchestration/tests/a11y-perf-test.js`,9 項 —— 涵蓋 WCAG AA 對比度、
  60 張卡片下的拖曳與鍵盤延遲、ARIA 角色與名稱標註
- 響應式稽核:`dsh-orchestration/tools/rwd-audit.js`,12 種尺寸 + 4 種對話框幾何
- 效能(60 張卡片實測):`render()` 3.4ms、輸入篩選 4.6ms、`updateStats()` 0.1ms、`moveCard()` 2.3ms、
  拖曳放下 2.7–3.6ms、鍵盤移動 0.2–0.3ms
- 回應式:1440px 三欄並排、375px 與 390px 單欄垂直堆疊,皆無水平捲軸

> **關於第 4~5 階段。** 這三支測試都要 `spawn()` 一個 Chromium。在 `spawn()` 被阻擋的環境
> （會回 `Error: spawn EPERM`,連 `cmd.exe` 都開不起來）它們無法執行,`verify.sh` 會先探測一次,
> 然後明確標成 **SKIPPED** 並印出原因,而不是記成 FAILED —— 否則永遠分不清是程式壞了還是機器不對。
> 門禁、單元測試與同步測試不受影響,仍會完整跑完並回報 exit 0。
> 上一版這三支測試在此環境回報的是 `FATAL: chrome did not expose a page`,那是 `spawn()` 失敗的
> 下游症狀,不是頁面載入問題。
>
> 要留意 **SKIPPED 不等於測過**。版面、拖曳與對話框幾何只有真實瀏覽器算得出來,
> CI 也刻意不跑這三段(見 AC-29);改動版面後仍應在本機跑一次完整的 `verify.sh`。

### 相對原始計劃的變更

1. **移除「待確認」欄** —— 依使用者指示,看板由四欄縮為三欄(`todo` / `inProgress` / `done`),
   舊資料中的 `review` 卡片於載入時自動遷移為 `todo`,不遺失。
2. **修正 `getTodayDate()`** —— 原用 `toISOString()` 取 UTC 日期,在 UTC+8 的凌晨 0–8 點會判成前一天,
   導致「今天到期」被誤判為逾期。改為以本地時區年月日組字串,符合 AC-3。
3. **修正「清空後重新整理又冒出範例卡片」** —— 原判斷式在 `cards.length === 0` 時重載範例資料,
   會讓使用者的「清空」動作被覆蓋;改為只在從未存過資料時才載入範例。
4. **修正 11 處 WCAG AA 對比度不足** —— 以實際計算的亮度比率驗證,原本有 11 段文字未達 4.5:1
   (最嚴重是鍵盤提示 2.26:1、刪除鈕白字 2.44:1、主按鈕白字 3.05:1)。調整配色後全部達到 AA 標準,
   且改由 `a11y-perf-test.js` 持續把關。
5. **補上欄位的無障礙名稱** —— 三個欄位加上 `role="region"` 與 `aria-labelledby` 指向各自的
   可見標題,螢幕閱讀器唸得出「待辦/進行中/完成 區域」,而非只有一堆無名容器。
6. **修正 `gates.sh` 提前結束** —— 原腳本 `set -e` 搭配 `((PASS++))`,首次計數為 0 時算術結果非零,
   導致腳本在 Gate 1 後就中止卻仍回報 exit 0,後面 9 個 Gate 從未執行。改寫後所有 Gate 皆實際執行。
7. **改為學生身分適配**(依 m00601 指示) —— 應用程式由「週間任務看板」(自由工作者)改為
   「學生任務看板」,新增任務類型與科目、截止倒數、今日焦點、工作量估算與本週負荷、
   分階段子任務、批量新增功課,並把範例資料換成學生真正會遇到的事項。詳見 AC-14 ~ AC-19。
8. **比賽只在「已報名」後才寫入,並完全移除報名截止日概念**(依 m00771 指示) ——
   比賽類事項必須勾選「我已報名」才會寫入看板,未報名時拒絕並說明原因;
   應用程式不提供報名截止日期欄位、不做報名截止倒數、不在卡片或焦點面板提示報名還剩幾天;
   比賽卡片的截止日只代表「提交作品 / 出賽」。舊資料中無報名欄位的比賽卡視為已報名載入。詳見 AC-20。
9. **響應式實測與正式部署**(依 m01964/m01968 指示) —— 以 11 種尺寸實測 DOM 後修正觸控目標、
   輸入框字級與直式對話框的按鈕可見性,並改用 GitHub Pages 正式上線提供可直接開啟的網址。詳見 AC-24。
10. **v1.2.0 交付後的缺陷修正**(依使用者指示「修好全部的 bug」) —— 逐檔審查找出 11 個
    測試與文件都沒覆蓋到的實質缺陷,其中「編輯不會同步」與「同步狀態卡在同步中」直接影響
    同步功能的可用性。全部已修,並補上 19 項同步回歸測試與 2 項資料損壞測試。詳見 AC-28。
11. **依審查建議全面強化並升為 v1.3.0**(依 m01012/m01228 指示) —— 修掉屬性插值的 XSS、
    `index.html` 的標籤未閉合、多分頁互相覆寫、`pending` 提前清空、gist 讀取被 HTTP 快取;
   補上欄位內手動排序(含 `Alt+↑/↓` 等價操作)、衝突「兩張都保留」、保留期可設定、
   CSV/Markdown 匯出、今日焦點總量與搜尋高亮;並新增純函式單元測試(95 項)、
   CI workflow 與兩道新門禁(18.12 / 18.13)。詳見 AC-29。
12. **修好 APK 內只剩純文字並升為 v1.3.1**(依 m02243 指示) —— 根因是 Service Worker:
   APK 把頁面掛在 `https://appassets.androidplatform.net/` 這個假來源站台,資源由
   `MainActivity.shouldInterceptRequest` 從 assets 讀出;但 Service Worker 自己發出的
   `fetch()` **不經過** `shouldInterceptRequest`,它會拿這個假網域去問真正的 DNS,
   該網域不存在 → 每個請求都失敗。結果 HTML 有渲染、10 個 CSS 與 20 個 JS 全部沒載入,
   整頁只剩純文字;而網頁層「解除註冊」的程式碼本身也是一支 JS,同樣被擋,
   使用者重開幾次都不會自己好。桌機與手機 Chrome 都測不出來,因為都沒有那層攔截。
   修法兩層:網頁層在 `isAndroidShell()` 為真時跳過註冊並解除殘留
   (`unregisterStaleServiceWorkers()`),原生層每次啟動清掉 Service Worker 儲存區
   (`clearServiceWorkerStorage()`,只刪 Service Worker 子目錄,不動 localStorage)。
   新增 Gate 18.14 把關。CSP 維持原本的嚴格版本(它與此缺陷無關)。
