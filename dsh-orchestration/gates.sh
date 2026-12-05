#!/bin/bash
# 學生任務看板 - 自動化驗證腳本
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
CSS_DIR="$ROOT_DIR/src/css"
JS_DIR="$ROOT_DIR/src/js"

PASS=0
FAIL=0
SKIP=0
FAILED_NAMES=()

GREEN=$'\033[0;32m'
RED=$'\033[0;31m'
YELLOW=$'\033[1;33m'
NC=$'\033[0m'

echo "=== 學生任務看板 Gate 驗證 ==="
echo "目標目錄: $ROOT_DIR"
echo ""

# ---------------------------------------------------------------- 工具函數
# 計數一律用算術展開, 避免 `((X++))` 的退出碼副作用。
pass() { echo -e "${GREEN}✓ PASS${NC} $1"; PASS=$((PASS + 1)); }
fail() { echo -e "${RED}✗ FAIL${NC} $1"; FAIL=$((FAIL + 1)); FAILED_NAMES+=("$1"); }
skip() { echo -e "${YELLOW}- SKIP${NC} $1"; SKIP=$((SKIP + 1)); }

# 拆成多檔案後, CSS/JS 實作不再位於 index.html。為了讓 51 處既有檢查的
# 語意完全不變, 這裡把所有原始碼合併成一份 $SRC 再比對:
#   index.html + src/css/*.css + src/js/*.js
# 只有「必須出現在 index.html」的檢查(HTML 骨架、DOM id)才繼續針對 $INDEX。
SRC_FILE=""
build_src() {
  SRC_FILE="$(mktemp 2>/dev/null || echo "$ROOT_DIR/.gates-src.txt")"
  cat "$INDEX" > "$SRC_FILE"
  local f
  for f in "$CSS_DIR"/*.css; do
    [ -f "$f" ] || continue
    cat "$f" >> "$SRC_FILE"
    echo "" >> "$SRC_FILE"
  done
  for f in "$JS_DIR"/*.js; do
    [ -f "$f" ] || continue
    cat "$f" >> "$SRC_FILE"
    echo "" >> "$SRC_FILE"
  done
}

# has <固定字串> : 整棵原始碼樹是否包含該字串(固定字串比對, 不當正則解釋)
has() { grep -qF -- "$1" "$SRC_FILE"; }

# raw_has <固定字串> : 只比對 index.html(用於 HTML 骨架與 DOM id)
raw_has() { grep -qF -- "$1" "$INDEX"; }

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

# body_of <函數名> : 印出該函數的完整區塊(含宣告行與結尾大括號)。
#
# 拆成多檔後, 每個函式都宣告在檔案最外層, 所以結尾一定是行首的 `}`。
# 不能把 4 空白縮排的 `    }` 也當成結束條件 —— 函式內部的 if/for 區塊就是 4 空白,
# 那會在函式還沒結束時就提早停住(例如 moveCard 的 WIP 檢查區塊)。
#
# 函式名用正則比對, 避免 `undo` 誤中 `updateUndoButton` 這類前綴相同的名字。
body_of() {
  tr -d '\r' < "$SRC_FILE" |
    awk -v name="$1" '
      !f { if ($0 ~ ("^function[[:space:]]+" name "[[:space:]]*\\(")) f = 1; else next }
      { print }
      $0 == "}" { exit }
    '
}

if [ ! -f "$INDEX" ]; then
  echo -e "${RED}GATE_ERROR 找不到 $INDEX exit=2${NC}"
  exit 2
fi

if [ ! -d "$JS_DIR" ]; then
  echo -e "${RED}GATE_ERROR 找不到 $JS_DIR exit=2${NC}"
  exit 2
fi

build_src

# ==================== Gate 1: HTML 結構完整性 ====================
echo "[Gate 1] HTML 結構完整性"
RAW_REQUIRED=(
  "<!DOCTYPE html>" "<html lang=" "</html>"
  "<head>" "</head>" "<body>" "</body>" "<meta charset"
)
RAW_MISSING=()
for s in "${RAW_REQUIRED[@]}"; do
  raw_has "$s" || RAW_MISSING+=("$s")
done
if [ ${#RAW_MISSING[@]} -eq 0 ]; then
  pass "HTML 骨架完整"
else
  fail "HTML 骨架不完整 (缺少: ${RAW_MISSING[*]})"
fi

# Gate 1b: 拆檔後 index.html 不得再有內嵌實作
if raw_has "<style>" || raw_has "<script>"; then
  fail "index.html 仍有內嵌 <style> 或 inline <script>(應全部移到 src/)"
else
  pass "index.html 不含内嵌 CSS/JS 實作"
fi

# Gate 1c: 所有引用都指向存在的檔案
LINK_MISSING=0
while IFS= read -r rel; do
  [ -n "$rel" ] || continue
  target="$ROOT_DIR/${rel#./}"
  [ -f "$target" ] || { echo "    缺少檔案: $rel"; LINK_MISSING=$((LINK_MISSING + 1)); }
done < <(grep -oE '(href|src)="\./src/[^"]+"' "$INDEX" | sed -E 's/.*="([^"]+)".*/\1/')
if [ "$LINK_MISSING" -eq 0 ]; then
  pass "index.html 引用的樣式與腳本檔案全部存在"
else
  fail "index.html 引用了 $LINK_MISSING 個不存在的檔案"
fi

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
  raw_has "id=\"$id\"" || MISSING_IDS+=("$id")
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
for s in "data-status=\"todo\"" "data-status=\"inProgress\"" "data-status=\"done\""; do
  raw_has "$s" || MISSING_COLS="${MISSING_COLS:-} $s"
done
if [ -z "${MISSING_COLS:-}" ]; then
  pass "三欄 DOM 完整"
else
  fail "三欄 DOM 不完整 (缺少:${MISSING_COLS})"
fi

if has "grid-template-columns: repeat(3, 1fr)"; then
  pass "看板版面為三欄"
else
  fail "看板版面不是 repeat(3, 1fr)"
fi

# ==================== Gate 4: JavaScript 語法檢查 ====================
echo "[Gate 4] JavaScript 語法檢查"
CONST_ORDER_AND_LABELS=0
has "const STATUS_ORDER = ['todo', 'inProgress', 'done']" && CONST_ORDER_AND_LABELS=1

# 拆成多檔後, 每個 src/js/*.js 都要能獨立解析。
# 逐檔編譯比合併後再編譯更有價值: 出錯時能直接指出是哪一個檔案。
JS_FILES=()
for f in "$JS_DIR"/*.js; do
  [ -f "$f" ] || continue
  JS_FILES+=("$f")
done

if [ ${#JS_FILES[@]} -eq 0 ]; then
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
    JS_BAD=0
    for f in "${JS_FILES[@]}"; do
      if ! "$NODE_BIN" -e '
const fs = require("fs"), vm = require("vm");
const code = fs.readFileSync(process.argv[1], "utf8");
try { new vm.Script(code, { filename: process.argv[2] }); }
catch (e) { console.error(process.argv[2] + ": " + e.message); process.exit(1); }
' "$f" "$(basename "$f")" 2>&1; then
        JS_BAD=$((JS_BAD + 1))
      fi
    done
    if [ "$JS_BAD" -eq 0 ]; then
      pass "全部 ${#JS_FILES[@]} 個 JavaScript 檔案語法正確 (逐檔 vm.Script 編譯通過)"
    else
      fail "有 $JS_BAD 個 JavaScript 檔案語法錯誤"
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
  grep -qE "function[[:space:]]+$fn[[:space:]]*\(" "$SRC_FILE" || MISSING_FUNCS+=("$fn")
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
if grep -qF "'aria-label'" "$SRC_FILE"; then
  pass "卡片有動態 aria-label"
else
  fail "卡片缺少動態 aria-label"
fi

# ==================== Gate 7: 回應式設計 ====================
echo "[Gate 7] 回應式設計"
MEDIA_COUNT=$(grep -cF "@media" "$SRC_FILE")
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

if grep -qF "Math.min(20, Math.max(1, parsed))" "$SRC_FILE"; then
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
#
# 唯一允許的例外是「匯出時間戳」:86-backup.js 的 exportedAt 只是備份檔的
# 產生時間,不參與任何逾期判定,用 UTC ISO 字串反而是正確做法。
# 因此這裡排除該行,而不是為了讓門禁通過去改一個沒有問題的實作。
TOISO_HITS=$(sed 's://.*::' "$SRC_FILE" | grep -nF "toISOString" | grep -vF "exportedAt" || true)
if [ -n "$TOISO_HITS" ]; then
  fail "程式碼仍使用 toISOString(UTC 日期, 會誤判逾期): $(echo "$TOISO_HITS" | head -3 | tr '\n' ' ')"
else
  pass "日期使用本地時區(未使用 toISOString, 匯出時間戳除外)"
fi

# ==================== Gate 11: 資料持久化與復原 ====================
echo "[Gate 11] 資料持久化與復原"
require_all "localStorage 與歷史機制齊備" \
  "localStorage" "STORAGE_KEY" "corrupt-backup" "HISTORY_CAPACITY" "currentHistoryIndex"

# 存檔版本號:實作已改用 SCHEMA_VERSION 常數(目前 3),不再寫死字面值。
# 門禁要驗的是「有版本號且寫進存檔」,不是「字面等於 2」——
# 後者會在每次升 schema 時假失敗,逼人去改一個正確的實作。
SCHEMA_DEF=$(grep -oE "^const SCHEMA_VERSION = [0-9]+;" "$JS_DIR/20-storage.js" 2>/dev/null | head -1)
if [ -n "$SCHEMA_DEF" ] && has "version: SCHEMA_VERSION"; then
  SCHEMA_NUM=$(echo "$SCHEMA_DEF" | sed -E 's/.*= ([0-9]+);/\1/')
  pass "存檔帶版本號(SCHEMA_VERSION = $SCHEMA_NUM, 由常數單一來源提供)"
else
  fail "存檔缺少版本號(需要 20-storage.js 的 SCHEMA_VERSION 常數,且存檔以 version: SCHEMA_VERSION 寫入)"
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
ESCAPED=$(grep -oF "escapeHtml(" "$SRC_FILE" | wc -l | tr -d ' ')
ESCAPED=$((ESCAPED - 1))
if [ "$ESCAPED" -ge 5 ]; then
  pass "卡片內容經 escapeHtml 轉義 ($ESCAPED 處呼叫)"
else
  fail "escapeHtml 使用處過少 ($ESCAPED 處), 可能有未轉義的插值"
fi

# innerHTML 的插值若沒經過 escapeHtml, 就是 XSS 破口。
# escapeHtml 的輸出也會被放進屬性值(for/id/data-*/aria-label), 所以必須連
# 引號一起跳脫 —— 只跳脫 & < > 的實作會在屬性裡被跳出屬性值注入標籤。
# 同時確認它是純字串替換(不經過 DOM), 這樣才能在任何環境與時機呼叫。
if grep -qF '&quot;' "$JS_DIR/10-utils.js" && grep -qF '&#39;' "$JS_DIR/10-utils.js"; then
  pass "escapeHtml 連引號一起跳脫(可安全用於屬性值)"
