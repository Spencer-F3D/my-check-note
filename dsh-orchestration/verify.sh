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

# ---- 環境前置檢查:能不能真的啟動瀏覽器 ----
# 三支測試都要 spawn 一個 Chromium。某些環境(沙箱、受限 CI)會讓 Node 的
# spawn() 直接回 EPERM,連 cmd.exe 都開不起來 —— 那不是程式缺陷,
# 也不該被算成「驗證失敗」,否則永遠分不清是程式壞了還是機器不對。
# 這裡先探測一次,不可用就整段標成 SKIP。
CHROME_PROBE="$(
  "$NODE" -e '
    const {spawnSync} = require("child_process");
    const r = spawnSync(process.platform === "win32" ? "cmd.exe" : "true",
                        process.platform === "win32" ? ["/c","exit","0"] : [],
                        {timeout: 5000});
    if (r.error) { console.log("NOPERM " + r.error.code); process.exit(0); }
    const fs = require("fs");
    const cands = [
      process.env.PUPPETEER_EXECUTABLE_PATH,
      "C:/Users/user/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe",
      "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"
    ].filter(Boolean);
    const found = cands.find(p => { try { return fs.existsSync(p); } catch (e) { return false; } });
    console.log(found ? ("OK " + found) : "NOCHROME");
  ' 2>/dev/null
)"

BROWSER_OK=0
case "$CHROME_PROBE" in
  OK*) BROWSER_OK=1 ;;
esac

if [ "$BROWSER_OK" -eq 1 ]; then
  echo "瀏覽器探測: $CHROME_PROBE"
else
  echo ""
  echo "=============================================================="
  echo "  瀏覽器不可用($CHROME_PROBE) —— 第 4~5 階段將標為 SKIP"
  echo "=============================================================="
  echo "  spawn() 被環境阻擋(EPERM)或找不到 Chromium 執行檔。"
  echo "  這是環境限制,不是程式缺陷;gates.sh、unit-test.js 與 sync-test.js 不需瀏覽器,仍會完整執行。"
  echo "  要用真實瀏覽器驗證時,請設定 PUPPETEER_EXECUTABLE_PATH 或在一般桌面環境執行。"
fi

run_stage "1/5 靜態門禁 (gates.sh, 18 個 Gate)" bash dsh-orchestration/gates.sh
run_stage "2/5 純函式單元測試 (unit-test.js, 95 項)" "$NODE" dsh-orchestration/tests/unit-test.js
run_stage "3/5 同步合併單元測試 (sync-test.js, 71 項)" "$NODE" dsh-orchestration/tests/sync-test.js

if [ "$BROWSER_OK" -eq 1 ]; then
  run_stage "4/5 行為測試 (behaviour-test.js, 124 項)" "$NODE" dsh-orchestration/tests/behaviour-test.js
  run_stage "4b/5 無障礙與效能 (a11y-perf-test.js, 9 項)" "$NODE" dsh-orchestration/tests/a11y-perf-test.js
  # 響應式稽核會用真實的 Chromium 逐一量 12 種尺寸,需要圖形化瀏覽器,
  # 它檢查的是「實際算出來的版面」而不是原始碼字串,只能真跑。
  run_stage "5/5 響應式尺寸稽核 (rwd-audit.js, 12 尺寸 + 4 對話框)" "$NODE" dsh-orchestration/tools/rwd-audit.js
else
  echo ""
  echo "--- 4/5 行為測試: SKIPPED (瀏覽器不可用)"
  echo "--- 4b/5 無障礙與效能: SKIPPED (瀏覽器不可用)"
  echo "--- 5/5 響應式尺寸稽核: SKIPPED (瀏覽器不可用)"
  SKIPPED="$CHROME_PROBE"
fi

echo ""
echo "=============================================================="
if [ -z "$FAILED" ]; then
  echo "  全部可執行的階段通過"
  if [ -n "${SKIPPED:-}" ]; then
    echo "  跳過: 第 4~5 階段(需要瀏覽器,$SKIPPED)"
  fi
  exit 0
else
  echo "  以下階段失敗:$FAILED"
  if [ -n "${SKIPPED:-}" ]; then
    echo "  另有跳過: 第 4~5 階段(需要瀏覽器,$SKIPPED)"
  fi
  exit 1
fi
