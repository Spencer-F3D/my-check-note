#!/usr/bin/env bash
# 全部驗證入口 —— 依序跑靜態門禁、行為測試、無障礙與效能測試。
#
#   用法: bash dsh-orchestration/verify.sh
#
# 退出碼: 0 = 全部通過; 1 = 有任一階段失敗。
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1

# 找一個可用的 node (PATH 內沒有時退回已知安裝位置)
NODE="$(command -v node 2>/dev/null || true)"
if [ -z "$NODE" ]; then
  for cand in \
    "/c/Users/user/Tools/node/node-v24.22.1-win-x64/node.exe" \
    "/c/Program Files/nodejs/node.exe"; do
    if [ -x "$cand" ]; then NODE="$cand"; break; fi
  done
fi
if [ -z "$NODE" ]; then
  echo "找不到 node,無法執行驗證。" >&2
  exit 1
fi

FAILED=""

run_stage() {
  local label="$1"; shift
  echo ""
  echo "=============================================================="
  echo "  $label"
  echo "=============================================================="
  if "$@"; then
    echo "--- $label: OK"
  else
    echo "--- $label: FAILED (exit $?)"
    FAILED="$FAILED
  - $label"
  fi
}

# 項數標籤只是給人看的提示, 實際數字由各階段自己印出來。
run_stage "1/4 靜態門禁 (gates.sh, 18 個 Gate)" bash dsh-orchestration/gates.sh
run_stage "2/4 行為測試 (behaviour-test.js, 117 項)" "$NODE" dsh-orchestration/tests/behaviour-test.js
run_stage "3/4 無障礙與效能 (a11y-perf-test.js, 9 項)" "$NODE" dsh-orchestration/tests/a11y-perf-test.js
# 響應式稽核會用真實的 Chromium 逐一量 12 種尺寸,需要圖形化瀏覽器,
# 因此在沒有 Chromium 的環境(例如純 CI container)會失敗 —— 這是刻意的,
# 它檢查的是「實際算出來的版面」而不是原始碼字串,只能真跑。
run_stage "4/4 響應式尺寸稽核 (rwd-audit.js, 12 尺寸 + 4 對話框)" "$NODE" dsh-orchestration/tools/rwd-audit.js

echo ""
echo "=============================================================="
if [ -z "$FAILED" ]; then
  echo "  全部驗證通過"
  exit 0
else
  echo "  以下階段失敗:$FAILED"
  exit 1
fi
