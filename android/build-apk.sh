#!/bin/bash
#
# build-apk.sh — 學生任務看板 (my-check-note) 的 Android 打包腳本
#
#   bash android/build-apk.sh
#
# 從專案根目錄執行。產出 dist/my-check-note-<version>.apk。
#
# 這台機器沒有 gradle,所以整條建置鏈直接呼叫 build-tools 的原始工具:
#   javac -> d8 -> aapt2 link -> aapt add -> zipalign -> apksigner
#
# 刻意「不」使用 `set -e`:
#   set -e 搭配 && 串接會在失敗時靜默地停在中間,看不出是哪一步掛掉。
#   這裡改成每一步都自己檢查退出碼,失敗時明確印出步驟名稱與原因。
#   只保留 `set -u`(未定義變數視為錯誤),那一類 bug 通常是打錯字。
#
set -u

# ==================== 路徑 ====================

# 腳本自己所在的位置,讓它從哪裡被呼叫都能運作。
ANDROID_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$ANDROID_DIR/.." && pwd)"

# 以 MSYS 風格 (/c/...) 表示,因為下面的 java/aapt2 都是原生 Windows 程式,
# MSYS 會自動把這種路徑轉成 Windows 路徑;實測可用(見 _apk_smoke_test.sh)。
#
# 但 ANDROID_HOME 在這台機器上是設成 Windows 格式 (C:\Users\...\Sdk),
# 反斜線在 bash 裡不是分隔符,`"$SDK"/build-tools/*/` 這種 glob 會直接失效。
# 所以先正規化成 MSYS 路徑再往下用:優先用 cygpath,沒有就自己轉。
to_posix_path() {
  local p="$1"
  case "$p" in
    '') echo "" ; return ;;
  esac
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -u "$p" 2>/dev/null && return
  fi
  # 手動轉:C:\foo\bar 或 C:/foo/bar -> /c/foo/bar
  case "$p" in
    [A-Za-z]:[\\/]*)
      local drive rest
      drive="$(printf '%s' "$p" | cut -c1 | tr 'A-Z' 'a-z')"
      rest="$(printf '%s' "$p" | cut -c3- | tr '\\' '/')"
      # 去掉重複的前導斜線
      while [ "${rest#/}" != "$rest" ]; do rest="${rest#/}"; done
      printf '/%s/%s\n' "$drive" "$rest"
      ;;
    *) printf '%s\n' "$p" ;;
  esac
}

SDK="$(to_posix_path "${ANDROID_HOME:-/c/Users/user/Android/Sdk}")"

BUILD="$ANDROID_DIR/build"
STAGE="$BUILD/stage"          # 建置過程中的暫存
ASSETS="$STAGE/assets"        # 會被放進 APK 的 assets/
STAGED_RES="$STAGE/res"       # res/ 的副本(替換版本字串用)
CLASSES="$BUILD/classes"
DEX="$BUILD/dex"
RES_ZIP="$BUILD/compiled-res.zip"
BASE_APK="$BUILD/base.apk"
UNALIGNED_APK="$BUILD/unaligned.apk"
ALIGNED_APK="$BUILD/aligned.apk"
SIGNED_APK="$BUILD/signed.apk"

DIST="$PROJECT_ROOT/dist"
KEYSTORE="$ANDROID_DIR/debug.keystore"
MANIFEST="$ANDROID_DIR/AndroidManifest.xml"
RES_SRC="$ANDROID_DIR/res"
JAVA_SRC="$ANDROID_DIR/src/io/github/spencerf3d/mychecknote/MainActivity.java"
CONFIG_JS="$PROJECT_ROOT/src/js/00-config.js"

# 這兩個是固定的產品規格,不是從環境推導出來的。
MIN_SDK=24
TARGET_SDK=35
PACKAGE_NAME="io.github.spencerf3d.mychecknote"
FALLBACK_VERSION="1.3.1"

# ==================== 輸出輔助 ====================

STEP_N=0
step() {
  STEP_N=$((STEP_N + 1))
  printf '\n[%d/11] %s\n' "$STEP_N" "$1"
}

info() { printf '      %s\n' "$1"; }
warn() { printf '  !   %s\n' "$1"; }

