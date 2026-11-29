package com.redheart.cinemapro;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SafeBrowsingResponse;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

public final class MainActivity extends Activity {
    private static final int DEFAULT_SURFACE = Color.parseColor("#0F1012");

    private WebView webView;
    private FrameLayout rootContainer;
    private FrameLayout fullscreenContainer;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private LocalRouter router;
    private LicenseManager licenseManager;
    private volatile boolean shortPortraitFullscreen = false;
    private boolean currentLightBars = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureWindow();
        ApiClient apiClient = new ApiClient(this, new AppConfig());
        licenseManager = new LicenseManager(this, apiClient);
        router = new LocalRouter(this, getAssets(), apiClient, licenseManager);

        rootContainer = new FrameLayout(this);
        rootContainer.setBackgroundColor(DEFAULT_SURFACE);
        rootContainer.setOnApplyWindowInsetsListener((view, insets) -> {
            if (customView != null) {
                return insets;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else {
                view.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom()
                );
            }
            return insets;
        });

        webView = new WebView(this);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        webView.setBackgroundColor(DEFAULT_SURFACE);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        configureWebView(webView.getSettings());
        webView.addJavascriptInterface(new NativeBridge(), "RedHeartNative");
        webView.setWebChromeClient(new CinemaChromeClient());
        webView.setWebViewClient(new CinemaWebViewClient());

        fullscreenContainer = new FrameLayout(this);
        fullscreenContainer.setBackgroundColor(Color.BLACK);
        fullscreenContainer.setVisibility(View.GONE);

        rootContainer.addView(webView, matchParent());
        rootContainer.addView(fullscreenContainer, matchParent());
        setContentView(rootContainer);
        applySystemBarAppearance(false);
        webView.loadUrl("https://app.local/");
    }

    private void configureWindow() {
        Window window = getWindow();
        window.setStatusBarColor(DEFAULT_SURFACE);
        window.setNavigationBarColor(DEFAULT_SURFACE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
        }
    }

    private void applySystemBarAppearance(boolean lightBars) {
        currentLightBars = lightBars;
        Window window = getWindow();
        View decor = window.getDecorView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightBars ? mask : 0, mask);
            }
        } else {
            int flags = decor.getSystemUiVisibility();
            if (lightBars) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            } else {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            decor.setSystemUiVisibility(flags);
        }
    }

    private void configureWebView(WebSettings settings) {
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
    }

    private static FrameLayout.LayoutParams matchParent() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (webView != null && !isChangingConfigurations()) {
            webView.evaluateJavascript("window.onAppBackground && window.onAppBackground()", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            hideCustomView();
        } else if (webView != null) {
            webView.evaluateJavascript("Boolean(window.handleAppBack && window.handleAppBack())", handled -> {
                if (!"true".equals(handled)) {
                    finish();
                }
            });
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (router != null) {
            router.close();
        }
        if (webView != null) {
            webView.removeJavascriptInterface("RedHeartNative");
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
        }
        super.onDestroy();
    }

    private void showCustomView(View view, WebChromeClient.CustomViewCallback callback) {
        if (customView != null) {
            callback.onCustomViewHidden();
            return;
        }
        customView = view;
        customViewCallback = callback;
        fullscreenContainer.addView(view, matchParent());
        fullscreenContainer.setVisibility(View.VISIBLE);
        webView.setVisibility(View.GONE);
        rootContainer.setPadding(0, 0, 0, 0);
        setRequestedOrientation(shortPortraitFullscreen
            ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        setSystemBarsHidden(true);
    }

    private void hideCustomView() {
        if (customView == null) {
            return;
        }
        fullscreenContainer.removeView(customView);
        fullscreenContainer.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        if (customViewCallback != null) {
            customViewCallback.onCustomViewHidden();
        }
        customView = null;
        customViewCallback = null;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        setSystemBarsHidden(false);
        applySystemBarAppearance(currentLightBars);
        rootContainer.requestApplyInsets();
    }

    private void setSystemBarsHidden(boolean hidden) {
        Window window = getWindow();
        View decor = window.getDecorView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int bars = WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars();
                if (hidden) {
                    controller.hide(bars);
                    controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                } else {
                    controller.show(bars);
                }
            }
        } else {
            decor.setSystemUiVisibility(hidden
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    private final class NativeBridge {
        @JavascriptInterface
        public void syncTheme(String surfaceHex, String navHex, boolean isLight) {
            runOnUiThread(() -> {
                try {
                    int surface = Color.parseColor(surfaceHex);
                    int nav = Color.parseColor(navHex);
                    Window window = getWindow();
                    window.setStatusBarColor(surface);
                    window.setNavigationBarColor(nav);
                    if (rootContainer != null) {
                        rootContainer.setBackgroundColor(surface);
                    }
                    if (webView != null) {
                        webView.setBackgroundColor(surface);
                    }
                    applySystemBarAppearance(isLight);
                } catch (IllegalArgumentException ignored) {
                }
            });
        }

        @JavascriptInterface
        public void haptic(String kind) {
            runOnUiThread(() -> {
                if (webView == null) {
                    return;
                }
                int effect = HapticFeedbackConstants.CLOCK_TICK;
                if ("tap".equals(kind)) {
                    effect = HapticFeedbackConstants.KEYBOARD_TAP;
                } else if ("confirm".equals(kind) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    effect = HapticFeedbackConstants.CONFIRM;
                } else if ("long".equals(kind)) {
                    effect = HapticFeedbackConstants.LONG_PRESS;
                } else if ("reject".equals(kind) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    effect = HapticFeedbackConstants.REJECT;
                }
                webView.performHapticFeedback(effect);
            });
        }

        @JavascriptInterface
        public void setShortOrientation(boolean portrait) {
            shortPortraitFullscreen = portrait;
        }

        @JavascriptInterface
        public String getLicenseStatusSync() {
            return licenseManager == null ? "{}" : licenseManager.getStatusJson().toString();
        }

        @JavascriptInterface
        public boolean copyText(String label, String text) {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null) {
                    return false;
                }
                cm.setPrimaryClip(ClipData.newPlainText(label == null ? "RedHeart" : label, text == null ? "" : text));
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String readClipboard() {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) {
                    return "";
                }
                ClipData clip = cm.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) {
                    return "";
                }
                CharSequence seq = clip.getItemAt(0).coerceToText(MainActivity.this);
                return seq == null ? "" : seq.toString();
            } catch (Exception ignored) {
                return "";
            }
        }
    }

    private final class CinemaChromeClient extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            showCustomView(view, callback);
        }

        @Override
        public void onHideCustomView() {
            hideCustomView();
        }

        @Override
        public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
            if (BuildConfig.DEBUG) android.util.Log.i("RHWeb", message.message() + " @" + message.sourceId() + ":" + message.lineNumber());
            return true;
        }
    }

    private final class CinemaWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            return router.handles(uri) ? router.route(uri, request.getRequestHeaders()) : super.shouldInterceptRequest(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (router.handles(uri)) {
                return false;
            }
            if ("https".equalsIgnoreCase(uri.getScheme())) {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            }
            return true;
        }

        @Override
        public void onSafeBrowsingHit(WebView view, WebResourceRequest request, int threatType, SafeBrowsingResponse callback) {
            callback.backToSafety(true);
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view.getParent() instanceof ViewGroup) {
                ((ViewGroup) view.getParent()).removeView(view);
            }
            view.destroy();
            recreate();
            return true;
        }
    }
}