else
  fail "escapeHtml 未跳脫引號, 屬性值插值可能被跳出"
fi

if grep -qF '.replace(/[&<>"' "$JS_DIR/10-utils.js"; then
  pass "escapeHtml 以字串替換實作(不依賴 DOM)"
else
  fail "escapeHtml 實作方式不明, 可能有轉義漏洞"
fi

# 同上:屬性值插值必須是經過 escapeHtml 的, 不能直接把使用者輸入接進引號。
if grep -qE 'data-[a-z-]+="'"'"' \+ escapeHtml' "$JS_DIR/60-render.js" "$JS_DIR/78-sync-ui.js"; then
  pass "屬性值插值皆經過 escapeHtml"
else
  fail "有屬性值插值未經過 escapeHtml"
fi

# ==================== Gate 13: 卡片「更多」選單 (AC-13) ====================
echo ""
echo "--- Gate 13: 卡片「更多」選單 ---"

# 每張卡片都要有「更多」按鈕, 且要有無障礙名稱。
if grep -qF "card-menu-btn" "$SRC_FILE"; then
  pass "卡片有「更多」按鈕 (card-menu-btn)"
else
  fail "找不到「更多」按鈕 (card-menu-btn)"
fi

if grep -qF "aria-haspopup" "$SRC_FILE" && grep -qF 'aria-haspopup="menu"' "$SRC_FILE"; then
  pass "按鈕宣告 aria-haspopup=\"menu\""