die() {
  printf '\n' >&2
  printf '  X  建置失敗於「%s」\n' "$1" >&2
  if [ $# -gt 1 ] && [ -n "${2:-}" ]; then
    printf '     %s\n' "$2" >&2
  fi
  printf '\n  暫存目錄保留供除錯: %s\n\n' "$BUILD" >&2
  exit 1
}

# 執行一個步驟,失敗就把描述印出來。用 "$@" 傳遞,避免 eval。
run() {
  local desc="$1"
  shift
  "$@"
  local rc=$?
  if [ $rc -ne 0 ]; then
    die "$desc" "指令失敗 (exit $rc): $*"
  fi
}

# ==================== 前置檢查 ====================

step "檢查工具鏈"

command -v javac >/dev/null 2>&1 || die "找不到 javac" "請確認 JDK 21 已安裝且在 PATH 上"
info "javac: $(command -v javac)"

command -v java >/dev/null 2>&1 || die "找不到 java" "apksigner 與 d8 都需要 java"
command -v keytool >/dev/null 2>&1 || die "找不到 keytool" "簽章用的 keystore 產生需要 keytool"

[ -d "$SDK" ] || die "找不到 Android SDK" "路徑: $SDK (可用 ANDROID_HOME 覆寫)"

# 挑「最高」的 build-tools 與 platform。sort -V 做版本排序,
# 這樣日後裝了 37.0.0 / android-37 不用改腳本。
BT=""
if [ -d "$SDK/build-tools" ]; then
  BT="$(ls -d "$SDK"/build-tools/*/ 2>/dev/null | sed 's:/*$::' | sort -V | tail -n 1)"
fi
[ -n "$BT" ] || die "找不到 build-tools" "在 $SDK/build-tools 底下沒有任何版本"

PLATFORM_DIR=""
if [ -d "$SDK/platforms" ]; then
  PLATFORM_DIR="$(ls -d "$SDK"/platforms/android-*/ 2>/dev/null | sed 's:/*$::' | sort -V | tail -n 1)"
fi
[ -n "$PLATFORM_DIR" ] || die "找不到 platforms/android-*" "在 $SDK/platforms 底下沒有任何平台"

PLATFORM="$PLATFORM_DIR/android.jar"

info "SDK:        $SDK"
info "build-tools: $(basename "$BT")"
info "platform:    $(basename "$PLATFORM_DIR")"

# 必要工具逐一確認,缺哪個就講哪個,不要讓它跑到一半才炸。
[ -x "$BT/aapt2.exe" ] || [ -f "$BT/aapt2.exe" ] || die "缺少 aapt2" "$BT/aapt2.exe"
[ -f "$BT/aapt.exe" ] || die "缺少 aapt" "$BT/aapt.exe"
[ -f "$BT/zipalign.exe" ] || die "缺少 zipalign" "$BT/zipalign.exe"
[ -f "$BT/lib/d8.jar" ] || die "缺少 d8.jar" "$BT/lib/d8.jar"
[ -f "$BT/lib/apksigner.jar" ] || die "缺少 apksigner.jar" "$BT/lib/apksigner.jar"
[ -f "$PLATFORM" ] || die "缺少 android.jar" "$PLATFORM"
[ -f "$MANIFEST" ] || die "缺少 AndroidManifest.xml" "$MANIFEST"
[ -f "$JAVA_SRC" ] || die "缺少 MainActivity.java" "$JAVA_SRC"

info "aapt2 / aapt / zipalign / d8.jar / apksigner.jar 均在"

# ==================== 版本 ====================

step "決定版本 (單一來源: src/js/00-config.js)"

APP_VERSION=""
if [ -f "$CONFIG_JS" ]; then
  # 只抓 `const APP_VERSION = '...'` 這一行,不吃掉整份檔案。
  APP_VERSION="$(sed -n "s/^[[:space:]]*const APP_VERSION[[:space:]]*=[[:space:]]*'\([^']*\)'.*/\1/p" "$CONFIG_JS" | head -n 1)"
fi
VERSION_SOURCE="$CONFIG_JS"

if [ -z "$APP_VERSION" ]; then
  warn "無法從 src/js/00-config.js 讀到 APP_VERSION,退回 $FALLBACK_VERSION"
  APP_VERSION="$FALLBACK_VERSION"
  VERSION_SOURCE="(內建預設值)"
fi

