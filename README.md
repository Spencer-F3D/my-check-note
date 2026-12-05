# 學生任務看板 V1.3.1

一個給學生用的單頁任務看板。把測驗溫習、比賽、報告、功課放進同一個看板，
回答三個每天都會遇到的問題：**現在該先做哪一個**、**這週還有多滿**、**哪件事快到期了**。

資料只存在自己這台裝置的瀏覽器（`localStorage`），不上傳、不需要帳號。

---

## 線上版本

**https://spencer-f3d.github.io/my-check-note/**

直接在瀏覽器打開就能用，手機、平板、桌機都適用，不需要安裝任何東西。
資料同樣只存在你自己的瀏覽器裡。

---

## 快速開始

三種用法都行：

1. **線上下載即用** —— 開啟上面的網址。
2. **本機使用** —— 直接用瀏覽器打開 `index.html`。不需要伺服器、不需要安裝、不需要建置。
3. **Android APK** —— 側載 `dist/my-check-note-1.3.1.apk`（見下方「Android 安裝」）。

```
雙擊 index.html
```

想跑完整驗證（門禁 + 行為測試 + 無障礙/效能）：

```bash
bash dsh-orchestration/verify.sh
```

需要 `node`（測試用 Node 24 內建 WebSocket 直連 Chrome DevTools Protocol，不需要 puppeteer）
與本機的 Chromium。Chromium 路徑可用環境變數 `PUPPETEER_EXECUTABLE_PATH` 指定，
未指定時會依序找 `ms-playwright/chromium-*`、系統 Chrome、系統 Edge。

> **三支需要瀏覽器的測試在部分環境無法執行。** 若 Node 的 `spawn()` 被沙箱阻擋
> （會看到 `Error: spawn EPERM`）或找不到 Chromium，`verify.sh` 會先探測一次，
> 然後把第 4~5 階段標成 **SKIP** 而不是 FAIL —— 因為那時候分不出是程式壞了還是機器不對。
> 這種情況下 `gates.sh`、`unit-test.js` 與 `sync-test.js` 仍會完整執行。
>
> 要注意「SKIP」不等於「測過」。真正要驗證版面與互動，仍得在一般桌面環境
> （或設定 `PUPPETEER_EXECUTABLE_PATH`）跑一次完整驗證。

---

## Android 安裝

APK 是**直接呼叫 Android build-tools** 產生的（不需要 gradle、不需要 Android Studio）：

```bash
bash android/build-apk.sh
```

產物在 `dist/my-check-note-1.3.1.apk`。建置需要 JDK 8+ 與 Android SDK build-tools
（本機為 JDK 21 + build-tools 35.0.0）。

**側載方式一：檔案管理員**

1. 把 APK 傳到手機。
2. 點開它，系統會提示「不明來源」——到設定裡允許該檔案管理員安裝應用程式。
3. 安裝完成後從桌面啟動「學生任務看板」。

**側載方式二：adb**

```bash
adb install -r dist/my-check-note-1.3.1.apk
```

`-r` 表示覆蓋安裝、保留既有資料。要從乾淨狀態測試時先 `adb uninstall io.github.spencerf3d.mychecknote`。

APK 的 assets 內含 `index.html`、全部 CSS/JS、`sw.js`、`manifest.webmanifest` 與 PWA 圖示，
**安裝後完全離線可用**；資料存在 App 私有目錄（`localStorage`），其他 App 讀不到。
`minSdk 24`（Android 7.0）、`targetSdk 35`。

---

## 功能

### 看板本體

| 功能 | 說明 |
| --- | --- |
| 三欄流轉 | 待辦 → 進行中 → 完成，可拖曳或按 ←/→ 移動 |
| 欄位內排序 | 欄位內的先後由自己決定：拖到目標位置（會出現插入線），或選取卡片後按 `Alt+↑/↓`。順序本身也會同步 |
| 進行中上限 | 預設 3 張，可調 1–20。達到上限時擋下移入並說明原因 |
| 卡片內容 | 標題、截止日、優先順序、標籤、備註 |
| 更多選單 | 卡片右上 `⋯`：編輯、移動欄位、改優先順序、複製、刪除 |
| 復原 | `Ctrl+Z`，可連續復原 10 步。清空資料、批量新增都能復原 |
| 篩選 | 搜尋（標題／備註／標籤／科目）、優先順序、標籤、任務類型。符合的關鍵字會直接標在卡片上 |
| 永久保存 | 每次變更即寫入 `localStorage`，重新整理不會消失 |
| 匯出 | JSON 完整備份（可原樣還原）、CSV（給 Excel／Google 試算表）、Markdown（貼進筆記）。CSV 會擋掉 `=cmd` 這類公式注入 |

