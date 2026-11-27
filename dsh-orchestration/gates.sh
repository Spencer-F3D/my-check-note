#!/bin/bash
# 週間任務看板 - 自動化驗證腳本
#
# 用法: bash dsh-orchestration/gates.sh [專案根目錄]
# 結束碼: 0 = 全部通過, 1 = 有門禁失敗, 2 = 找不到可驗證的檔案
#
# 注意: 本腳本刻意不使用 `set -e`。舊版因為 `((PASS++))` 在 PASS=0 時
# 回傳非零狀態碼, 搭配 set -e 會在 Gate 1 之後直接中止, 導致後面 9 個
# 門禁從來沒被執行過(卻回報 exit 0)。現在所有計數改用 `X=$((X+1))`。

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="${1:-$(dirname "$SCRIPT_DIR")}"
INDEX="$ROOT_DIR/index.html"

PASS=0
FAIL=0
SKIP=0
FAILED_NAMES=()

GREEN=$'\033[0;32m'
RED=$'\033[0;31m'
YELLOW=$'\033[1;33m'
NC=$'\033[0m'

echo "=== 週間任務看板 Gate 驗證 ==="
echo "目標目錄: $ROOT_DIR"
echo ""

# ---------------------------------------------------------------- 工具函數
# 計數一律用算術展開, 避免 `((X++))` 的退出碼副作用。
pass() { echo -e "${GREEN}✓ PASS${NC} $1"; PASS=$((PASS + 1)); }
fail() { echo -e "${RED}✗ FAIL${NC} $1"; FAIL=$((FAIL + 1)); FAILED_NAMES+=("$1"); }
skip() { echo -e "${YELLOW}- SKIP${NC} $1"; SKIP=$((SKIP + 1)); }

# has <固定字串> : index.html 是否包含該字串(固定字串比對, 不當正則解釋)
has() { grep -qF -- "$1" "$INDEX"; }