# 發行前的臨時覆寫。正常情況下不需要,只有在「web 層還沒把
# 00-config.js 的版本升上去、但 APK 已經要出某個版本」時才用。
if [ -n "${MYCHECKNOTE_VERSION:-}" ]; then
  info "MYCHECKNOTE_VERSION 覆寫生效: $APP_VERSION -> $MYCHECKNOTE_VERSION"
  APP_VERSION="$MYCHECKNOTE_VERSION"
  VERSION_SOURCE="MYCHECKNOTE_VERSION 環境變數"
fi

# versionCode = major*10000 + minor*100 + patch
#   1.2.0 -> 10200   1.1.3 -> 10103
# 這樣 versionCode 單調遞增,也直接看得出對應的語意版本。
derive_version_code() {
  local v="$1" major minor patch
  IFS=. read -r major minor patch _ <<<"$v"
  case "$major" in '' | *[!0-9]*) return 1 ;; esac
  case "${minor:-0}" in *[!0-9]*) return 1 ;; esac
  case "${patch:-0}" in *[!0-9]*) return 1 ;; esac
  echo $(( major * 10000 + ${minor:-0} * 100 + ${patch:-0} ))
}

VERSION_CODE="$(derive_version_code "$APP_VERSION")"
if [ -z "$VERSION_CODE" ]; then
  warn "版本字串 '$APP_VERSION' 不是 X.Y.Z 形式,versionCode 退回由 $FALLBACK_VERSION 推導"
  APP_VERSION="$FALLBACK_VERSION"
  VERSION_CODE="$(derive_version_code "$FALLBACK_VERSION")"
  [ -n "$VERSION_CODE" ] || die "無法推導 versionCode" "版本: $APP_VERSION"
fi

FINAL_APK="$DIST/my-check-note-$APP_VERSION.apk"

info "versionName: $APP_VERSION  (來源: $VERSION_SOURCE)"
info "versionCode: $VERSION_CODE"

# ==================== 清理 ====================

step "清理暫存目錄"

# 每次都從乾淨的狀態開始,確保產出可重現(idempotent)。
if [ -d "$BUILD" ]; then
  rm -rf "$BUILD" || die "無法清除舊的暫存目錄" "$BUILD"
fi
run "建立暫存目錄" mkdir -p "$ASSETS" "$STAGED_RES" "$CLASSES" "$DEX" "$DIST"
info "已清除並重建 $BUILD"

# ==================== 收集 web 資源 ====================

step "收集 web 資源到 assets/"

[ -f "$PROJECT_ROOT/index.html" ] || die "找不到 index.html" "$PROJECT_ROOT/index.html"
run "複製 index.html" cp "$PROJECT_ROOT/index.html" "$ASSETS/index.html"
info "index.html"

# 整個 src/ 樹(含 src/css/、src/js/,以及日後若出現的 src/icons/)。
# src/icons/ 就在 src/ 底下,會被這裡一併帶走。
if [ -d "$PROJECT_ROOT/src" ]; then
  run "複製 src/ 樹" cp -R "$PROJECT_ROOT/src" "$ASSETS/src"
  info "src/ ($(find "$ASSETS/src" -type f | wc -l | tr -d ' ') 個檔案)"
else
  die "找不到 src/ 目錄" "$PROJECT_ROOT/src"
fi

# 這兩個由 web 層負責產生,可能還不存在 —— 存在就一定要打包進去,
# 不存在就警告後跳過,不要讓整個建置失敗。
for extra in sw.js manifest.webmanifest; do
  if [ -f "$PROJECT_ROOT/$extra" ]; then
    run "複製 $extra" cp "$PROJECT_ROOT/$extra" "$ASSETS/$extra"
    info "$extra"
  else
    warn "$extra 還不存在,跳過(APK 仍可運作,只是沒有 PWA 那層快取/manifest)"
  fi
done

# src/icons/ 若存在但不在 src/ 底下(理論上不會)也補一次。
if [ -d "$PROJECT_ROOT/src/icons" ] && [ ! -d "$ASSETS/src/icons" ]; then
  run "複製 src/icons/" cp -R "$PROJECT_ROOT/src/icons" "$ASSETS/src/icons"
  info "src/icons/"
fi

# 保險:index.html 必須真的在 assets 根目錄,否則 WebView 一開就 404。
[ -f "$ASSETS/index.html" ] || die "assets/index.html 不存在" "收集階段有問題"

# ==================== 資源 ====================

step "編譯 Android 資源 (aapt2 compile)"