### 學生身分適配

| 功能 | 為什麼學生需要它 |
| --- | --- |
| **任務類型** | 五種類型（測驗溫習／比賽／報告／功課／其他）各有圖示與顏色的徽章。混合在一起時，一眼看得出這是「要讀的」還是「要交的」 |
| **科目** | 同一科的東西會累積。溫習第 5 章時，看得到同科還有什麼沒做 |
| **相對期限** | 「今天」「明天」「剩 3 天」「已逾期 2 天」，不必自己算日期差 |
| **今日焦點** | 自動挑出最該處理的 3 張，並寫出**排序理由**（已逾期／今天到期／高優先…），解決「不知道先做哪個」 |
| **本週負荷** | 未來 7 天未完成事項的預估總時數，並依類型分項。超過 20 小時提示偏重，避免一次答應太多事 |
| **分階段子任務** | 報告與比賽可以拆成階段（找資料 → 大綱 → 初稿 → 校對），卡片上顯示 `2 / 5` 進度條。長週期的事不再只有「未完成」一種狀態 |
| **批量新增** | 一次貼上多行建立多張卡片，可指定共同的類型／科目／截止日。功課量大時不必一張一張加 |
| **完成卡片自動清除** | 完成的卡片預設保留 15 天後自動移除（可改成 3／7／30／60／90 天或關閉），卡片上會顯示「剩 N 天後自動清除」。看板不會愈積愈亂 |
| **今日焦點總量** | 焦點區標題旁直接寫出「這 3 項共 2 小時 15 分」，開工前先知道今天要投多少時間 |

### 比賽的特別規則

**只有已報名的比賽才會寫入看板。** 新增比賽類型時必須勾選「我已報名這場比賽」，
否則不會建立卡片；載入資料時若發現未報名的比賽，也會被剔除（原始資料另存備份）。
複製、批量新增同樣受此限制。

**應用程式不處理任何報名流程或報名日期。** 它只管「已報名之後的準備與提交」，
比賽卡片上的截止日就是提交／出賽日。

---

## 版本

目前版本：**V1.3.1**（git tag `v1.3.1`）

版本號只有一個來源：`src/js/00-config.js` 的 `const APP_VERSION = '1.3.1'`。
頁尾顯示、`README.md`、`PLAN.md` 與 git tag 必須一致，由 `gates.sh` 的 Gate 18.5 交叉比對。
改版時只需要改這一行，再同步文件與 tag。

唯一無法自動同步的是 `sw.js` 的 `APP_VERSION_FOR_CACHE`——Service Worker 跑在獨立的
全域環境，讀不到 `00-config.js`，只能手寫一份。它由 Gate 18.9 單獨比對，漏改即失敗
（漏改的後果是使用者一直拿到舊快取）。

### APK 內為什麼不註冊 Service Worker

APK 把頁面掛在 `https://appassets.androidplatform.net/` 這個假來源站台上，資源由
`MainActivity.shouldInterceptRequest` 直接從 assets 讀出來。**但 Service Worker 自己
發出的 `fetch()` 不會經過 `shouldInterceptRequest`**，它會拿這個假網域去問真正的 DNS，
而該網域不存在 → 每個請求都失敗。

這造成過一次「手機上只剩純文字」的缺陷：HTML 有渲染，但 10 個 CSS 與 20 個 JS 全部
沒載入；而網頁層「解除註冊」的程式碼本身也是一支 JS，同樣被擋掉，使用者重開幾次都
不會自己好。桌機與手機 Chrome 都測不出來，因為都沒有那層攔截。

所以現在有兩層防護：網頁層在 `isAndroidShell()` 為真時跳過註冊並解除殘留
（`unregisterStaleServiceWorkers()`），原生層每次啟動清掉 Service Worker 儲存區
（`clearServiceWorkerStorage()`，只刪 Service Worker 子目錄，不動 localStorage）。
Gate 18.14 會檢查這兩層都還在。

---

## 架構

