package io.github.spencerf3d.mychecknote;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * MainActivity — 把既有的純前端「學生任務看板」包進一個全螢幕 WebView。
 *
 * 沒有 XML layout:整個介面就是一個填滿螢幕的 WebView,用程式碼建立。
 * 這樣就不需要編譯 layout 資源,建置鏈只依賴 aapt2(沒有 gradle)。
 *
 * 兩個不顯眼但關鍵的決定:
 *
 * 1) 用 https://appassets.androidplatform.net/ + shouldInterceptRequest,
 *    而不是直接 loadUrl("file:///android_asset/index.html")。
 *    file:// 的 origin 是不透明的(opaque origin),在這種 origin 下
 *    localStorage 不可靠(可能被分割、可能直接丟例外),Service Worker 更是完全不能用。
 *    改用一個真實的 https origin,並在 shouldInterceptRequest 裡把請求對應到 assets 檔案,
 *    讓 localStorage 與同步層的行為和部署在網路上的版本完全一致 ——
 *    這是整個打包方案唯一「非顯而易見」的取捨。
 *
 * 2) AndroidManifest 對這個 Activity 設了 configChanges。
 *    旋轉螢幕時系統預設會整個重建 Activity,WebView 跟著重載,
 *    使用者的捲動位置、開著的對話框、輸入到一半的內容全部消失。
 *    把 orientation|screenSize|... 宣告成「自己處理」之後,Activity 不重建,
 *    WebView 也就不重載,狀態自然保住。
 */
public class MainActivity extends Activity {

    private static final String TAG = "MyCheckNote";

    /** 虛擬來源站台。這是 Android 官方 App Assets 教學慣用的主機名稱。 */
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + ASSET_HOST + "/index.html";

    private WebView webView;