# 版本號寫進 staging 的 manifest 副本,不動原始檔。
# (aapt2 link 的 --version-code/--version-name 也能注入,但直接改副本
#  最直觀,而且 dump badging 的結果跟檔案內容一定一致。)
run "複製 manifest 到 staging" cp "$MANIFEST" "$STAGE/AndroidManifest.xml"

# 用 sed 在 <manifest ...> 的屬性區插入 versionCode/versionName。
# 原始 manifest 沒有這兩個屬性(aapt2 會用 flags 補),這裡改成顯式注入。
python - "$STAGE/AndroidManifest.xml" "$VERSION_CODE" "$APP_VERSION" <<'PY' || die "寫入版本到 manifest 失敗"
import re
import sys

path, code, name = sys.argv[1], sys.argv[2], sys.argv[3]
with open(path, "r", encoding="utf-8") as f:
    text = f.read()

# 已經有就換掉,沒有就在 <manifest 標籤的屬性區補上。
if "android:versionCode=" in text:
    text = re.sub(r'android:versionCode="[^"]*"', 'android:versionCode="%s"' % code, text, count=1)
    text = re.sub(r'android:versionName="[^"]*"', 'android:versionName="%s"' % name, text, count=1)
else:
    text = re.sub(
        r'(<manifest\b[^>]*?)(\s*>)',
        r'\1 android:versionCode="%s" android:versionName="%s"\2' % (code, name),
        text,
        count=1,
        flags=re.S,
    )

with open(path, "w", encoding="utf-8") as f:
    f.write(text)
PY
info "versionCode=$VERSION_CODE versionName=$APP_VERSION 已寫入 manifest"

# res/ 整包複製到 staging 再編譯,保持原始 android/res 乾淨。
run "複製 res/ 到 staging" cp -R "$RES_SRC/." "$STAGED_RES/"

# 點陣圖示(API 24/25 沒有 adaptive icon,一定要有 PNG)。
# 已經有就用現成的;沒有的話嘗試用 Pillow 產生。
NEED_PNG=0
for f in mipmap-mdpi mipmap-hdpi mipmap-xhdpi mipmap-xxhdpi mipmap-xxxhdpi; do
  [ -f "$STAGED_RES/$f/ic_launcher.png" ] || NEED_PNG=1
done
if [ $NEED_PNG -eq 1 ]; then
  if command -v python >/dev/null 2>&1 && [ -f "$ANDROID_DIR/make-icons.py" ]; then
    info "缺少點陣圖示,嘗試用 make-icons.py 產生..."
    python "$ANDROID_DIR/make-icons.py" >/dev/null 2>&1
    rc=$?
    if [ $rc -ne 0 ]; then
      warn "make-icons.py 失敗(可能沒裝 Pillow);只有 API 26+ 會有圖示"
    else
      # 重新複製一次,把剛產生的 PNG 帶進 staging。
      rm -rf "$STAGED_RES"
      run "重新複製 res/ 到 staging" mkdir -p "$STAGED_RES"
      run "重新複製 res/ 到 staging" cp -R "$RES_SRC/." "$STAGED_RES/"
      info "點陣圖示已產生"
    fi
  else
    warn "找不到 python 或 make-icons.py;只有 API 26+ 會有圖示"
  fi
fi

# --dir 會遞迴掃描 res 底下的所有資源。--no-crunch 略過 PNG 重新壓縮,
# 我們自己產的 PNG 已經是最佳化過的,再壓一次沒意義又慢。
run "aapt2 compile" "$BT/aapt2.exe" compile \
  --dir "$STAGED_RES" \
  --no-crunch \
  -o "$RES_ZIP"
[ -f "$RES_ZIP" ] || die "aapt2 compile 沒有產出" "$RES_ZIP"
info "compiled-res.zip ($(wc -c < "$RES_ZIP" | tr -d ' ') bytes)"

# ==================== 編譯 Java ====================

step "編譯 Java (javac -> d8)"

# JDK 21 的 javac 不允許 -source 11 搭配 -bootclasspath
# (會報 "option --boot-class-path not allowed with target 11")。
# 只有 -source 8 / -target 8 這個組合還接受 -bootclasspath,
# 所以固定用 8。-Xlint:-options 把「source 8 已過時」的警告壓掉。
#
# javac 仍會印出 4 個 deprecation note,那是預期中的,不要「順手修掉」:
#   WebSettings.setDatabaseEnabled  — 規格明確要求啟用
#   WebViewClient.shouldInterceptRequest(WebView, String) — 給 API 24 用的舊多載
#   Activity.onBackPressed          — 規格明確要求覆寫
# 這些在新 API 上都有替代寫法,但替代品在 minSdk 24 上不相容或有行為差異。
run "javac 編譯 MainActivity.java" javac \
  -source 8 -target 8 \
  -bootclasspath "$PLATFORM" \
  -Xlint:-options \
  -d "$CLASSES" \
  "$JAVA_SRC"

