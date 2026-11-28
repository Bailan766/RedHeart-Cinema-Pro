package com.redheart.cinemapro;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

import java.security.MessageDigest;
import java.util.Locale;
import java.util.UUID;

final class LicenseManager {
    static final String ADMIN_CONTACT = "2332405059";
    private static final String RELEASE_CERT_SHA256 =
        "6406c7fd22cf45e54758bfb819710b98547d61c85cceb64c023103f68eae8ccb";
    private static final String PREFS_NAME = "redheart_license_store";
    private static final String KEY_LICENSE = "license_key";
    private static final String KEY_ACTIVATED_AT = "activated_at_ms";
    private static final String KEY_MAX_SEEN_DAY = "max_seen_day";
    private static final String KEY_FALLBACK_SEED = "fallback_seed";

    private final SharedPreferences prefs;
    private final ApiClient apiClient;
    private final String deviceCode;
    private final boolean signatureValid;
    private volatile LicenseCodec.LicenseInfo activeLicense;

    LicenseManager(Context context, ApiClient apiClient) {
        Context appContext = context.getApplicationContext();
        this.prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.apiClient = apiClient;
        this.deviceCode = resolveDeviceCode(appContext, prefs);
        this.signatureValid = verifyAppSignature(appContext);
        this.activeLicense = loadStoredLicense();
    }

    boolean isAuthorized() {
        return signatureValid && activeLicense != null;
    }

    String getDeviceCode() {
        return deviceCode;
    }

    JSONObject getStatusJson() {
        JSONObject result = new JSONObject();
        LicenseCodec.LicenseInfo current = activeLicense;
        boolean authorized = signatureValid && current != null;
        try {
            result.put("code", 200);
            result.put("activated", authorized);
            result.put("signatureValid", signatureValid);
            result.put("deviceCode", deviceCode);
            result.put("adminContact", ADMIN_CONTACT);
            if (authorized) {
                result.put("cardLabel", "永久授权");
                result.put("issueDate", current.issueDate);
                result.put("unlimitedActivation", current.unlimitedActivation);
                result.put("serial", current.serial);
                result.put("keyId", current.keyId);
            }
        } catch (Exception ignored) {
        }
        return result;
    }

    synchronized JSONObject activate(String rawInput) {
        if (!signatureValid) {
            return errorJson(403, "SIGNATURE_TAMPERED", "安装包签名校验异常，请重新安装官方原版应用");
        }
        if (rawInput == null || rawInput.trim().isEmpty()) {
            return errorJson(400, "EMPTY_INPUT", "请先粘贴永久激活码");
        }
        LicenseCodec.VerificationResult result = LicenseCodec.verifyLicense(rawInput, deviceCode);
        if (!result.valid || result.info == null) {
            return errorJson(400, result.errorCode, result.message);
        }

        LicenseCodec.LicenseInfo info = result.info;
        if (!info.unlimitedActivation) {
            long networkMillis = apiClient.fetchNetworkTimeMillis();
            if (networkMillis <= 0L) {
                return errorJson(503, "TIME_SYNC_FAILED", "该限时激活码需要联网校对时间，请检查网络后重试");
            }
            int networkDay = LicenseCodec.millisToBeijingDay(networkMillis);
            int previousMax = prefs.getInt(KEY_MAX_SEEN_DAY, Integer.MIN_VALUE);
            int effectiveDay = Math.max(previousMax, networkDay);
            prefs.edit().putInt(KEY_MAX_SEEN_DAY, effectiveDay).apply();
            if (!LicenseCodec.isWithinActivationWindow(info.issueDay, effectiveDay)) {
                return errorJson(400, "ACTIVATION_EXPIRED", "该激活码已超过 48 小时激活期限，请联系管理员补发");
            }
        }

        prefs.edit()
            .putString(KEY_LICENSE, info.canonicalKey)
            .putLong(KEY_ACTIVATED_AT, System.currentTimeMillis())
            .commit();
        this.activeLicense = info;

        JSONObject response = getStatusJson();
        try {
            response.put("ok", true);
            response.put("msg", "永久授权激活成功");
        } catch (Exception ignored) {
        }
        return response;
    }

    private LicenseCodec.LicenseInfo loadStoredLicense() {
        if (!signatureValid) {
            return null;
        }
        String stored = prefs.getString(KEY_LICENSE, "");
        if (stored == null || stored.isEmpty()) {
            return null;
        }
        LicenseCodec.VerificationResult result = LicenseCodec.verifyLicense(stored, deviceCode);
        if (!result.valid || result.info == null) {
            return null;
        }
        if (!result.info.unlimitedActivation && prefs.getLong(KEY_ACTIVATED_AT, 0L) <= 0L) {
            return null;
        }
        return result.info;
    }

    @SuppressLint("HardwareIds")
    private static String resolveDeviceCode(Context context, SharedPreferences prefs) {
        String androidId = "";
        try {
            androidId = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
        } catch (Exception ignored) {
        }
        String seed;
        if (androidId != null && androidId.trim().length() >= 8
            && !"9774d56d682e549c".equalsIgnoreCase(androidId.trim())) {
            seed = androidId.trim().toLowerCase(Locale.US);
        } else {
            String fallback = prefs.getString(KEY_FALLBACK_SEED, "");
            if (fallback == null || fallback.isEmpty()) {
                fallback = Build.BRAND + "|" + Build.MODEL + "|" + Build.DEVICE + "|" + UUID.randomUUID();
                prefs.edit().putString(KEY_FALLBACK_SEED, fallback).apply();
            }
            seed = fallback;
        }
        return LicenseCodec.deriveDeviceCode(context.getPackageName(), seed);
    }

    @SuppressWarnings("deprecation")
    private static boolean verifyAppSignature(Context context) {
        if (BuildConfig.DEBUG) {
            return true;
        }
        try {
            PackageManager pm = context.getPackageManager();
            String pkg = context.getPackageName();
            Signature[] signatures;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES);
                SigningInfo signingInfo = info.signingInfo;
                if (signingInfo == null) {
                    return false;
                }
                signatures = signingInfo.hasMultipleSigners()
                    ? signingInfo.getApkContentsSigners()
                    : signingInfo.getSigningCertificateHistory();
            } else {
                PackageInfo info = pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES);
                signatures = info.signatures;
            }
            if (signatures == null || signatures.length == 0) {
                return false;
            }
            for (Signature sig : signatures) {
                if (sig != null && RELEASE_CERT_SHA256.equalsIgnoreCase(sha256Hex(sig.toByteArray()))) {
                    return true;
                }
            }
            return false;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String sha256Hex(byte[] bytes) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
        StringBuilder sb = new StringBuilder(64);
        for (byte item : digest) {
            sb.append(String.format(Locale.US, "%02x", item & 0xFF));
        }
        return sb.toString();
    }

    private JSONObject errorJson(int code, String errorCode, String message) {
        JSONObject result = new JSONObject();
        try {
            result.put("code", code);
            result.put("ok", false);
            result.put("activated", isAuthorized());
            result.put("signatureValid", signatureValid);
            result.put("deviceCode", deviceCode);
            result.put("adminContact", ADMIN_CONTACT);
            result.put("errorCode", errorCode);
            result.put("msg", message);
        } catch (Exception ignored) {
        }
        return result;
    }
}