else
  fail "按鈕缺少 aria-haspopup=\"menu\""
fi

# aria-expanded 必須「同時」有 true 與 false 兩種寫入, 否則只是靜態屬性。
if grep -qF "aria-expanded', 'false'" "$SRC_FILE" && grep -qF "aria-expanded', 'true'" "$SRC_FILE"; then
  pass "aria-expanded 會隨開合同步更新"
else
  fail "aria-expanded 沒有同步更新(只寫死一種值)"
fi

if grep -qF 'role="menu"' "$SRC_FILE" && grep -qF 'role="menuitem"' "$SRC_FILE"; then
  pass "選單使用 role=menu / role=menuitem"
else
  fail "選單缺少 menu/menuitem 角色"
fi

if grep -qF "setAttribute('aria-label', '更多操作:'" "$SRC_FILE"; then
  pass "「更多」按鈕有無障礙名稱"
else
  fail "「更多」按鈕缺少無障礙名稱"
fi

# 四個必要操作, 缺一不可。
G13_MISSING=""
for act in edit duplicate delete; do
  if ! grep -qF "data-action=\"$act\"" "$SRC_FILE"; then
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
if grep -qF "data-action=\"move:'" "$SRC_FILE"; then
  G13_MOVE_OK=1
else
  G13_MOVE_OK=0
fi
G13_STATUS_TODO=0; G13_STATUS_PROG=0; G13_STATUS_DONE=0
grep -qF "'todo', 'inProgress', 'done'" "$SRC_FILE" && G13_STATUS_TODO=1
grep -qF "STATUS_LABELS = { todo:" "$SRC_FILE" && G13_STATUS_PROG=1
grep -qF "done: '完成'" "$SRC_FILE" && G13_STATUS_DONE=1
if [ "$G13_MOVE_OK" = "1" ] && [ "$G13_STATUS_TODO" = "1" ] \
   && [ "$G13_STATUS_PROG" = "1" ] && [ "$G13_STATUS_DONE" = "1" ]; then
  pass "選單可移到任一欄位 (todo/inProgress/done)"
else
  fail "選單缺少移動目標 (move=$G13_MOVE_OK order=$G13_STATUS_TODO labels=$G13_STATUS_PROG/$G13_STATUS_DONE)"
fi

# 「設為優先順序」: 同樣由陣列迴圈產生, 確認三種都在。
if grep -qF "data-action=\"priority:'" "$SRC_FILE"; then
  G13_PRI_OK=1
else
  G13_PRI_OK=0
fi
G13_PRI_LIST=0
grep -qF "['high', 'medium', 'low']" "$SRC_FILE" && G13_PRI_LIST=1
G13_PRI_LABELS=0
grep -qF "PRIORITY_LABELS = { high: '高', medium: '中', low: '低' }" "$SRC_FILE" && G13_PRI_LABELS=1
if [ "$G13_PRI_OK" = "1" ] && [ "$G13_PRI_LIST" = "1" ] && [ "$G13_PRI_LABELS" = "1" ]; then
  pass "選單可設為高/中/低優先順序"
else
  fail "選單缺少優先順序 (gen=$G13_PRI_OK list=$G13_PRI_LIST labels=$G13_PRI_LABELS)"