CLASS_COUNT="$(find "$CLASSES" -name '*.class' | wc -l | tr -d ' ')"
[ "$CLASS_COUNT" -gt 0 ] || die "javac 沒有產出任何 .class" "$CLASSES"
info "產生 $CLASS_COUNT 個 .class"

# d8 把 class 轉成 dex。--min-api 要跟 minSdk 一致。
run "d8 轉 dex" java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 \
  --min-api "$MIN_SDK" \
  --output "$DEX" \
  $(find "$CLASSES" -name '*.class')

[ -f "$DEX/classes.dex" ] || die "d8 沒有產出 classes.dex" "$DEX/classes.dex"
info "classes.dex ($(wc -c < "$DEX/classes.dex" | tr -d ' ') bytes)"

# ==================== 連結 APK ====================

step "連結 APK (aapt2 link)"

# 編譯好的資源要以「位置參數」傳給 link。
# 注意:`-R` 是 overlay 語意(要求資源必須覆寫既有項目),用 -R 會得到
# "resource ... does not override an existing resource" 的錯誤。
run "aapt2 link" "$BT/aapt2.exe" link \
  -o "$BASE_APK" \
  -I "$PLATFORM" \
  --manifest "$STAGE/AndroidManifest.xml" \
  "$RES_ZIP" \
  -A "$ASSETS" \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" \
  --version-name "$APP_VERSION"

[ -f "$BASE_APK" ] || die "aapt2 link 沒有產出 APK" "$BASE_APK"
info "base.apk ($(wc -c < "$BASE_APK" | tr -d ' ') bytes)"

# ==================== 加 dex ====================

step "加入 classes.dex (aapt add)"

run "複製 base.apk" cp "$BASE_APK" "$UNALIGNED_APK"
run "複製 classes.dex" cp "$DEX/classes.dex" "$BUILD/classes.dex"

# aapt add 認的是相對路徑,所以要 cd 進去再跑。
(
  cd "$BUILD" && "$BT/aapt.exe" add unaligned.apk classes.dex
) >/dev/null 2>&1
rc=$?
[ $rc -eq 0 ] || die "aapt add 加入 classes.dex 失敗" "exit $rc"
info "classes.dex 已加入 unaligned.apk"

# ==================== 對齊 ====================

step "zipalign 對齊"

# 4 bytes 對齊。-f 覆寫既有輸出(我們每次都是全新目錄,保險用)。
run "zipalign" "$BT/zipalign.exe" -f 4 "$UNALIGNED_APK" "$ALIGNED_APK"
[ -f "$ALIGNED_APK" ] || die "zipalign 沒有產出" "$ALIGNED_APK"
info "aligned.apk ($(wc -c < "$ALIGNED_APK" | tr -d ' ') bytes)"

# ==================== 簽章 ====================

step "簽章 (apksigner)"

# 重用既有的 debug.keystore;沒有才產生。
# 金鑰遺失會導致「同一個 package 無法覆蓋安裝」,所以絕對不要每次重新產生。
if [ -f "$KEYSTORE" ]; then
  info "沿用既有的 android/debug.keystore"
else
  info "找不到 keystore,產生 android/debug.keystore ..."
  run "產生 debug.keystore" keytool -genkeypair \
    -keystore "$KEYSTORE" \
    -storepass android -keypass android \
    -alias debug \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=My Check Note, O=SpencerF3D, C=TW"
  [ -f "$KEYSTORE" ] || die "keystore 沒有被建立" "$KEYSTORE"
fi

run "apksigner sign" java -jar "$BT/lib/apksigner.jar" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --out "$SIGNED_APK" \
  "$ALIGNED_APK"

[ -f "$SIGNED_APK" ] || die "apksigner 沒有產出" "$SIGNED_APK"

# 簽完立刻驗,不要等到交付才發現簽章有問題。
run "apksigner verify" java -jar "$BT/lib/apksigner.jar" verify "$SIGNED_APK"

# ==================== 交付 ====================

