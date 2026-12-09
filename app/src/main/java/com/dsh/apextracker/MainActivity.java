package com.dsh.apextracker;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.annotation.NonNull;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/**
 * APEX 开箱记录主界面：
 * - 基于 WebViewAssetLoader 加载本地模块化前端资源，显式补全 ESM 脚本 MIME 类型；
 * - 提供 ApexNative 原生桥接：原子写本地 JSON 双重防丢、SAF 系统文件导入导出、剪贴板与微震动；
 * - 适配 Android 13+ 现代返回手势与页面弹层联动。
 */
public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String ENTRY_URL = "https://" + ASSET_HOST + "/assets/index.html";
    private static final String STATE_FILE_NAME = "apex_tracker_state.json";
    private static final int REQ_EXPORT_FILE = 1001;
    private static final int REQ_IMPORT_FILE = 1002;
    private static final int MAX_IMPORT_BYTES = 2 * 1024 * 1024; // 限制导入备份不超过 2MB

    private final Object fileLock = new Object();
    private WebView webView;
    private String pendingExportJson;
    private long lastBackPressMs = 0L;
    private Object backInvokedCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF0B0E14);
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);

        webView.addJavascriptInterface(new ApexNativeBridge(), "ApexNative");
        webView.setWebChromeClient(new WebChromeClient());

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(@NonNull WebView view,
                                                              @NonNull WebResourceRequest request) {
                Uri uri = request.getUrl();
                WebResourceResponse resp = loader.shouldInterceptRequest(uri);
                if (resp != null && uri.getPath() != null) {
                    // 显式兜底 MIME 类型，确保所有 Android ROM 稳定执行 ES Modules
                    String path = uri.getPath().toLowerCase(Locale.ROOT);
                    if (path.endsWith(".js") || path.endsWith(".mjs")) {
                        resp.setMimeType("application/javascript");
                    } else if (path.endsWith(".css")) {
                        resp.setMimeType("text/css");
                    } else if (path.endsWith(".html")) {
                        resp.setMimeType("text/html");
                    }
                }
                return resp;
            }

            @Override
            public boolean shouldOverrideUrlLoading(@NonNull WebView view,
                                                    @NonNull WebResourceRequest request) {
                // 仅允许加载应用内置资源域名，阻止非预期外部跳转
                Uri uri = request.getUrl();
                return uri == null || !ASSET_HOST.equals(uri.getHost());
            }
        });

        registerModernBackHandler();

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(ENTRY_URL);
        }
    }

    private void registerModernBackHandler() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            OnBackInvokedCallback cb = this::handleBackNavigation;
            backInvokedCallback = cb;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    cb
            );
        }
    }

    private void handleBackNavigation() {
        if (webView == null) {
            finish();
            return;
        }
        // 优先交由前端关闭弹层或返回主页；未消费时执行双击退出保护
        webView.evaluateJavascript(
                "(function(){ return Boolean(window.__apexHandleBack && window.__apexHandleBack()); })()",
                value -> {
                    if ("true".equals(value)) {
                        return;
                    }
                    long now = System.currentTimeMillis();
                    if (now - lastBackPressMs < 2000L) {
                        finish();
                    } else {
                        lastBackPressMs = now;
                        Toast.makeText(MainActivity.this, "再按一次退出开箱记录", Toast.LENGTH_SHORT).show();
                    }
                }
        );
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackNavigation();
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            if (requestCode == REQ_EXPORT_FILE) {
                pendingExportJson = null;
            }
            return;
        }

        Uri uri = data.getData();
        if (requestCode == REQ_EXPORT_FILE) {
            String payload = pendingExportJson;
            pendingExportJson = null;
            if (payload == null) return;
            try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                if (os == null) throw new IllegalStateException("无法打开目标文件");
                os.write(payload.getBytes(StandardCharsets.UTF_8));
                os.flush();
                notifyJsExported(true, "备份文件已保存");
            } catch (Exception e) {
                notifyJsExported(false, "保存失败，请改用一键复制");
            }
        } else if (requestCode == REQ_IMPORT_FILE) {
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                if (is == null) throw new IllegalStateException("无法读取文件");
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                int total = 0;
                while ((n = is.read(buf)) > 0) {
                    total += n;
                    if (total > MAX_IMPORT_BYTES) {
                        throw new IllegalArgumentException("备份文件过大");
                    }
                    out.write(buf, 0, n);
                }
                String content = out.toString(StandardCharsets.UTF_8.name());
                notifyJsImported(content);
            } catch (Exception e) {
                Toast.makeText(this, "读取备份文件失败", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private void notifyJsImported(String jsonText) {
        if (webView == null) return;
        String quoted = JSONObject.quote(jsonText);
        webView.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.__apexOnFileImported && window.__apexOnFileImported(" + quoted + ");",
                        null
                );
            }
        });
    }

    private void notifyJsExported(boolean ok, String message) {
        if (webView == null) return;
        String quotedMsg = JSONObject.quote(message);
        webView.post(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.__apexOnFileExported && window.__apexOnFileExported(" + ok + "," + quotedMsg + ");",
                        null
                );
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback instanceof OnBackInvokedCallback) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) backInvokedCallback);
            backInvokedCallback = null;
        }
        if (webView != null) {
            webView.removeJavascriptInterface("ApexNative");
            if (webView.getParent() instanceof ViewGroup) {
                ((ViewGroup) webView.getParent()).removeView(webView);
            }
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    /**
     * 暴露给前端的安全原生桥接接口（混淆规则已显式保留此类与 @JavascriptInterface 方法）
     */
    final class ApexNativeBridge {

        @JavascriptInterface
        public String loadState() {
            synchronized (fileLock) {
                File file = new File(getFilesDir(), STATE_FILE_NAME);
                if (!file.exists() || !file.isFile()) return "";
                try (FileInputStream fis = new FileInputStream(file)) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = fis.read(buf)) > 0) {
                        out.write(buf, 0, n);
                    }
                    return out.toString(StandardCharsets.UTF_8.name());
                } catch (Exception e) {
                    return "";
                }
            }
        }

        @JavascriptInterface
        public boolean saveState(String json) {
            if (json == null) return false;
            synchronized (fileLock) {
                File target = new File(getFilesDir(), STATE_FILE_NAME);
                File tmp = new File(getFilesDir(), STATE_FILE_NAME + ".tmp");
                try (FileOutputStream fos = new FileOutputStream(tmp)) {
                    fos.write(json.getBytes(StandardCharsets.UTF_8));
                    fos.getFD().sync();
                } catch (Exception e) {
                    return false;
                }
                if (tmp.renameTo(target)) {
                    return true;
                }
                // 部分文件系统 renameTo 覆盖已存在文件失败时先删后重命名
                if (target.exists() && target.delete()) {
                    return tmp.renameTo(target);
                }
                return false;
            }
        }

        @JavascriptInterface
        public void haptic(String type) {
            runOnUiThread(() -> {
                if (webView == null) return;
                int code = HapticFeedbackConstants.KEYBOARD_TAP;
                if ("success".equals(type) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    code = HapticFeedbackConstants.CONFIRM;
                } else if ("confirm".equals(type)) {
                    code = HapticFeedbackConstants.LONG_PRESS;
                }
                webView.performHapticFeedback(code);
            });
        }

        @JavascriptInterface
        public boolean copyToClipboard(String text) {
            if (text == null) return false;
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) return false;
                cm.setPrimaryClip(ClipData.newPlainText("APEX开箱备份", text));
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void exportBackupFile(String json, String filename) {
            pendingExportJson = json;
            String safeName = (filename != null && !filename.trim().isEmpty())
                    ? filename.trim()
                    : "apex-tracker-backup.json";
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, safeName);
                    startActivityForResult(intent, REQ_EXPORT_FILE);
                } catch (Exception e) {
                    pendingExportJson = null;
                    notifyJsExported(false, "系统不支持文件保存器，请使用一键复制");
                }
            });
        }

        @JavascriptInterface
        public void shareText(String text, String subject) {
            if (text == null) return;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("text/plain");
                    intent.putExtra(Intent.EXTRA_SUBJECT, subject != null ? subject : "APEX 开箱记录备份");
                    intent.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(intent, "分享备份到"));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开系统分享", Toast.LENGTH_SHORT).show();
                }
            });
        }

        @JavascriptInterface
        public void requestImportFile() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain"});
                    startActivityForResult(intent, REQ_IMPORT_FILE);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }
}