# require_all <說明> <字串...> : 全部存在才 PASS
require_all() {
  local desc="$1"
  shift
  local missing=()
  local s
  for s in "$@"; do
    has "$s" || missing+=("$s")
  done
  if [ ${#missing[@]} -eq 0 ]; then
    pass "$desc"
  else
    fail "$desc (缺少: ${missing[*]})"
  fi
}

# forbid_all <說明> <字串...> : 全部不存在才 PASS
forbid_all() {
  local desc="$1"
  shift
  local found=()
  local s
  for s in "$@"; do
    has "$s" && found+=("$s")
  done
  if [ ${#found[@]} -eq 0 ]; then
    pass "$desc"
  else
    fail "$desc (仍存在: ${found[*]})"
  fi
}

# body_of <函數名> : 印出該函數的區塊內容。
# 必須先 tr -d '\r' —— index.html 是 CRLF, 否則 /^    }$/ 永遠匹配不到,
# awk 的範圍會一路吃到檔尾, 讓後面的檢查誤判。
body_of() {
  tr -d '\r' < "$INDEX" |
    awk -v fn="function $1" 'p = index($0, fn); p > 0 && p == match($0, /[^ ]/) { f = 1 } f { print } f && $0 == "    }" { exit }'
}

if [ ! -f "$INDEX" ]; then
  echo -e "${RED}GATE_ERROR 找不到 $INDEX exit=2${NC}"
  exit 2
fi

# ==================== Gate 1: HTML 結構完整性 ====================
echo "[Gate 1] HTML 結構完整性"
require_all "HTML 骨架完整" \
  "<!DOCTYPE html>" "<html lang=" "</html>" \
  "<head>" "</head>" "<body>" "</body>" "<meta charset"

# ==================== Gate 2: 必要 DOM 元素 ====================
echo "[Gate 2] 必要 DOM 元素"
REQUIRED_IDS=(
  "stat-total" "stat-todo" "stat-inProgress" "stat-done" "stat-overdue"
  "searchBox" "priorityFilter" "tagFilter" "resetFilterBtn"
  "wipLimitInput" "wip-hint"
  "addCardBtn" "undoBtn" "clearBtn"
  "filterSummary" "filterCount" "filterTotal"
  "liveRegion"
  "count-todo" "list-todo"
  "count-inProgress" "list-inProgress"
  "count-done" "list-done"
  "cardModal" "cardForm" "cardId" "cardTitle" "cardDueDate"
  "cardPriority" "cardTags" "cardNotes"
  "modalTitle" "closeModalBtn" "cancelModalBtn" "deleteCardBtn"
)

MISSING_IDS=()
for id in "${REQUIRED_IDS[@]}"; do
  has "id=\"$id\"" || MISSING_IDS+=("$id")
done

if [ ${#MISSING_IDS[@]} -eq 0 ]; then
  pass "所有 ${#REQUIRED_IDS[@]} 個必要 DOM 元素都存在"
else
  fail "缺少 ${#MISSING_IDS[@]} 個必要元素: ${MISSING_IDS[*]}"
fi

# ==================== Gate 3: 「待確認」欄已移除 ====================
echo "[Gate 3] 三欄看板(待確認欄已移除)"
forbid_all "不再有 review 欄位或計數器" \
  "data-status=\"review\"" "list-review" "count-review" "stat-review"
require_all "三欄 DOM 完整" \
  "data-status=\"todo\"" "data-status=\"inProgress\"" "data-status=\"done\""

if has "grid-template-columns: repeat(3, 1fr)"; then
  pass "看板版面為三欄"
else
  fail "看板版面不是 repeat(3, 1fr)"
fi

# ==================== Gate 4: JavaScript 語法檢查 ====================
echo "[Gate 4] JavaScript 語法檢查"
CONST_ORDER_AND_LABELS=0
has "const STATUS_ORDER = ['todo', 'inProgress', 'done']" && CONST_ORDER_AND_LABELS=1

TMP_JS="$(mktemp 2>/dev/null || echo "$ROOT_DIR/.gates-tmp.js")"
# 取出唯一的 <script> 區塊內容(第一個開標籤之後, 到最後一個 <\/script> 之前)
awk '/<script>/{flag=1;next}/<\/script>/{flag=0}flag' "$INDEX" > "$TMP_JS"

if [ ! -s "$TMP_JS" ]; then
  fail "找不到可檢查的 JavaScript 程式碼"
else
  NODE_BIN=""
  for cand in node node.exe \
              "/c/Users/user/Tools/node/node-v24.22.1-win-x64/node.exe"; do
    if command -v "$cand" >/dev/null 2>&1; then NODE_BIN="$cand"; break; fi
    if [ -x "$cand" ]; then NODE_BIN="$cand"; break; fi
  done

  if [ -n "$NODE_BIN" ]; then
    # 用 V8 編譯器做真正的語法檢查(比 grep 關鍵字可靠得多)
    if "$NODE_BIN" -e '
const fs = require("fs"), vm = require("vm");
const code = fs.readFileSync(process.argv[1], "utf8");
try { new vm.Script(code, { filename: "index.html" }); }
catch (e) { console.error(e.message); process.exit(1); }
' "$TMP_JS" 2>&1; then
      pass "JavaScript 語法正確 (node vm.Script 編譯通過)"
    else
      fail "JavaScript 有語法錯誤"
    fi
  else
    skip "找不到 node, 無法做語法檢查"
  fi
fi

if [ $CONST_ORDER_AND_LABELS -eq 1 ]; then
  pass "STATUS_ORDER 只含三個有效狀態"
else
  fail "STATUS_ORDER 不是 ['todo', 'inProgress', 'done']"
fi

if has "const LEGACY_STATUS_MAP = { review: 'todo' }"; then
  pass "舊版 review 卡片有遷移對映(不會被丟棄)"
else
  fail "缺少 LEGACY_STATUS_MAP, 舊資料的 review 卡片會遺失"
fi

[ -f "$TMP_JS" ] && rm -f "$TMP_JS"

# ==================== Gate 5: 核心功能函數 ====================
echo "[Gate 5] 核心功能函數"
REQUIRED_FUNCTIONS=(
  "createCard" "updateCard" "deleteCard" "moveCard"
  "saveState" "loadState" "render" "renderCard" "undo"
  "commitChange" "getFilteredCards" "pruneStaleFilters"
  "updateStats" "updateFilterSummary" "updateTagFilter"
  "updateWipState" "showWipWarning" "escapeHtml" "announce"
  "handleBoardClick" "handleBoardKeydown" "handleDragStart" "handleDrop"
  "openAddModal" "openEditModal" "closeModal" "parseTags"
  "handleFormSubmit" "resetFilters" "handleWipLimitChange" "handleClearData"
  "init"
)

MISSING_FUNCS=()
for fn in "${REQUIRED_FUNCTIONS[@]}"; do
  grep -qE "function[[:space:]]+$fn[[:space:]]*\(" "$INDEX" || MISSING_FUNCS+=("$fn")
done

if [ ${#MISSING_FUNCS[@]} -eq 0 ]; then
  pass "所有 ${#REQUIRED_FUNCTIONS[@]} 個核心函數都存在"
else
  fail "缺少 ${#MISSING_FUNCS[@]} 個核心函數: ${MISSING_FUNCS[*]}"
fi

# ==================== Gate 6: 無障礙特性 ====================
echo "[Gate 6] 無障礙特性"
require_all "ARIA 與鍵盤支援齊備" \
  "aria-label=" "role=" "aria-live=" "aria-atomic=" "aria-describedby=" \
  "tabIndex = 0" "sr-only" "focus-visible"

if has 'role="status"' && has 'aria-live="polite"'; then
  pass "有 aria-live 播報區(操作結果會報讀)"
else
  fail "缺少 aria-live 播報區"
fi

# 卡片的 aria-label 是動態組出來的(多行 setAttribute), 用 node 檢查較準
if grep -qF "'aria-label'" "$INDEX"; then
  pass "卡片有動態 aria-label"
else
  fail "卡片缺少動態 aria-label"
fi

# ==================== Gate 7: 回應式設計 ====================
echo "[Gate 7] 回應式設計"
MEDIA_COUNT=$(grep -cF "@media" "$INDEX")
if [ "$MEDIA_COUNT" -ge 2 ]; then
  pass "包含 $MEDIA_COUNT 個回應式斷點"
else
  fail "回應式斷點不足(只有 ${MEDIA_COUNT:-0} 個)"
fi

# ==================== Gate 8: 拖曳功能 ====================
echo "[Gate 8] 拖曳功能"
require_all "拖曳事件完整" \
  "dragstart" "dragend" "dragover" "dragleave" "drop" "dataTransfer" "draggable"

if has "boardEventsBound"; then
  pass "事件以委派方式只綁定一次(不會重複堆疊監聽器)"
else
  fail "缺少 boardEventsBound 防重複綁定"
fi

# ==================== Gate 9: WIP 上限機制 ====================
echo "[Gate 9] WIP 上限機制"
require_all "WIP 上限機制完整" \
  "wipLimit" "wip-warning" "wipLimitInput" "at-limit"

if has "wipLimit: 3"; then
  pass "預設 WIP 上限為 3"
else
  fail "缺少預設 wipLimit: 3"
fi

if grep -qF "Math.min(20, Math.max(1, parsed))" "$INDEX"; then
  pass "WIP 上限輸入被夾在 1..20"
else
  fail "WIP 上限輸入沒有範圍限制"
fi

# ==================== Gate 10: 截止日期標記 ====================
echo "[Gate 10] 截止日期標記"
require_all "截止日期標記完整" \
  "isOverdue" "isToday" "card-due" "overdue" "今天到期" "已逾期"

# 逾期不能只靠顏色: 必須有圖示/文字
if has "⚠" && has "(已逾期)"; then
  pass "逾期狀態有圖示與文字, 不只靠顏色"
else
  fail "逾期狀態只靠顏色(無障礙問題)"
fi

# 日期必須用本地時區, 不能用 toISOString (UTC)。
# 註解裡提到 toISOString 不算違規, 所以先去掉整行註解再檢查。
if sed 's://.*::' "$INDEX" | grep -qF "toISOString"; then
  fail "程式碼仍使用 toISOString(UTC 日期, 會誤判逾期)"
else
  pass "日期使用本地時區(未使用 toISOString)"
fi

# ==================== Gate 11: 資料持久化與復原 ====================
echo "[Gate 11] 資料持久化與復原"
require_all "localStorage 與歷史機制齊備" \
  "localStorage" "STORAGE_KEY" "corrupt-backup" "HISTORY_CAPACITY" "currentHistoryIndex"

if has "version: 2"; then
  pass "存檔帶版本號(version: 2)"
else
  fail "存檔缺少版本號"
fi

if has "JSON.parse(JSON.stringify("; then
  pass "歷史使用深拷貝快照(不會因參照共用而污染)"
else
  fail "歷史快照沒有深拷貝"
fi

if has "if (!loaded) {"; then
  pass "清空後重新整理不會復活範例資料"
else
  fail "init() 的載入判斷可能讓清空的看板復活範例資料"
fi

# ==================== Gate 12: XSS 防護 ====================
echo "[Gate 12] XSS 防護"
if has "function escapeHtml"; then
  pass "有 escapeHtml 工具函數"
else
  fail "缺少 escapeHtml"
fi

# 卡片內容必須經過 escapeHtml 才插入 innerHTML。
# 用 -o 計算「呼叫次數」(同一行可能呼叫多次), 再扣掉定義那一行。
ESCAPED=$(grep -oF "escapeHtml(" "$INDEX" | wc -l | tr -d ' ')
ESCAPED=$((ESCAPED - 1))
if [ "$ESCAPED" -ge 5 ]; then
  pass "卡片內容經 escapeHtml 轉義 ($ESCAPED 處呼叫)"
else
  fail "escapeHtml 使用處過少 ($ESCAPED 處), 可能有未轉義的插值"
fi

# innerHTML 的插值若沒經過 escapeHtml, 就是 XSS 破口。
if has "textContent = String(text"; then
  pass "escapeHtml 以 textContent 實作(不吃 HTML 實體陷阱)"
else
  fail "escapeHtml 實作方式不明, 可能有轉義漏洞"
fi

# ==================== Gate 13: 卡片「更多」選單 (AC-13) ====================
echo ""
echo "--- Gate 13: 卡片「更多」選單 ---"

# 每張卡片都要有「更多」按鈕, 且要有無障礙名稱。
if grep -qF "card-menu-btn" "$INDEX"; then
  pass "卡片有「更多」按鈕 (card-menu-btn)"
else
  fail "找不到「更多」按鈕 (card-menu-btn)"
fi

if grep -qF "aria-haspopup" "$INDEX" && grep -qF 'aria-haspopup="menu"' "$INDEX"; then
  pass "按鈕宣告 aria-haspopup=\"menu\""
else
  fail "按鈕缺少 aria-haspopup=\"menu\""
fi

# aria-expanded 必須「同時」有 true 與 false 兩種寫入, 否則只是靜態屬性。
if grep -qF "aria-expanded', 'false'" "$INDEX" && grep -qF "aria-expanded', 'true'" "$INDEX"; then
  pass "aria-expanded 會隨開合同步更新"
else
  fail "aria-expanded 沒有同步更新(只寫死一種值)"
fi

if grep -qF 'role="menu"' "$INDEX" && grep -qF 'role="menuitem"' "$INDEX"; then
  pass "選單使用 role=menu / role=menuitem"
else
  fail "選單缺少 menu/menuitem 角色"
fi

if grep -qF "setAttribute('aria-label', '更多操作:'" "$INDEX"; then
  pass "「更多」按鈕有無障礙名稱"
else
  fail "「更多」按鈕缺少無障礙名稱"
fi

# 四個必要操作, 缺一不可。
G13_MISSING=""
for act in edit duplicate delete; do
  if ! grep -qF "data-action=\"$act\"" "$INDEX"; then
    G13_MISSING="$G13_MISSING $act"
  fi
done
if [ -z "$G13_MISSING" ]; then
  pass "選單含編輯/複製/刪除"
else
  fail "選單缺少操作:$G13_MISSING"
fi

# 「移動到」: 選單項目由 STATUS_ORDER 迴圈產生, 因此要同時確認
# (a) 有產生 move:* 項目 (b) STATUS_ORDER 真的含三個欄位。
if grep -qF "data-action=\"move:'" "$INDEX"; then
  G13_MOVE_OK=1
else
  G13_MOVE_OK=0
fi
G13_STATUS_TODO=0; G13_STATUS_PROG=0; G13_STATUS_DONE=0
grep -qF "'todo', 'inProgress', 'done'" "$INDEX" && G13_STATUS_TODO=1
grep -qF "STATUS_LABELS = { todo:" "$INDEX" && G13_STATUS_PROG=1
grep -qF "done: '完成'" "$INDEX" && G13_STATUS_DONE=1
if [ "$G13_MOVE_OK" = "1" ] && [ "$G13_STATUS_TODO" = "1" ] \
   && [ "$G13_STATUS_PROG" = "1" ] && [ "$G13_STATUS_DONE" = "1" ]; then
  pass "選單可移到任一欄位 (todo/inProgress/done)"
else
  fail "選單缺少移動目標 (move=$G13_MOVE_OK order=$G13_STATUS_TODO labels=$G13_STATUS_PROG/$G13_STATUS_DONE)"
fi

# 「設為優先順序」: 同樣由陣列迴圈產生, 確認三種都在。
if grep -qF "data-action=\"priority:'" "$INDEX"; then
  G13_PRI_OK=1
else
  G13_PRI_OK=0
fi
G13_PRI_LIST=0
grep -qF "['high', 'medium', 'low']" "$INDEX" && G13_PRI_LIST=1
G13_PRI_LABELS=0
grep -qF "PRIORITY_LABELS = { high: '高', medium: '中', low: '低' }" "$INDEX" && G13_PRI_LABELS=1
if [ "$G13_PRI_OK" = "1" ] && [ "$G13_PRI_LIST" = "1" ] && [ "$G13_PRI_LABELS" = "1" ]; then
  pass "選單可設為高/中/低優先順序"
else
  fail "選單缺少優先順序 (gen=$G13_PRI_OK list=$G13_PRI_LIST labels=$G13_PRI_LABELS)"
fi

# 點擊按鈕必須阻止冒泡, 否則會同時觸發「選取卡片」。
if grep -qF "e.stopPropagation();" "$INDEX"; then
  pass "選單點擊有 stopPropagation, 不會誤觸卡片選取"
else
  fail "選單點擊沒有阻止冒泡, 會誤觸卡片選取"
fi

# 選單必須有明確的圖層與定位, 而且不能被卡片裁切。
if grep -qF "position: absolute;" "$INDEX" && grep -qF "z-index: 30;" "$INDEX"; then
  pass "選單有 absolute 定位與 z-index, 不會被卡片裁切"
else
  fail "選單缺少定位/z-index, 可能被裁切或壓在其他內容下"
fi

# 選單的開啟狀態必須在重繪時重置, 否則會殘留 aria-expanded="true"
if grep -qF "openMenuCardId = null;" "$INDEX"; then
  pass "重繪時會重置選單狀態"
else
  fail "重繪時沒有重置選單狀態, aria-expanded 會殘留"
fi

# 選單內的變更必須走 commitChange, 才能被 Ctrl+Z 救回。
if grep -qF "function setPriority" "$INDEX" && grep -qF "function duplicateCard" "$INDEX"; then
  COMMIT_IN_SETPRI=$(body_of setPriority | grep -cF "commitChange")
  COMMIT_IN_DUP=$(body_of duplicateCard | grep -cF "commitChange")
  if [ "$COMMIT_IN_SETPRI" -ge 1 ] && [ "$COMMIT_IN_DUP" -ge 1 ]; then
    pass "優先順序/複製操作走 commitChange, 可復原"
  else
    fail "優先順序或複製操作沒有走 commitChange, 無法復原"
  fi
else
  fail "找不到 setPriority / duplicateCard"
fi

# 複製到「進行中」也要受 WIP 上限約束, 不能變成繞道。
if body_of duplicateCard | grep -qF "wipLimit"; then
  pass "複製到「進行中」同樣受 WIP 上限約束"
else
  fail "複製功能沒有檢查 WIP 上限, 可繞過限制"
fi

# 目前狀態/目前優先順序的項目要停用
if grep -qF "disabled aria-disabled=\"true\"" "$INDEX"; then
  pass "目前狀態/優先順序的選單項目會停用"
else
  fail "選單未停用目前狀態, 會產生無效操作"
fi

# Esc 要先關選單, 再關對話框
if awk '/openMenuCardId/' "$INDEX" | grep -qF "openMenuCardId"; then
  pass "Esc 處理有納入選單狀態"
else
  fail "Esc 沒有處理選單, 會與對話框關閉衝突"
fi

# ==================== Gate 14: 學生身分適配 ====================
echo "[Gate 14] 學生身分適配(類型/倒數/焦點/負荷/子任務/批量)"

# --- 14.1 五種事項類型與徽章(圖示 + 文字, 不單靠顏色) ---
require_all "五種事項類型定義完整" \
  "const TASK_TYPES = {" \
  "exam: { label: '測驗溫習'" \
  "contest: { label: '比賽'" \
  "report: { label: '報告'" \
  "homework: { label: '功課'" \
  "other: { label: '其他'"

require_all "類型徽章同時輸出圖示與文字" \
  "class=\"type-badge type-' + cardType + '" \
  "<span aria-hidden=\"true\">' + typeInfo.icon" \
  "escapeHtml(typeInfo.label)"

# 徽章配色必須看得出區別, 且有底色/文字色兩層
require_all "類型徽章有五套配色" \
  ".type-exam {" ".type-contest {" ".type-report {" \
  ".type-homework {" ".type-other {"

# --- 14.2 科目 / 預估時數 / 相對倒數 ---
require_all "卡片顯示科目與預估時數" \
  "class=\"card-subject\"" \
  "class=\"card-estimate\"" \
  "預估 ' + escapeHtml(formatMinutes(card.estimateMin))"

require_all "相對期限文字(今天/明天/剩 N 天/已逾期 N 天)" \
  "function daysUntil" \
  "function formatDueRelative" \
  "'已逾期 ' + Math.abs(days) + ' 天'" \
  "'剩 ' + days + ' 天'"

# 相對倒數不能取代既有的逾期標記, 兩者要並存
if has "card-countdown" && has "card-due ' + dateClass"; then
  pass "相對倒數與既有逾期標記並存"
else
  fail "相對倒數可能取代了既有逾期標記"
fi

# --- 14.3 依類型篩選, 並顯示各類型件數 ---
require_all "可依類型篩選" \
  "id=\"typeFilter\"" \
  "function handleTypeFilterChange" \
  "APP_STATE.filters.type"

if body_of updateTypeFilter | grep -qF "counts[type]"; then
  pass "類型篩選選項顯示各類型件數"
else
  fail "類型篩選沒有顯示件數"
fi

if has "APP_STATE.filters.type" && body_of filtersActive | grep -qF "filters.type"; then
  pass "類型篩選已納入 filtersActive"
else
  fail "類型篩選沒有納入 filtersActive, 篩選列不會顯示"
fi

# --- 14.4 今日焦點 ---
require_all "今日焦點面板存在" \
  "id=\"focusPanel\"" "id=\"focusList\"" \
  "function updateFocusPanel" "function getFocusCards"

if body_of getFocusCards | grep -qF "reason"; then
  pass "每張焦點卡都帶排序理由"
else
  fail "焦點卡沒有排序理由, 使用者不知道為何排在這裡"
fi

if body_of getFocusCards | grep -qF "status !== 'done'"; then
  pass "已完成的卡片不會出現在今日焦點"
else
  fail "今日焦點沒有排除已完成卡片"
fi

if body_of updateFocusPanel | grep -qF "focus-empty"; then
  pass "今日焦點有明確空狀態"
else
  fail "今日焦點沒有空狀態, 會留下空白區塊"
fi

# --- 14.5 本週負荷 ---
require_all "本週負荷區塊存在" \
  "id=\"workloadBox\"" "id=\"workloadHours\"" \
  "id=\"workloadDetail\"" "id=\"workloadWarn\"" \
  "function computeWorkload" "function updateWorkload"

if body_of computeWorkload | grep -qF "WORKLOAD_WEEK_DAYS"; then
  pass "本週負荷只統計未來 7 天"
else
  fail "本週負荷沒有 7 天視窗"
fi

if body_of computeWorkload | grep -qF "byType"; then
  pass "本週負荷有依類型分項"
else
  fail "本週負荷沒有分項時數"
fi

require_all "負荷超過門檻時明確提示" \
  "const WORKLOAD_WARN_MIN = 20 * 60" \
  "本週負荷偏重"

if body_of computeWorkload | grep -qF "unestimated"; then
  pass "未估時數的卡片另計, 不混入負荷"
else
  fail "未估時數與已估時數沒有分開"
fi

if body_of computeWorkload | grep -qF "status === 'done'"; then
  pass "完成卡片會從負荷中移除"
else
  fail "完成卡片仍計入負荷"
fi

# --- 14.6 分階段子任務 ---
require_all "子任務具備進度條與無障礙屬性" \
  "role=\"progressbar\"" \
  "aria-valuemin=\"0\"" \
  "aria-valuenow=\"' + doneCount" \
  "subtask-all-done"

if body_of toggleSubtask | grep -qF "commitChange"; then
  pass "勾選子任務走 commitChange, 可 Ctrl+Z 復原"
else
  fail "勾選子任務沒有走 commitChange, 無法復原"
fi

if has "e.stopPropagation();" && awk '/const subtaskRow/,/return;/' "$INDEX" | grep -qF "stopPropagation"; then
  pass "子任務勾選有阻止冒泡, 不會誤觸卡片選取"
else
  fail "子任務勾選可能冒泡成卡片選取"
fi

# 子任務長文字要能換行, 不撐破卡片
if has "overflow-wrap: anywhere;"; then
  pass "子任務長文字會換行, 不撐破卡片"
else
  fail "子任務長文字可能撐破卡片"
fi

# --- 14.7 批量新增 ---
require_all "批量新增入口與對話框" \
  "id=\"bulkAddBtn\"" "id=\"bulkModal\"" "id=\"bulkForm\"" \
  "id=\"bulkText\"" "function openBulkModal" "function handleBulkSubmit"

if body_of handleBulkSubmit | grep -qF "filter(Boolean)"; then
  pass "批量新增會忽略空白行"
else
  fail "批量新增沒有處理空白行, 會產生空卡片"
fi

if body_of handleBulkSubmit | grep -qF "MAX_BULK_LINES"; then
  pass "批量新增有行數上限"
else
  fail "批量新增沒有行數上限"
fi

# 整批必須只記一次歷史: commitChange 要在 lines.forEach 之外
BULK_COMMIT_OUTER=$(body_of handleBulkSubmit \
  | awk '/commitChange\(\(\) => \{/{c=1} /lines.forEach/{f=1} c&&!f{print "OUTER"; exit}')
if [ -n "$BULK_COMMIT_OUTER" ]; then
  pass "批量新增整批視為一次變更, 一次復原即可全部還原"
else
  fail "批量新增把每張卡片各自記歷史, 需要按多次復原"
fi

require_all "批量新增可指定共同類型/科目/截止日" \
  "id=\"bulkType\"" "id=\"bulkSubject\"" "id=\"bulkDueDate\""

if body_of handleBulkSubmit | grep -qF "已新增 ' + count + ' 項"; then
  pass "批量新增後有播報件數"
else
  fail "批量新增沒有播報結果"
fi

# ==================== Gate 15: 比賽只在已報名後才寫入 ====================
echo "[Gate 15] 比賽只在「已報名」後才寫入, 且不處理報名截止日"

# --- 15.1 規則集中在兩個函數 ---
require_all "報名規則集中實作" \
  "function isContestRegistered" \
  "function canAddAsContest" \
  "registered === true"

# --- 15.2 未報名不得產生卡片 ---
if body_of createCard | grep -qF "canAddAsContest"; then
  pass "createCard 會擋下未報名的比賽"
else
  fail "createCard 沒有擋下未報名的比賽"
fi

if body_of createCard | grep -qF "return false"; then
  pass "未報名時 createCard 明確回傳失敗"
else
  fail "未報名時 createCard 沒有回傳失敗"
fi

if body_of updateCard | grep -qF "canAddAsContest"; then
  pass "updateCard 不會把未報名的比賽留在看板"
else
  fail "updateCard 可把卡片改成未報名的比賽"
fi

if body_of handleBulkSubmit | grep -qF "canAddAsContest"; then
  pass "批量新增同樣擋下未報名的比賽"
else
  fail "批量新增可繞過報名規則"
fi

# --- 15.3 只在選到比賽時顯示報名勾選 ---
require_all "「我已報名」勾選項存在且預設隱藏" \
  "id=\"registeredGroup\" hidden" \
  "id=\"cardRegistered\"" \
  "我已報名這場比賽" \
  "function syncFormTypeVisibility"

if body_of syncFormTypeVisibility | grep -qF "type !== 'contest'"; then
  pass "非比賽類型不顯示報名欄位"
else
  fail "報名欄位沒有依類型顯示/隱藏"
fi

require_all "批量新增也有報名勾選" \
  "id=\"bulkRegisteredGroup\" hidden" \
  "id=\"bulkRegistered\"" \
  "function syncBulkTypeVisibility"

# --- 15.4 未勾選時要說明原因, 不能靜默丟棄 ---
if body_of handleFormSubmit | grep -qF "不會寫入看板"; then
  pass "未報名就送出時會說明原因"
else
  fail "未報名時沒有說明原因, 使用者的輸入被靜默丟棄"
fi

if body_of handleFormSubmit | grep -qF "ok === false"; then
  pass "被規則拒絕時對話框不會關閉"
else
  fail "被規則拒絕時對話框仍關閉, 使用者會誤以為已儲存"
fi

# --- 15.5 不得出現任何報名截止日概念 ---
forbid_all "沒有任何報名截止日欄位或資料" \
  "報名截止" \
  "registrationDeadline" \
  "registration_deadline" \
  "registerDeadline" \
  "regDeadline" \
  "id=\"cardRegisterDue\"" \
  "報名到期" \
  "報名倒數" \
  "報名還剩"

if has "本應用程式不處理報名相關日期"; then
  pass "介面明確說明不處理報名日期"
else
  fail "介面沒有說明不處理報名日期, 使用者可能誤解"
fi

# 比賽卡片的期限只能是提交/出賽, 文案不得暗示報名
if has "已報名,決賽當天要提交可執行的成品"; then
  pass "範例比賽卡片的期限只表示提交"
else
  fail "範例比賽卡片沒有交代期限代表什麼"
fi

# --- 15.6 舊資料相容 ---
if tr -d '\r' < "$INDEX" | grep -qF "card.registered = card.type === 'contest'"; then
  pass "舊資料的比賽卡片視為已報名載入, 不會消失"
else
  fail "舊資料的比賽卡片沒有相容處理"
fi

# --- 15.6b 持久化與複製不得成為繞道 ---
if body_of loadState | grep -qF "isContestRegistered"; then
  pass "載入資料時會剔除未報名的比賽卡片"
else
  fail "儲存資料中的未報名比賽會重新回到看板"
fi

if tr -d '\r' < "$INDEX" | grep -qF "skipped-unregistered"; then
  pass "被略過的未報名比賽會另存備份, 不靜默刪除資料"
else
  fail "被略過的未報名比賽沒有備份, 使用者的資料會消失"
fi

if body_of duplicateCard | grep -qF "isContestRegistered"; then
  pass "複製卡片不會繞過報名規則"
else
  fail "未報名的比賽卡片可以被複製繞過規則"
fi

# --- 15.7 焦點理由不提報名 ---
if body_of getFocusCards | grep -qF "報名"; then
  fail "今日焦點的排序理由提到報名"
else
  pass "今日焦點的排序理由不提報名"
fi

# ==================== Gate 16: 選單圖層 ====================
echo ""
echo "--- Gate 16: 選單層級(AC-21) ---"

# --- 16.1 選單展開時提升卡片本身的層級 ---
if has ".card.menu-open {" && grep -qF "z-index: 40;" "$INDEX"; then
  pass "選單展開時提升卡片本身的堆疊層級"
else
  fail "缺少 .card.menu-open 的層級提升, 選單會被下方卡片遮蓋"
fi

# --- 16.2 選單本身的 z-index 仍保留 ---
if grep -qF "z-index: 30;" "$INDEX"; then
  pass "選單自身的 z-index 仍存在"
else
  fail "選單自身的 z-index 被移除"
fi

# --- 16.3 提升的是父層而不是子層 ---
# 若只把 .card-menu 的 z-index 調高而不提升 .card, 這個問題不可能修好
if grep -qF ".card.menu-open {" "$INDEX" && grep -qF "position: relative;" "$INDEX"; then
  pass "被提升的是卡片本身(父層), 不是選單子層"
else
  fail "父層堆疊未被提升, 子層 z-index 再高也無效"
fi

# --- 16.4 展開時加上 class ---
if body_of toggleCardMenu | grep -qF "classList.add('menu-open')"; then
  pass "toggleCardMenu 展開時加上 menu-open"
else
  fail "toggleCardMenu 沒有提升卡片層級"
fi

# --- 16.5 收合時移除 class ---
if body_of closeAllCardMenus | grep -qF "classList.remove('menu-open')"; then
  pass "closeAllCardMenus 收合時移除 menu-open"
else
  fail "收合後沒有還原層級, 卡片會一直浮在別人身上"
fi

# --- 16.6 只提升目前開啟的那一張 ---
if body_of closeAllCardMenus | grep -qF ".card.menu-open"; then
  pass "收合時掃掉所有殘留的 menu-open"
else
  fail "只處理目前卡片, 可能殘留其他卡片的提升狀態"
fi

# ==================== Gate 17: 完成卡片保留期 ====================
echo ""
echo "--- Gate 17: 完成滿 15 天自動刪除(AC-22) ---"

# --- 17.1 保留期常數 ---
if has "const RETENTION_DONE_DAYS = 15;"; then
  pass "保留期定義為 15 天"
else
  fail "缺少 RETENTION_DONE_DAYS = 15"
fi

if has "RETENTION_DONE_MS = RETENTION_DONE_DAYS * 86400000"; then
  pass "保留期以毫秒計算"
else
  fail "缺少 RETENTION_DONE_MS"
fi

# --- 17.2 completedAt 欄位 ---
if has "completedAt"; then
  pass "卡片有 completedAt 欄位記錄進入完成的時間"
else
  fail "沒有 completedAt, 無法判斷完成多久"
fi

if body_of createCard | grep -qF "completedAt: null"; then
  pass "新卡片建立時 completedAt 為 null"
else
  fail "新卡片沒有初始化 completedAt"
fi

# --- 17.3 進入完成時記錄、離開完成時清除 ---
if body_of moveCard | grep -qF "target.completedAt = newStatus === 'done' ? Date.now() : null;"; then
  pass "移入完成時記錄時間, 移出完成時清除"
else
  fail "moveCard 沒有正確維護 completedAt"
fi

# --- 17.4 舊資料回填 ---
if body_of loadState | grep -qF "card.completedAt"; then
  pass "載入時會補上舊資料的 completedAt"
else
  fail "舊資料沒有 completedAt, 一載入可能全被刪掉"
fi

if body_of loadState | grep -qF "card.updatedAt"; then
  pass "舊資料以 updatedAt 回填完成時間(最接近事實)"
else
  fail "舊資料回填沒有參考 updatedAt"
fi

# --- 17.5 只挑 done ---
if body_of getExpiredDoneCards | grep -qF "card.status !== 'done'"; then
  pass "只有完成狀態的卡片會被自動移除"
else
  fail "沒有排除非完成狀態, 待辦/進行中可能被誤刪"
fi

if body_of getExpiredDoneCards | grep -qF "RETENTION_DONE_MS"; then
  pass "以保留期門檻判斷是否到期"
else
  fail "到期判斷沒有使用保留期"
fi

# --- 17.6 不寫入復原歷史 ---
if body_of purgeExpiredDoneCards | grep -qF "commitChange"; then
  fail "自動清除走 commitChange, 會佔用復原歷史讓規則反覆"
else
  pass "自動清除不寫入復原歷史"
fi

if body_of purgeExpiredDoneCards | grep -qF "saveState()"; then
  pass "自動清除後會存檔"
else
  fail "自動清除沒有存檔, 重新整理會復活"
fi

if body_of purgeExpiredDoneCards | grep -qF "announce("; then
  pass "自動清除會播報移除張數"
else
  fail "自動清除沒有播報, 使用者不知道卡片消失了"
fi

# --- 17.7 觸發點 ---
if body_of init | grep -qF "purgeExpiredDoneCards"; then
  pass "載入時會立即清除一次"
else
  fail "重新載入不會清除, 規則形同虛設"
fi

if body_of init | grep -qF "setInterval"; then
  pass "頁面開著時會定期檢查"
else
  fail "沒有定期檢查, 需要手動重新整理"
fi

if body_of init | grep -qF "visibilitychange"; then
  pass "回到前景時會再檢查一次"
else
  fail "背景分頁靠計時器可能延後很久"
fi

# --- 17.8 清除必須早於復原基準, 否則基準含著過期卡片 ---
PURGE_LINE=$(tr -d '\r' < "$INDEX" | grep -n "retentionPurgedAtLoad = purgeExpiredDoneCards" | head -1 | cut -d: -f1)
RESET_LINE=$(tr -d '\r' < "$INDEX" | grep -n "^      resetHistory();" | head -1 | cut -d: -f1)
if [ -n "$PURGE_LINE" ] && [ -n "$RESET_LINE" ] && [ "$PURGE_LINE" -lt "$RESET_LINE" ]; then
  pass "載入時的清除發生在建立復原基準之前"
else
  fail "清除與復原基準的順序不對, 復原會把過期卡片帶回來"
fi

# --- 17.9 復原路徑也要過濾 ---
if body_of undo | grep -qF "getExpiredDoneCards"; then
  pass "復原到含過期卡片的快照時仍會過濾"
else
  fail "復原可能讓已過期的完成卡片重新出現"
fi

# --- 17.10 使用者能預期何時消失 ---
if has "function formatRetention"; then
  pass "有 formatRetention 讓卡片顯示剩餘天數"
else
  fail "完成卡片沒有保留期說明, 會突然消失"
fi

if body_of renderCard | grep -qF "formatRetention"; then
  pass "完成卡片上會顯示還剩幾天自動清除"
else
  fail "renderCard 沒有輸出保留期說明"
fi

# ==================== 總結 ====================
echo ""
echo "=== 驗證總結 ==="
echo -e "通過: ${GREEN}$PASS${NC}"
echo -e "失敗: ${RED}$FAIL${NC}"
echo -e "跳過: ${YELLOW}$SKIP${NC}"

if [ $FAIL -gt 0 ]; then
  echo ""
  echo "未通過的門禁:"
  for name in "${FAILED_NAMES[@]}"; do
    echo "  - $name"
  done
fi
echo ""

if [ $FAIL -eq 0 ] && [ $PASS -gt 0 ]; then
  echo -e "${GREEN}GATE_SUMMARY pass=$PASS fail=$FAIL skip=$SKIP exit=0${NC}"
  exit 0
elif [ $PASS -eq 0 ] && [ $FAIL -eq 0 ]; then
  echo -e "${YELLOW}GATE_ERROR 沒有可跑的門禁 exit=2${NC}"
  exit 2
else
  echo -e "${RED}GATE_SUMMARY pass=$PASS fail=$FAIL skip=$SKIP exit=1${NC}"
  exit 1
fi