step "輸出成品"

run "輸出到 dist/" cp "$SIGNED_APK" "$FINAL_APK"
[ -f "$FINAL_APK" ] || die "成品沒有出現在 dist/" "$FINAL_APK"

# 從成品本身讀回資訊,確保摘要講的是「檔案裡真的有的東西」,
# 而不是我們以為寫進去的東西。
BADGING="$("$BT/aapt.exe" dump badging "$FINAL_APK" 2>/dev/null | tr -d '\r')"
PKG_LINE="$(printf '%s\n' "$BADGING" | grep -m1 '^package:')"
SDK_LINE="$(printf '%s\n' "$BADGING" | grep -m1 '^sdkVersion:')"
TSDK_LINE="$(printf '%s\n' "$BADGING" | grep -m1 '^targetSdkVersion:')"
PERM_LINES="$(printf '%s\n' "$BADGING" | grep '^uses-permission:' || true)"
PERM_COUNT="$(printf '%s' "$PERM_LINES" | grep -c 'uses-permission' || true)"

# 從 package 行抓出實際的 versionName/versionCode。
ACTUAL_NAME="$(printf '%s\n' "$PKG_LINE" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p")"
ACTUAL_CODE="$(printf '%s\n' "$PKG_LINE" | sed -n "s/.*versionCode='\([^']*\)'.*/\1/p")"

SIZE_BYTES="$(wc -c < "$FINAL_APK" | tr -d ' ')"
SIZE_HUMAN="$(awk -v b="$SIZE_BYTES" 'BEGIN {
  if (b >= 1048576) printf "%.2f MB", b / 1048576;
  else if (b >= 1024) printf "%.1f KB", b / 1024;
  else printf "%d B", b;
}')"

# 清掉暫存(成功才清;失敗時上面的 die 會保留供除錯)。
rm -rf "$BUILD" >/dev/null 2>&1

# 印給人看的安裝指令用 Windows 路徑(使用者是在 cmd/PowerShell 裡貼上的),
# 內部運算仍用 MSYS 路徑。
to_win_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1" 2>/dev/null && return
  fi
  printf '%s\n' "$1"
}
ADB_BIN="$(to_win_path "$SDK/platform-tools/adb.exe")"
APK_BIN="$(to_win_path "$FINAL_APK")"

cat <<EOF

================================================================
  建置完成
================================================================
  成品          $(basename "$FINAL_APK")
  路徑          $APK_BIN
  大小          $SIZE_HUMAN ($SIZE_BYTES bytes)
----------------------------------------------------------------
  package       $PACKAGE_NAME
  versionName   $ACTUAL_NAME
  versionCode   $ACTUAL_CODE
  minSdk        ${SDK_LINE#sdkVersion:}
  targetSdk     ${TSDK_LINE#targetSdkVersion:}
  權限          $PERM_COUNT 個
$(if [ -n "$PERM_LINES" ]; then printf '%s\n' "$PERM_LINES" | sed 's/^/                /'; fi)
----------------------------------------------------------------
  安裝(裝置需開啟 USB 偵錯、且 adb devices 看得到):
    "$ADB_BIN" install -r "$APK_BIN"

  若已安裝舊版且簽章不同,改用:
    "$ADB_BIN" uninstall $PACKAGE_NAME
    "$ADB_BIN" install "$APK_BIN"
================================================================
EOF

# 最後一道自我檢查:規格要求的三個關鍵字串。不符合就報錯,不要讓它靜默通過。
FAILED_CHECK=""
[ "$ACTUAL_NAME" = "$APP_VERSION" ] || FAILED_CHECK="versionName 不符(檔案內: '$ACTUAL_NAME',預期: '$APP_VERSION')"
if [ -z "$FAILED_CHECK" ] && [ "$ACTUAL_CODE" != "$VERSION_CODE" ]; then
  FAILED_CHECK="versionCode 不符(檔案內: '$ACTUAL_CODE',預期: '$VERSION_CODE')"
fi
if [ -z "$FAILED_CHECK" ] && [ "$PERM_COUNT" != "1" ]; then
  FAILED_CHECK="權限數量應為 1,實際為 $PERM_COUNT"
fi
if [ -n "$FAILED_CHECK" ]; then
  die "成品自我檢查未通過" "$FAILED_CHECK"
fi

echo "  ✓ 自我檢查通過:版本、權限數量皆符合規格"
echo ""

exit 0
