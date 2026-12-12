package com.ralprong.rablog;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.Window;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import java.util.HashMap;
import java.util.Map;

/**
 * RA博客 v1.2
 *
 * 内容更新逻辑（修正版）：
 * - 每次启动优先加载线上最新版（GitHub Pages 镜像），博客更新后 APP 自动拿到新内容，
 *   不需要重新打包 APK；
 * - 无网络 / 线上加载失败时，回退到 APK 内置的 assets/index.html 离线副本兜底阅读；
 * - WebView 缓存开启（LOAD_DEFAULT），二次打开更快；主文档请求带 no-cache 头，
 *   保证每次启动校验最新版本；
 * - 页面顶部下拉可刷新（重新拉取线上最新版）。
 */
public class MainActivity extends Activity {

    private static final String HOME_URL =
            "https://ralphrong1231-ai.github.io/android-framework-study/";
    private static final String HOME_HOST = "ralphrong1231-ai.github.io";
    private static final String OFFLINE_URL = "file:///android_asset/index.html";
    private static final String BG = "#050510";
    private static final String NEON = "#22d3ee";

    private WebView webView;
    private ProgressBar progressBar;
    private TextView loadingView;
    private boolean usingOfflineFallback = false;
    private boolean pageFinished = false;
    private final Handler handler = new Handler(Looper.getMainLooper());

    // 下拉刷新手势跟踪
    private float touchStartY = -1f;
    private boolean pullTriggered = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor(BG));
        window.setNavigationBarColor(Color.parseColor(BG));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor(BG));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor(BG));
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        // 顶部霓虹加载进度条
        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setProgress(0);
        progressBar.getProgressDrawable().setColorFilter(
                Color.parseColor(NEON), android.graphics.PorterDuff.Mode.SRC_IN);
        FrameLayout.LayoutParams pbParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, dp(3));
        pbParams.gravity = Gravity.TOP;
        root.addView(progressBar, pbParams);

        // 赛博霓虹风加载提示（首屏加载时显示，加载完成隐藏）
        loadingView = new TextView(this);
        loadingView.setText("> RA.SYS LOADING ...");
        loadingView.setTextColor(Color.parseColor(NEON));
        loadingView.setTextSize(15);
        loadingView.setTypeface(android.graphics.Typeface.MONOSPACE);
        loadingView.setGravity(Gravity.CENTER);
        loadingView.setBackgroundColor(Color.parseColor(BG));
        root.addView(loadingView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);
        setupWebView();
        setupPullToRefresh();

        // 每次冷启动都重新拉取线上最新版；无网直接走离线兜底
        if (isOnline()) {
            loadOnline();
        } else {
            loadOfflineFallback();
        }
    }

    private void setupWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // 缓存开启：静态资源走缓存加速，主文档靠 no-cache 头校验最新
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(settings.getUserAgentString() + " RAblog/1.2");

        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
                if (newProgress >= 100) {
                    hideLoading();
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("file".equals(scheme) || "about".equals(scheme) || "data".equals(scheme)) {
                    return false;
                }
                if ("http".equals(scheme) || "https".equals(scheme)) {
                    String path = uri.getPath();
                    // APK 下载等文件链接交给系统浏览器/下载器
                    if (path != null && path.toLowerCase().endsWith(".apk")) {
                        openExternal(uri);
                        return true;
                    }
                    // 博客站内链接在 WebView 内打开，其余外部链接走系统浏览器
                    if (HOME_HOST.equals(uri.getHost())) {
                        return false;
                    }
                    openExternal(uri);
                    return true;
                }
                openExternal(uri);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageFinished = false;
                progressBar.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageFinished = true;
                progressBar.setVisibility(View.GONE);
                hideLoading();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        WebResourceError error) {
                // 主页面加载失败（无网/DNS/连接超时等）→ 回退离线副本
                if (request.isForMainFrame() && !usingOfflineFallback) {
                    loadOfflineFallback();
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                            WebResourceResponse errorResponse) {
                // 线上主文档 4xx/5xx → 回退离线副本
                if (request.isForMainFrame() && !usingOfflineFallback
                        && errorResponse.getStatusCode() >= 400) {
                    loadOfflineFallback();
                }
            }
        });
    }

    /** 加载线上最新版：主文档带 no-cache 头，每次启动校验新版本。 */
    private void loadOnline() {
        usingOfflineFallback = false;
        pageFinished = false;
        showLoading("> RA.SYS LOADING ...");
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        webView.loadUrl(HOME_URL, headers);
        // 弱网兜底：15 秒还没加载完且进度很低，切换离线副本保证能读
        handler.postDelayed(() -> {
            if (!pageFinished && !usingOfflineFallback && progressBar.getProgress() < 30) {
                loadOfflineFallback();
            }
        }, 15000);
    }

    /** 离线兜底：内置 assets/index.html（打包时的最新版副本）。 */
    private void loadOfflineFallback() {
        usingOfflineFallback = true;
        showLoading("> OFFLINE MODE · 本地副本");
        webView.loadUrl(OFFLINE_URL);
    }

    /** 下拉刷新：在页面顶部下拉超过阈值松手，重新拉取线上最新版。 */
    private void setupPullToRefresh() {
        webView.setOnTouchListener((v, event) -> {
            switch (event.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    touchStartY = event.getY();
                    pullTriggered = false;
                    break;
                case MotionEvent.ACTION_MOVE:
                    if (touchStartY >= 0 && webView.getScrollY() <= 0
                            && event.getY() - touchStartY > dp(90)) {
                        pullTriggered = true;
                    }
                    break;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    if (pullTriggered) {
                        pullTriggered = false;
                        if (isOnline()) {
                            loadOnline();
                        } else {
                            webView.reload();
                        }
                    }
                    touchStartY = -1f;
                    break;
            }
            return false; // 不拦截，页面正常滚动/点击
        });
    }

    private boolean isOnline() {
        try {
            ConnectivityManager cm =
                    (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception e) {
            return false;
        }
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception ignored) {
        }
    }

    private void showLoading(String text) {
        loadingView.setText(text);
        loadingView.setVisibility(View.VISIBLE);
    }

    private void hideLoading() {
        loadingView.setVisibility(View.GONE);
    }

    private int dp(int value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
