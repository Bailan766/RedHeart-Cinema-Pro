package com.redheart.cinemapro;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * 视频源选择。local = 既有接口，currentapk = 自动获取的新内容源。
 * 只存一个 key，不触碰 LicenseManager 与既有偏好。
 */
final class SourcePrefs {
    static final String LOCAL = "local";
    static final String CURRENT_APK = "currentapk";
    private static final String STORE = "redheart_source";
    private static final String KEY = "video_source";

    private final SharedPreferences prefs;

    SourcePrefs(Context context) {
        this.prefs = context.getApplicationContext()
            .getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    String get() {
        return CURRENT_APK.equals(prefs.getString(KEY, LOCAL)) ? CURRENT_APK : LOCAL;
    }

    void set(String value) {
        prefs.edit().putString(KEY, CURRENT_APK.equals(value) ? CURRENT_APK : LOCAL).apply();
    }

    static String label(String key) {
        return CURRENT_APK.equals(key) ? "新内容源" : "原有接口";
    }

    boolean isCurrentApk() {
        return CURRENT_APK.equals(get());
    }

    String clientId() {
        String id = prefs.getString("content_client_id", "");
        if (id.isEmpty()) {
            id = java.util.UUID.randomUUID().toString().replace("-", "");
            prefs.edit().putString("content_client_id", id).apply();
        }
        return id;
    }
}