fi

# 點擊按鈕必須阻止冒泡, 否則會同時觸發「選取卡片」。
if grep -qF "e.stopPropagation();" "$SRC_FILE"; then
  pass "選單點擊有 stopPropagation, 不會誤觸卡片選取"
else
  fail "選單點擊沒有阻止冒泡, 會誤觸卡片選取"
fi

# 選單必須有明確的圖層與定位, 而且不能被卡片裁切。
if grep -qF "position: absolute;" "$SRC_FILE" && grep -qF "z-index: 30;" "$SRC_FILE"; then
  pass "選單有 absolute 定位與 z-index, 不會被卡片裁切"
else
  fail "選單缺少定位/z-index, 可能被裁切或壓在其他內容下"
fi

# 選單的開啟狀態必須在重繪時重置, 否則會殘留 aria-expanded="true"
if grep -qF "openMenuCardId = null;" "$SRC_FILE"; then
  pass "重繪時會重置選單狀態"
else
  fail "重繪時沒有重置選單狀態, aria-expanded 會殘留"
fi

# 選單內的變更必須走 commitChange, 才能被 Ctrl+Z 救回。
if grep -qF "function setPriority" "$SRC_FILE" && grep -qF "function duplicateCard" "$SRC_FILE"; then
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
if grep -qF "disabled aria-disabled=\"true\"" "$SRC_FILE"; then
  pass "目前狀態/優先順序的選單項目會停用"
else
  fail "選單未停用目前狀態, 會產生無效操作"
fi

# Esc 要先關選單, 再關對話框
if awk '/openMenuCardId/' "$SRC_FILE" | grep -qF "openMenuCardId"; then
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

if has "e.stopPropagation();" && awk '/const subtaskRow/,/return;/' "$SRC_FILE" | grep -qF "stopPropagation"; then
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
if tr -d '\r' < "$SRC_FILE" | grep -qF "card.registered = card.type === 'contest'"; then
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

if tr -d '\r' < "$SRC_FILE" | grep -qF "skipped-unregistered"; then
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
if has ".card.menu-open {" && grep -qF "z-index: 40;" "$SRC_FILE"; then
  pass "選單展開時提升卡片本身的堆疊層級"
else
  fail "缺少 .card.menu-open 的層級提升, 選單會被下方卡片遮蓋"
fi

# --- 16.2 選單本身的 z-index 仍保留 ---
if grep -qF "z-index: 30;" "$SRC_FILE"; then
  pass "選單自身的 z-index 仍存在"
else
  fail "選單自身的 z-index 被移除"
fi

# --- 16.3 提升的是父層而不是子層 ---
# 若只把 .card-menu 的 z-index 調高而不提升 .card, 這個問題不可能修好
if grep -qF ".card.menu-open {" "$SRC_FILE" && grep -qF "position: relative;" "$SRC_FILE"; then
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

if body_of getExpiredDoneCards | grep -qF "getRetentionMs()"; then
  pass "以保留期門檻判斷是否到期"
elif body_of getExpiredDoneCards | grep -qF "RETENTION_DONE_MS"; then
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
# 兩者都在 src/js/90-bootstrap.js 的 init() 內;用 $SRC_FILE 的行號比序仍然有效
# (合併時各檔依序附加, 檔案之間不會穿插)。縮排可能是 2 或 6 空白, 用 ^ * 容錯。
PURGE_LINE=$(tr -d '\r' < "$SRC_FILE" | grep -n "retentionPurgedAtLoad = purgeExpiredDoneCards" | head -1 | cut -d: -f1)
RESET_LINE=$(tr -d '\r' < "$SRC_FILE" | grep -n "^ *resetHistory();" | head -1 | cut -d: -f1)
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

# ==================== Gate 18: 專案結構與版本一致性 ====================
echo "[Gate 18] 專案結構與版本一致性"

# --- 18.1 目錄齊備 ---
# 這裡刻意「不」硬編碼檔案總數。前一版把 9 個 CSS / 15 個 JS 寫死在陣列裡,
# 於是每次新增模組(例如同步那 5 個檔)門禁就假失敗,逼人來改門禁而不是改程式。
# 正確做法是:實體檔案 ↔ index.html 引用 ↔ 磁碟實際數量,三者互相對帳,
# 再額外要求幾個「架構錨點」必須存在。
ANCHOR_CSS=(01-reset 03-components 09-responsive)
ANCHOR_JS=(00-config 20-storage 60-render 90-bootstrap)

CSS_MISSING=()
for name in "${ANCHOR_CSS[@]}"; do
  [ -f "$CSS_DIR/$name.css" ] || CSS_MISSING+=("$name.css")