```
index.html                 只剩語意標記與資源引用
src/css/*.css              10 個樣式檔,依職責拆分(09 為響應式與觸控)
src/js/*.js                20 個模組檔,依載入順序以數字前綴命名
dsh-orchestration/         門禁與測試
  gates.sh                 18 組 Gate(共 146 項靜態檢查)
  verify.sh                一鍵跑完五階段驗證
  tests/unit-test.js       純函式單元測試(95 項,不需要瀏覽器)
  tests/sync-test.js       同步合併單元測試(71 項,不需要瀏覽器)
  tests/behaviour-test.js  行為測試(124 項,真實 Chromium)
  tests/a11y-perf-test.js  無障礙與效能測試(9 項)
  tools/rwd-audit.js       響應式尺寸稽核(12 種尺寸 + 4 種對話框)
.github/workflows/ci.yml   CI 只跑不需瀏覽器的三段
```

### 為什麼不用 ES module、不用打包器

實測（Chromium，`file://` 載入）：

| 做法 | 結果 |
| --- | --- |
| 多個 classic `<script src>` | 正常載入，跨檔 `const`/`let`/`function` 互相可見 |
| 同上，移除 `--allow-file-access-from-files` | 結果相同 → 不需要任何啟動參數 |
| 多個 `<link rel="stylesheet">` | 正常載入與疊加 |
| `<script type="module">` + `import` | **被來源策略靜默擋掉**（無例外、腳本不執行） |

所以採用 classic script + 多份 CSS，`index.html` 雙擊即可執行，零依賴、零建置。
模組邊界只影響檔案組織，不改變任何全域名稱。

### 載入順序

`index.html` 的 `<link>` 與 `<script src>` 順序就是載入順序：

- CSS：`01-reset` → `09-responsive`（層疊結果依賴此順序；09 必須最後載入）
- JS：`00-config`（常數）→ … → `90-bootstrap`（呼叫 `init()`）

每個檔案只宣告自己職責內的識別字，同名宣告會直接覆蓋（classic script 共用全域詞法環境）。

---

## 開發指令

```bash
# 靜態門禁(18 組 Gate,146 項檢查)
bash dsh-orchestration/gates.sh

# 純函式單元測試(95 項,不需要瀏覽器)
node dsh-orchestration/tests/unit-test.js

# 同步合併單元測試(71 項,不需要瀏覽器)
node dsh-orchestration/tests/sync-test.js

# 行為測試(124 項,真實 Chromium over CDP)
node dsh-orchestration/tests/behaviour-test.js

# 無障礙與效能(9 項)
node dsh-orchestration/tests/a11y-perf-test.js

# 響應式尺寸稽核(12 種尺寸 + 4 種對話框幾何)
node dsh-orchestration/tools/rwd-audit.js

# 一次跑完上面六項(門禁→單元→同步→行為→無障礙→響應式)
bash dsh-orchestration/verify.sh

# 額外:對已部署的線上版本做端到端驗證
# (可用 LIVE_URL 指向別的部署位址)
node dsh-orchestration/tools/live-verify.js
```

---

## 響應式與無障礙

版面依 12 種實機尺寸逐一量測過,不是憑感覺調的:

| 寬度 | 欄數 | 按鈕高度 | 輸入框字級 |
| --- | --- | --- | --- |
| 320 ~ 430px(手機) | 1 | 44px | 16px |
| 667px(橫向手機) | 2 | 44px | 16px |
| 768 ~ 1024px(平板) | 2 | 44px | 16px |
| 1280px 以上(桌機) | 3 | 36px | 14px |

- 全尺寸無水平捲動(`scrollWidth - clientWidth = 0`)
- 五個統計數字從 320px 起就排在同一行,不會被擠成 3+2
- 篩選下拉至少 `9.25rem` 寬,選中文字不會被裁成只剩箭頭
  (320px 一行一個、390px 以上一行兩個,由 `flex-wrap` 自動決定)
- 觸控裝置的按鈕、選單項、核取方塊至少 44x44;子任務整列可點,
  用 `::before` 擴張熱區,不改變視覺大小也不佔版面
- 手機上輸入框字級 16px,避免 iOS 聚焦時自動放大畫面
- 直式對話框的「儲存」固定在底部,內容中間捲動,矮視窗也按得到
- WCAG AA 對比度全數通過(自動量測,0 違規)
- `prefers-reduced-motion` 時關閉過渡動畫

量測工具:`dsh-orchestration/tools/rwd-audit.js`(實際算版面,不是比對原始碼字串)。

---

## 授權

程式碼公開供閱讀與參考。若要轉用、再散布或商業使用，請先聯絡作者。