    /** 給網頁層用的小橋樑。目前只需要知道「我在離線 APK 裡」。 */
    public class AndroidBridge {
        @JavascriptInterface
        public boolean isOfflineApp() {
            return true;
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 必須在建立 WebView 之前清掉 Service Worker 儲存區,理由見下方方法註解。
        clearServiceWorkerStorage();

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = webView.getSettings();
        // app 本體是純前端,沒有 JS 就沒有畫面。
        s.setJavaScriptEnabled(true);
        // localStorage / sessionStorage。看板狀態就存在這裡。
        s.setDomStorageEnabled(true);
        // 舊版 WebView 的 WebSQL 路徑;保留開啟避免某些快取層行為不一致。
        s.setDatabaseEnabled(true);
        // 我們透過 https + intercept 供應所有檔案,不需要也不該開放 file:// 與 content://
        // 讀取 —— 少一條攻擊面,也避免網頁層意外繞過 intercept 直接讀本機檔案。
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // 由 assets 直接供應,不讓 WebView 去猜要從網路抓(離線時才不會卡住等逾時)。
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        // 這個 app 是看板,不需要雙擊縮放;保留 pinch 縮放但關掉控制項。
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        // 讓 viewport meta 生效(寬度貼合裝置),否則手機上會用 980px 的桌面寬度排版。
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);

        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebViewClient(new AssetWebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage msg) {
                // 把網頁層的 console 訊息導到 logcat:adb logcat -s MyCheckNote
                Log.d(TAG, msg.message() + " @" + msg.sourceId() + ":" + msg.lineNumber());
                return true;
            }
        });

        // 只有 debuggable 建置才開遠端偵錯,release APK 不開。
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            try {
                WebView.setWebContentsDebuggingEnabled(true);
            } catch (Throwable ignored) {
                // 舊裝置沒有這個 API,忽略即可。
            }
        }

        setContentView(webView);
        webView.loadUrl(START_URL);
    }

    // ==================== Service Worker 清理 ====================

    /**
     * 清掉 WebView 的 Service Worker 儲存區。
     *
     * 為什麼非做不可(這是「手機上只剩純文字」的真正根因):
     *
     * 這個 App 的網頁層會註冊 Service Worker(見 src/js/90-bootstrap.js),
     * 那是給「部署在網路上」的版本做離線快取用的。但 APK 內頁面掛在
     * https://appassets.androidplatform.net/ 這個「假」來源站台上,
     * 資源全部由 shouldInterceptRequest 從 assets 直接讀出來。
     *
     * 關鍵事實:Service Worker 自己發出的 fetch() **不會**經過
     * shouldInterceptRequest。它會拿這個假網域去問真正的 DNS,
     * 而那個網域不存在 → 每一個請求都失敗。
     *
     * 於是就出現這個死亡螺旋:
     *   主文件 → 不經 SW(部分 WebView 版本不過濾主框架)→ 正常顯示 HTML
     *   CSS/JS → 經 SW → 全部失敗 → 只剩沒有樣式的純文字
     *   而網頁層「解除註冊」的程式碼自己就是一支 JS → 也一起被擋掉
     *   → 使用者無論重開幾次都不會自己好
     *
     * 所以必須在原生這一層清掉:WebView 建立之前把 Service Worker 的
     * 儲存目錄刪掉,讓它回到「沒有任何註冊」的乾淨狀態。
     *
     * 只刪 Service Worker 這一個子目錄,不動 Local Storage / IndexedDB,
     * 使用者的看板資料(localStorage)完全不受影響。
     *
     * APK 內本來就不需要 Service Worker(所有資源都在本機),所以
     * 每次啟動都清一次是安全的,而且能順手清掉未來任何殘留。
     */
    private void clearServiceWorkerStorage() {
        try {
            File dataDir = new File(getApplicationInfo().dataDir);
            File appWebView = new File(dataDir, "app_webview");
            int removed = deleteServiceWorkerDirs(appWebView, 0);
            if (removed > 0) {
                Log.i(TAG, "已清除 " + removed + " 個 Service Worker 儲存區");
            }
        } catch (Throwable t) {
            // 清不掉也不能讓 App 開不起來;網頁層還有一道解除註冊的保險。
            Log.w(TAG, "清除 Service Worker 儲存區失敗: " + t);
        }
    }

    /** 遞迴找出所有名為 "Service Worker" 的目錄並刪除,回傳刪掉的數量。 */
    private int deleteServiceWorkerDirs(File dir, int depth) {
        if (dir == null || depth > 4 || !dir.isDirectory()) {
            return 0;
        }
        File[] children = dir.listFiles();
        if (children == null) {
            return 0;
        }
        int removed = 0;
        for (File child : children) {
            if (child == null || !child.isDirectory()) {
                continue;
            }
            if ("Service Worker".equals(child.getName())) {
                deleteRecursively(child);
                removed++;
            } else {
                removed += deleteServiceWorkerDirs(child, depth + 1);
            }
        }
        return removed;
    }

    private void deleteRecursively(File file) {
        if (file == null) {
            return;
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        // 刪不掉的單一檔案(例如被鎖住)忽略即可,下次啟動會再試一次。
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    // ==================== assets 攔截 ====================

    private class AssetWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            if (request == null || request.getUrl() == null) {
                return null;
            }
            String url = request.getUrl().toString();
            String host = request.getUrl().getHost();
            if (host == null || !ASSET_HOST.equalsIgnoreCase(host)) {
                // 不是我們的來源站台(例如選用的跨裝置同步打去真的 API),
                // 回 null 讓它走正常網路。
                return null;
            }
            if (!"GET".equalsIgnoreCase(request.getMethod()) && !"HEAD".equalsIgnoreCase(request.getMethod())) {
                return null;
            }
            return serveFromAssets(request.getUrl().getPath());
        }

        /** 舊 API(< 21)的簽章;minSdk 24 用不到,但留著不會有害。 */
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
            if (url == null) {
                return null;
            }
            android.net.Uri uri = android.net.Uri.parse(url);
            if (uri.getHost() == null || !ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                return null;
            }
            return serveFromAssets(uri.getPath());
        }
    }

    /**
     * 把 URL path 對應到 assets 裡的檔案。
     * "/" 或空字串 -> assets/index.html;"/src/js/00-config.js" -> assets/src/js/00-config.js
     */
    private WebResourceResponse serveFromAssets(String rawPath) {
        String path = rawPath == null ? "" : rawPath;
        int q = path.indexOf('?');
        if (q >= 0) {
            path = path.substring(0, q);
        }
        while (path.startsWith("/")) {
            path = path.substring(1);
        }
        if (path.isEmpty()) {
            path = "index.html";
        }
        // 拒絕跳脫 assets 的路徑,避免 ../ 之類的遍歷。
        if (path.contains("..")) {
            return notFound("text/plain");
        }

        AssetManager assets = getAssets();
        InputStream in = null;
        try {
            in = assets.open(path);
        } catch (IOException e) {
            // 檔案不存在(例如尚未加入的 sw.js):明確回 404,
            // 而不是回 null —— 回 null 會讓 WebView 真的去 DNS 查這個假網域,
            // 離線時要等到逾時才失敗,還可能噴 console 錯誤。
            return notFound(mimeFor(path));
        }

        String mime = mimeFor(path);
        String encoding = isTextual(mime) ? "utf-8" : null;
        WebResourceResponse resp = new WebResourceResponse(mime, encoding, in);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Map<String, String> headers = new HashMap<String, String>();
            // 打包內容一旦變動就是新版本 APK,不需要協商快取,直接給長快取。
            headers.put("Cache-Control", "public, max-age=86400");
            resp.setResponseHeaders(headers);
        }
        return resp;
    }

    private WebResourceResponse notFound(String mime) {
        Map<String, String> headers = new HashMap<String, String>();
        headers.put("Cache-Control", "no-store");
        WebResourceResponse resp = new WebResourceResponse(
                isTextual(mime) ? mime : "text/plain",
                isTextual(mime) ? "utf-8" : null,
                404, "Not Found",
                headers,
                new ByteArrayInputStream(new byte[0]));
        return resp;
    }

    /** 依副檔名推測 MIME。認不得的一律 application/octet-stream。 */
    private static String mimeFor(String path) {
        String lower = path.toLowerCase(Locale.US);
        int dot = lower.lastIndexOf('.');
        String ext = dot >= 0 ? lower.substring(dot + 1) : "";

        if (ext.equals("html") || ext.equals("htm")) return "text/html";
        if (ext.equals("css")) return "text/css";
        if (ext.equals("js") || ext.equals("mjs")) return "application/javascript";
        if (ext.equals("json") || ext.equals("map")) return "application/json";
        // Web App Manifest 有專屬的 MIME,否則瀏覽器/WebView 不會當成 manifest。
        if (ext.equals("webmanifest")) return "application/manifest+json";
        if (ext.equals("svg")) return "image/svg+xml";
        if (ext.equals("png")) return "image/png";
        if (ext.equals("jpg") || ext.equals("jpeg")) return "image/jpeg";
        if (ext.equals("gif")) return "image/gif";
        if (ext.equals("webp")) return "image/webp";
        if (ext.equals("ico")) return "image/x-icon";
        if (ext.equals("woff")) return "font/woff";
        if (ext.equals("woff2")) return "font/woff2";
        if (ext.equals("ttf")) return "font/ttf";
        if (ext.equals("otf")) return "font/otf";
        if (ext.equals("txt")) return "text/plain";
        if (ext.equals("wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    /** 文字類要標明 UTF-8,不然中文會變亂碼。 */
    private static boolean isTextual(String mime) {
        if (mime == null) return false;
        return mime.startsWith("text/")
                || mime.equals("application/javascript")
                || mime.equals("application/json")
                || mime.equals("application/manifest+json")
                || mime.equals("image/svg+xml")
                || mime.equals("application/wasm");
    }

    // ==================== 返回鍵 ====================

    /**
     * 網頁層可以用 window.__androidHandleBack = function(){...} 介入返回鍵:
     * 回傳 true 代表「我自己處理掉了」(例如關掉一個對話框),Activity 就不要再動作。
     *
     * 沒實作 hook 時的備援:先送一個 Escape(網頁層多半用 Escape 關對話框),
     * 再檢查畫面上還有沒有開著的對話框元素。兩者都沒有才真的退出 app ——
     * 這樣至少不會發生「對話框開著、一按返回整個 app 就關掉、還沒存的内容全丟」。
     */
    private static final String BACK_JS =
            "(function(){"
            + "  function esc(){"
            + "    try{"
            + "      var e=new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true});"
            + "      (document.activeElement||document.body||document.documentElement).dispatchEvent(e);"
            + "      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,which:27,bubbles:true,cancelable:true}));"
            + "    }catch(err){}"
            + "  }"
            + "  esc();"
            + "  try{"
            + "    if(typeof window.__androidHandleBack==='function'){ return window.__androidHandleBack()===true; }"
            + "  }catch(err){}"
            + "  try{"
            + "    var d=document.querySelector('[data-modal-open=\"true\"], dialog[open], .modal.is-open, .modal.open, .modal.show');"
            + "    return !!d;"
            + "  }catch(err){ return false; }"
            + "})()";

    @Override
    public void onBackPressed() {
        if (webView == null) {
            finishViaSuper();
            return;
        }
        // 有歷史紀錄就先回上一頁(單頁 app 通常沒有,但 WebView 內部的 hash 導覽會有)。
        if (webView.canGoBack()) {
            webView.goBack();
            return;
        }
        webView.evaluateJavascript(BACK_JS, new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (!"true".equals(value)) {
                    finishViaSuper();
                }
            }
        });
    }

    /** super.onBackPressed() 包一層,方便在匿名內部類別裡呼叫。 */
    private void finishViaSuper() {
        if (!isFinishing()) {
            super.onBackPressed();
        }
    }

    // ==================== 生命週期 ====================

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            // 先從樹上拔掉再 destroy,避免殘留的繪製回呼打到已銷毀的 WebView。
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) {
                parent.removeView(webView);
            }
            webView.stopLoading();
            webView.setWebViewClient(new WebViewClient());
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