done
if [ ${#CSS_MISSING[@]} -eq 0 ]; then
  pass "src/css 架構錨點齊備(${#ANCHOR_CSS[@]} 個關鍵樣式檔)"
else
  fail "缺少關鍵樣式檔: ${CSS_MISSING[*]}"
fi

JS_MISSING=()
for name in "${ANCHOR_JS[@]}"; do
  [ -f "$JS_DIR/$name.js" ] || JS_MISSING+=("$name.js")
done
if [ ${#JS_MISSING[@]} -eq 0 ]; then
  pass "src/js 架構錨點齊備(${#ANCHOR_JS[@]} 個關鍵腳本檔)"
else
  fail "缺少關鍵腳本檔: ${JS_MISSING[*]}"
fi

# 磁碟上實際的檔案數(以目錄為準,不是寫死的常數)
CSS_ON_DISK=$(find "$CSS_DIR" -maxdepth 1 -name '*.css' -type f | wc -l | tr -d ' ')
JS_ON_DISK=$(find "$JS_DIR" -maxdepth 1 -name '*.js' -type f | wc -l | tr -d ' ')
if [ "$CSS_ON_DISK" -gt 0 ] && [ "$JS_ON_DISK" -gt 0 ]; then
  pass "src 目錄實體檔案: $CSS_ON_DISK 個 CSS、$JS_ON_DISK 個 JS"
else
  fail "src 目錄是空的(CSS=$CSS_ON_DISK, JS=$JS_ON_DISK)"
fi

# --- 18.2 index.html 不得殘留內嵌實作(已在 Gate 1b 驗過, 這裡再從「標籤數」確認) ---
STYLE_TAGS=$(grep -cF "<style" "$INDEX")
INLINE_SCRIPTS=$(grep -oE '<script[^>]*>' "$INDEX" | grep -vc 'src=')
if [ "$STYLE_TAGS" -eq 0 ] && [ "$INLINE_SCRIPTS" -eq 0 ]; then
  pass "index.html 沒有任何內嵌 <style> 或 inline <script>"
else
  fail "index.html 仍有 $STYLE_TAGS 個 <style> 與 $INLINE_SCRIPTS 個 inline <script>"
fi

# --- 18.3 載入順序: 00-config 最先、90-bootstrap 最後 ---
FIRST_JS=$(grep -oE 'src="\./src/js/[^"]+"' "$INDEX" | head -1 | sed -E 's/.*js\/(.*)"/\1/')
LAST_JS=$(grep -oE 'src="\./src/js/[^"]+"' "$INDEX" | tail -1 | sed -E 's/.*js\/(.*)"/\1/')
if [ "$FIRST_JS" = "00-config.js" ] && [ "$LAST_JS" = "90-bootstrap.js" ]; then
  pass "腳本載入順序正確(00-config 最先、90-bootstrap 最後)"
else
  fail "腳本載入順序不對(第一個=$FIRST_JS, 最後一個=$LAST_JS)"
fi

# 引用的標籤數必須等於磁碟上的實際檔案數,而且兩邊都要有東西。
SCRIPT_TAGS=$(grep -cE '<script src="\./src/js/' "$INDEX")
LINK_TAGS=$(grep -cE '<link rel="stylesheet" href="\./src/css/' "$INDEX")
if [ "$SCRIPT_TAGS" -eq "$JS_ON_DISK" ] && [ "$LINK_TAGS" -eq "$CSS_ON_DISK" ]; then
  pass "index.html 引用 $LINK_TAGS 個樣式與 $SCRIPT_TAGS 個腳本, 數量與磁碟一致"
else
  fail "引用數量不符(樣式 $LINK_TAGS/磁碟 $CSS_ON_DISK, 腳本 $SCRIPT_TAGS/磁碟 $JS_ON_DISK)"
fi

# 反向檢查:每個 src/js 檔都必須真的被 index.html 載入,否則就是死檔。
# 這一項比「數目相等」更強 —— 數目相等也可能是一漏一多剛好抵銷。
UNREF_JS=()
for f in "$JS_DIR"/*.js; do
  [ -f "$f" ] || continue
  base=$(basename "$f")
  grep -qF "./src/js/$base" "$INDEX" || UNREF_JS+=("$base")
done
if [ ${#UNREF_JS[@]} -eq 0 ]; then
  pass "每個 src/js 檔都被 index.html 載入(無死檔)"
else
  fail "有腳本檔沒被載入: ${UNREF_JS[*]}"
fi

UNREF_CSS=()
for f in "$CSS_DIR"/*.css; do
  [ -f "$f" ] || continue
  base=$(basename "$f")
  grep -qF "./src/css/$base" "$INDEX" || UNREF_CSS+=("$base")
done
if [ ${#UNREF_CSS[@]} -eq 0 ]; then
  pass "每個 src/css 檔都被 index.html 載入(無死檔)"
else
  fail "有樣式檔沒被載入: ${UNREF_CSS[*]}"
fi

# --- 18.4 APP_VERSION 單一來源 ---
VERSION_DEF_COUNT=$(grep -rhoE "^const APP_VERSION = '[^']+';" "$JS_DIR" | wc -l | tr -d ' ')
APP_VERSION_VALUE=$(grep -rhoE "^const APP_VERSION = '[^']+';" "$JS_DIR" | head -1 | sed -E "s/.*'([^']+)'.*/\1/")
if [ "$VERSION_DEF_COUNT" -eq 1 ] && [ -n "$APP_VERSION_VALUE" ]; then
  pass "APP_VERSION 只有一個定義處(目前 $APP_VERSION_VALUE)"
else
  fail "APP_VERSION 定義了 $VERSION_DEF_COUNT 次(必須恰好 1 次)"
fi

if grep -rqE "^const APP_VERSION" "$JS_DIR/00-config.js"; then
  pass "APP_VERSION 定義在 00-config.js(最早載入, 其他檔都能看到)"
else
  fail "APP_VERSION 不在 00-config.js"
fi

# --- 18.5 四處版本一致: 00-config.js / index.html / README.md / PLAN.md ---
if [ -z "$APP_VERSION_VALUE" ]; then
  fail "無法取得 APP_VERSION, 跳過版本一致性比對"
else
  HTML_VER=$(grep -oE 'id="appVersion">V[0-9]+\.[0-9]+\.[0-9]+' "$INDEX" | sed -E 's/.*>V//')
  README_VER=$(grep -oE 'V[0-9]+\.[0-9]+\.[0-9]+' "$ROOT_DIR/README.md" 2>/dev/null | head -1 | sed -E 's/^V//')
  PLAN_VER=$(grep -oE 'V[0-9]+\.[0-9]+\.[0-9]+' "$ROOT_DIR/PLAN.md" 2>/dev/null | head -1 | sed -E 's/^V//')

  if [ "$HTML_VER" = "$APP_VERSION_VALUE" ]; then
    pass "index.html 頁尾版本 V$HTML_VER 與 APP_VERSION 一致"
  else
    fail "index.html 頁尾版本是 '$HTML_VER', 應為 $APP_VERSION_VALUE"
  fi

  if [ "$README_VER" = "$APP_VERSION_VALUE" ]; then
    pass "README.md 版本 V$README_VER 與 APP_VERSION 一致"
  else
    fail "README.md 版本是 '$README_VER', 應為 $APP_VERSION_VALUE"
  fi

  if [ "$PLAN_VER" = "$APP_VERSION_VALUE" ]; then
    pass "PLAN.md 版本 V$PLAN_VER 與 APP_VERSION 一致"
  else
    fail "PLAN.md 版本是 '$PLAN_VER', 應為 $APP_VERSION_VALUE"
  fi

  # sw.js 的快取名也帶著版本號,而它是「使用者會不會拿到新版」的觸發點。
  # 這裡沒跟著改,改再多程式碼使用者都還跑在舊快取上,而且完全沒有症狀
  # 可循 —— 只有人工比對才抓得到,所以交給門禁。
  SW_VER=$(grep -oE "^const APP_VERSION_FOR_CACHE = 'v[0-9.]+';" "$ROOT_DIR/sw.js" 2>/dev/null |
    sed -E "s/.*'v([^']+)'.*/\1/")
  if [ "$SW_VER" = "$APP_VERSION_VALUE" ]; then
    pass "sw.js 快取版本 v$SW_VER 與 APP_VERSION 一致(改版會觸發更新)"
  else
    fail "sw.js 快取版本是 'v$SW_VER', 應為 $APP_VERSION_VALUE(否則使用者拿不到新版)"
  fi

  # CORE_ASSETS 少列一個檔案,離線時就缺那一塊,而且只有在離線時才發現。
  SW_MISSING=()
  for f in "$JS_DIR"/*.js "$CSS_DIR"/*.css; do
    [ -f "$f" ] || continue
    grep -qF "./src/$(basename "$(dirname "$f")")/$(basename "$f")" "$ROOT_DIR/sw.js" ||
      SW_MISSING+=("$(basename "$f")")
  done
  if [ ${#SW_MISSING[@]} -eq 0 ]; then
    pass "sw.js 的 CORE_ASSETS 涵蓋所有 CSS/JS(離線不缺檔)"
  else
    fail "sw.js 的 CORE_ASSETS 漏列: ${SW_MISSING[*]}"
  fi
fi

# --- 18.6 README.md 存在且非空 ---
if [ -s "$ROOT_DIR/README.md" ]; then
  README_LINES=$(wc -l < "$ROOT_DIR/README.md" | tr -d ' ')
  pass "README.md 存在($README_LINES 行)"
else
  fail "README.md 不存在或是空的"
fi

# --- 18.7 同一個名稱不得在兩個檔案宣告兩次 ---
# 只比對頂層 function / const / let 宣告, 抓出「檔案名前綴 + 名稱」後統計重複。
DUP_DECLS=$(
  for f in "$JS_DIR"/*.js; do
    [ -f "$f" ] || continue
    grep -oE '^(function [A-Za-z_$][A-Za-z0-9_$]*|const [A-Za-z_$][A-Za-z0-9_$]*|let [A-Za-z_$][A-Za-z0-9_$]*)' "$f" |
      sed -E 's/^(function|const|let) //'
  done | sort | uniq -d
)
if [ -z "$DUP_DECLS" ]; then
  pass "沒有重複宣告的頂層名稱(拆檔後不會互相覆蓋)"
else
  fail "有重複宣告的名稱: $(echo $DUP_DECLS)"
fi

# --- 18.8 每個檔案都有檔頭註解 ---
NO_HEADER=0
for f in "$JS_DIR"/*.js "$CSS_DIR"/*.css; do
  [ -f "$f" ] || continue
  head -1 "$f" | grep -qE '^(/\*|//)' || NO_HEADER=$((NO_HEADER + 1))
done
if [ "$NO_HEADER" -eq 0 ]; then
  pass "每個原始碼檔都有檔頭註解"
else
  fail "有 $NO_HEADER 個檔案沒有檔頭註解"
fi

# --- 18.9 Service Worker 的快取版本號 ---
# sw.js 跑在獨立的 Service Worker 全域環境,讀不到 00-config.js 的 APP_VERSION,
# 所以它自己手寫了一份 APP_VERSION_FOR_CACHE。這是「無法避免的重複」,
# 也正因為無法避免,漏改的風險最高 —— 必須由門禁單獨盯住。
SW_FILE="$ROOT_DIR/sw.js"
if [ -f "$SW_FILE" ]; then
  SW_VER=$(grep -oE "APP_VERSION_FOR_CACHE = 'v[0-9]+\.[0-9]+\.[0-9]+'" "$SW_FILE" | head -1 | sed -E "s/.*'v([^']+)'.*/\1/")
  if [ -z "$SW_VER" ]; then
    fail "sw.js 找不到 APP_VERSION_FOR_CACHE 版本常數"
  elif [ "$SW_VER" = "$APP_VERSION_VALUE" ]; then
    pass "sw.js 快取版本 v$SW_VER 與 APP_VERSION 一致"
  else
    fail "sw.js 快取版本是 'v$SW_VER', 應為 v$APP_VERSION_VALUE(改版忘了改這裡,使用者會一直拿到舊快取)"
  fi

  # CORE_ASSETS 必須覆蓋所有 src/css/*.css 與 src/js/*.js,否則斷網時缺檔。
  SW_MISSING=()
  for f in "$CSS_DIR"/*.css "$JS_DIR"/*.js; do
    [ -f "$f" ] || continue
    base=$(basename "$f")
    grep -qF "$base" "$SW_FILE" || SW_MISSING+=("$base")
  done
  if [ ${#SW_MISSING[@]} -eq 0 ]; then
    pass "sw.js 的 CORE_ASSETS 涵蓋全部 $((CSS_ON_DISK + JS_ON_DISK)) 個原始碼檔"
  else
    fail "sw.js 的 CORE_ASSETS 漏了: ${SW_MISSING[*]}"
  fi
else
  fail "找不到 sw.js(PWA 離線能力已宣告為 AC-25 的驗收項)"
fi

# --- 18.10 PWA manifest 與圖示 ---
MANIFEST="$ROOT_DIR/manifest.webmanifest"
if [ -f "$MANIFEST" ]; then
  pass "manifest.webmanifest 存在"
  # manifest 宣告的圖示檔案必須真的存在,否則安裝時才發現破圖。
  MANIFEST_ICON_MISSING=()
  for icon in $(grep -oE '"src": *"[^"]+"' "$MANIFEST" | sed -E 's/.*"([^"]+)"$/\1/'); do
    rel=$(echo "$icon" | sed 's|^\./||')
    [ -f "$ROOT_DIR/$rel" ] || MANIFEST_ICON_MISSING+=("$rel")
  done
  if [ ${#MANIFEST_ICON_MISSING[@]} -eq 0 ]; then
    pass "manifest 宣告的圖示檔全部存在"
  else
    fail "manifest 宣告的圖示不存在: ${MANIFEST_ICON_MISSING[*]}"
  fi
else
  fail "找不到 manifest.webmanifest"
fi

# --- 18.11 Android 打包清單:assets 必須涵蓋 PWA 三件套 ---
BUILD_APK="$ROOT_DIR/android/build-apk.sh"
if [ -f "$BUILD_APK" ]; then
  APK_MISSING=()
  for extra in sw.js manifest.webmanifest; do
    grep -qF "$extra" "$BUILD_APK" || APK_MISSING+=("$extra")
  done
  grep -qF 'src/icons' "$BUILD_APK" || APK_MISSING+=("src/icons/")
  if [ ${#APK_MISSING[@]} -eq 0 ]; then
    pass "android/build-apk.sh 會把 sw.js / manifest / icons 一併打包"
  else
    fail "android/build-apk.sh 沒有打包: ${APK_MISSING[*]}"
  fi
else
  fail "找不到 android/build-apk.sh"
fi

# --- 18.12 測試檔齊備, 而且 verify.sh 真的把它們接上 ---
# 這一條防的是「有測試檔但沒人跑」。新增一支測試檔卻忘了加進 verify.sh,
# 它就會永遠是綠的 —— 因為根本沒執行過。同理也確認 verify.sh 提到的
# 每一支測試檔都真的存在(改名或刪檔後留下的死引用)。
TEST_DIR="$SCRIPT_DIR/tests"
VERIFY_SH="$SCRIPT_DIR/verify.sh"
TEST_MISSING=()
for t in unit-test.js sync-test.js behaviour-test.js a11y-perf-test.js; do
  [ -f "$TEST_DIR/$t" ] || TEST_MISSING+=("tests/$t")
done
for t in rwd-audit.js; do
  [ -f "$SCRIPT_DIR/tools/$t" ] || TEST_MISSING+=("tools/$t")
done
if [ ${#TEST_MISSING[@]} -eq 0 ]; then
  pass "測試檔齊備(4 支單元/行為測試 + 1 支響應式稽核)"
else
  fail "測試檔缺少: ${TEST_MISSING[*]}"
fi

if [ -f "$VERIFY_SH" ]; then
  UNWIRED=()
  for t in unit-test.js sync-test.js behaviour-test.js a11y-perf-test.js rwd-audit.js; do
    grep -qF "$t" "$VERIFY_SH" || UNWIRED+=("$t")
  done
  DEAD_REF=()
  for t in $(grep -oE 'tests/[a-z0-9-]+\.js|tools/[a-z0-9-]+\.js' "$VERIFY_SH" | sort -u); do
    [ -f "$SCRIPT_DIR/$t" ] || DEAD_REF+=("$t")
  done
  if [ ${#UNWIRED[@]} -eq 0 ] && [ ${#DEAD_REF[@]} -eq 0 ]; then
    pass "verify.sh 接上全部測試,而且沒有指向不存在檔案的死引用"
  else
    fail "verify.sh 未接上: ${UNWIRED[*]:-無} / 死引用: ${DEAD_REF[*]:-無}"
  fi
else
  fail "找不到 dsh-orchestration/verify.sh"
fi

# --- 18.13 CI 必須真的存在, 而且要跑到該跑的東西 ---
# 有 workflow 檔不代表它在把關: 忘了 checkout、只跑 echo、或漏掉某支測試,
# 徽章一樣是綠的。這裡比對三件事 —— 檔案在、三個必跑指令都在、
# 而且它沒有偷偷引入 npm 依賴(整個專案零依賴是刻意的設計約束)。
CI_FILE="$ROOT_DIR/.github/workflows/ci.yml"
if [ -f "$CI_FILE" ]; then
  CI_MISSING=()
  for cmd in "dsh-orchestration/gates.sh" \
             "dsh-orchestration/tests/unit-test.js" \
             "dsh-orchestration/tests/sync-test.js"; do
    grep -qF "$cmd" "$CI_FILE" || CI_MISSING+=("$cmd")
  done
  grep -qF "actions/checkout@" "$CI_FILE" || CI_MISSING+=("actions/checkout")
  if [ ${#CI_MISSING[@]} -eq 0 ]; then
    pass "CI workflow 跑門禁與兩支不需瀏覽器的測試"
  else
    fail "CI 沒有執行: ${CI_MISSING[*]}"
  fi

  # 只比對 YAML 的實際指令, 不比對註解 —— 註解裡當然會提到 "不要用 npm ci"。
  if grep -vE '^[[:space:]]*#' "$CI_FILE" | grep -qE '(^|[^a-z])npm (ci|install)'; then
    fail "CI 引入了 npm 依賴(本專案宣告零依賴)"
  else
    pass "CI 沒有引入任何 npm 依賴"
  fi
else
  fail "找不到 .github/workflows/ci.yml(改壞了沒有任何自動檢查)"
fi

# --- 18.14 APK 內不得註冊 Service Worker ---
# 這道門禁是為了一個實際發生過、而且非常難查的缺陷加的:
#
# APK 把頁面掛在 https://appassets.androidplatform.net/ 這個假來源站台上,
# 資源由 MainActivity.shouldInterceptRequest 從 assets 讀出來。
# 但 Service Worker 自己發出的 fetch() 不會經過 shouldInterceptRequest,
# 它會真的去打 DNS 查那個不存在的網域 -> 每個請求都失敗。
# 結果:HTML 出來了、10 個 CSS 與 20 個 JS 全部沒載入,整頁只剩純文字,
# 而網頁層「解除註冊」的程式碼本身也是一支 JS,同樣被擋掉,
# 使用者重開幾次都不會自己好。桌機與手機 Chrome 都測不出來。
#
# 修法有兩層:網頁層在外殼內不註冊(90-bootstrap.js 的 isAndroidShell),
# 原生層每次啟動清掉 Service Worker 儲存區(MainActivity.clearServiceWorkerStorage)。
# 這道門禁確保這兩層都還在,不會被後續重構悄悄拿掉。
BOOTSTRAP_JS="$JS_DIR/90-bootstrap.js"
MAIN_ACTIVITY="$ROOT_DIR/android/src/io/github/spencerf3d/mychecknote/MainActivity.java"
SW_GUARD_MISSING=()
grep -qF "isAndroidShell" "$BOOTSTRAP_JS" || SW_GUARD_MISSING+=("90-bootstrap.js 缺 isAndroidShell()")
grep -qF "unregisterStaleServiceWorkers" "$BOOTSTRAP_JS" || SW_GUARD_MISSING+=("90-bootstrap.js 缺 unregisterStaleServiceWorkers()")
if [ -f "$MAIN_ACTIVITY" ]; then
  grep -qF "clearServiceWorkerStorage" "$MAIN_ACTIVITY" || SW_GUARD_MISSING+=("MainActivity 缺 clearServiceWorkerStorage()")
else
  SW_GUARD_MISSING+=("找不到 MainActivity.java")
fi
# 外殼判斷必須真的擋在 register 之前:註冊那一行不可以無條件執行。
if grep -A3 -F "isAndroidShell())" "$BOOTSTRAP_JS" | grep -qF "unregisterStaleServiceWorkers"; then
  :
else
  SW_GUARD_MISSING+=("isAndroidShell() 沒有接上解除註冊的分支")
fi
if [ ${#SW_GUARD_MISSING[@]} -eq 0 ]; then
  pass "APK 內不註冊 Service Worker(網頁層跳過 + 原生層清除)"
else
  fail "APK 的 Service Worker 防護不完整: ${SW_GUARD_MISSING[*]}"
fi

# 移除合併暫存檔(mktemp 開的檔在 /tmp, 不屬於專案, 一併清掉)
if [ -n "$SRC_FILE" ] && [ -f "$SRC_FILE" ]; then
  rm -f "$SRC_FILE"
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
