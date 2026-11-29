package com.redheart.cinemapro;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class LocalRouter {
    private static final String APP_HOST = "app.local";
    private static final Map<String, String> ASSET_TYPES;
    private final AssetManager assets;
    private final ApiClient apiClient;
    private final LicenseManager licenseManager;
    private final SourcePrefs sourcePrefs;
    private final ExecutorService prefetchExecutor = Executors.newFixedThreadPool(3);
    private final Set<String> activePrefetches = ConcurrentHashMap.newKeySet();

    static {
        Map<String, String> types = new LinkedHashMap<>();
        types.put("/", "text/html");
        types.put("/index.html", "text/html");
        types.put("/app.css", "text/css");
        types.put("/app.js", "application/javascript");
        types.put("/recommender.js", "application/javascript");
        types.put("/icons.js", "application/javascript");
        types.put("/hls.min.js", "application/javascript");
        types.put("/artplayer.js", "application/javascript");
        types.put("/logo.png", "image/png");
        ASSET_TYPES = Collections.unmodifiableMap(types);
    }

    LocalRouter(android.content.Context context, AssetManager assets, ApiClient apiClient, LicenseManager licenseManager) {
        this.assets = assets;
        this.apiClient = apiClient;
        this.licenseManager = licenseManager;
        this.sourcePrefs = new SourcePrefs(context);
    }

    boolean handles(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && APP_HOST.equalsIgnoreCase(uri.getHost());
    }

    WebResourceResponse route(Uri uri) {
        return route(uri, Collections.emptyMap());
    }

    WebResourceResponse route(Uri uri, Map<String, String> requestHeaders) {
        String path = uri.getPath() == null ? "/" : uri.getPath();
        try {
            if (ASSET_TYPES.containsKey(path)) {
                String assetName = "/".equals(path) ? "index.html" : path.substring(1);
                return response(200, "OK", ASSET_TYPES.get(path), charsetFor(ASSET_TYPES.get(path)),
                    assets.open(assetName), cacheHeaders(path));
            }
            if ("/api/license/status".equals(path)) {
                return json(licenseManager.getStatusJson(), 200);
            }
            if ("/api/license/activate".equals(path)) {
                JSONObject activated = licenseManager.activate(value(uri, "key", ""));
                return json(activated, activated.optInt("code", 200));
            }
            // 视频源选择属于界面配置，放在激活闸门之前；内容接口仍受闸门保护
            if ("/api/source".equals(path)) {
                return json(sourceState(), 200);
            }
            if ("/api/source/switch".equals(path)) {
                String key = value(uri, "key", SourcePrefs.LOCAL);
                if (!SourcePrefs.LOCAL.equals(key) && !SourcePrefs.CURRENT_APK.equals(key)) {
                    return json(new JSONObject().put("code", 400).put("msg", "未知视频源"), 400);
                }
                sourcePrefs.set(key);
                return json(sourceState(), 200);
            }
            if (!licenseManager.isAuthorized()) {
                if ("/api/img".equals(path) || "/api/key".equals(path) || "/api/m3u8".equals(path)) {
                    return text("Activation required", "text/plain", 403);
                }
                JSONObject locked = new JSONObject();
                locked.put("code", 403);
                locked.put("msg", "请先完成永久激活");
                locked.put("data", new org.json.JSONArray());
                return json(locked, 403);
            }
            switch (path) {
                case "/api/init":
                    return json(apiClient.loadInitialData(), 200);
                case "/api/videos":
                    return json(apiClient.loadVideos(
                        value(uri, "mode", "classify"),
                        intValue(uri, "classifyId", 2),
                        intValue(uri, "sortType", 1),
                        intValue(uri, "page", 1),
                        boundedPageSize(intValue(uri, "pageSize", 24)),
                        longValue(uri, "lastId", 0),
                        value(uri, "q", "")
                    ), 200);
                case "/api/source/videos":
                    return json(loadSourceVideos(uri), 200);
                case "/api/source/media": {
                    ExternalMediaProxy.Payload media = ExternalMediaProxy.fetch(value(uri, "url", ""), requestHeaders);
                    return response(media.status, media.status >= 400 ? "Error" : "OK", media.mime,
                        media.mime.contains("mpegurl") ? "UTF-8" : null, media.stream, media.headers);
                }
                case "/api/recommend":
                    return json(apiClient.loadRecommended(
                        value(uri, "tags", ""),
                        value(uri, "authors", ""),
                        value(uri, "classifies", ""),
                        intValue(uri, "page", 1),
                        longValue(uri, "lastId", 0),
                        "1".equals(value(uri, "refresh", "0"))
                    ), 200);
                case "/api/related":
                    return json(apiClient.loadRelated(
                        longValue(uri, "videoId", 0),
                        value(uri, "tags", ""),
                        value(uri, "author", ""),
                        value(uri, "q", "")
                    ), 200);
                case "/api/m3u8":
                    String playlist = apiClient.fetchM3u8(value(uri, "path", ""), longValue(uri, "videoId", 0));
                    return bytes(playlist.getBytes(StandardCharsets.UTF_8), "application/vnd.apple.mpegurl", "UTF-8", 200,
                        headers("no-cache"));
                case "/api/prefetch":
                    schedulePrefetch(value(uri, "path", ""), longValue(uri, "videoId", 0));
                    return json(new JSONObject().put("code", 200), 200);
                case "/api/key":
                    return bytes(ApiClient.M3U8_AES_KEY, "application/octet-stream", null, 200,
                        headers("public, max-age=604800"));
                case "/api/img":
                    ApiClient.ImagePayload image = apiClient.fetchImage(value(uri, "path", ""));
                    return bytes(image.bytes, image.mimeType, null, 200, headers("public, max-age=86400"));
                default:
                    return text("Not found", "text/plain", 404);
            }
        } catch (Exception error) {
            try {
                JSONObject body = new JSONObject();
                body.put("code", 500);
                body.put("msg", error.getMessage() == null ? "Request failed" : error.getMessage());
                body.put("data", new org.json.JSONArray());
                return json(body, 500);
            } catch (Exception ignored) {
                return text("Request failed", "text/plain", 500);
            }
        }
    }

    /** 视频源状态：当前选择 + 两个可选项。 */
    private JSONObject sourceState() throws Exception {
        JSONObject out = new JSONObject();
        String current = sourcePrefs.get();
        out.put("code", 200);
        out.put("current", current);
        out.put("currentLabel", SourcePrefs.label(current));
        org.json.JSONArray options = new org.json.JSONArray();

        JSONObject local = new JSONObject();
        local.put("key", SourcePrefs.LOCAL);
        local.put("label", SourcePrefs.label(SourcePrefs.LOCAL));
        local.put("available", true);
        local.put("note", "使用原有视频内容接口");
        options.put(local);

        JSONObject apk = new JSONObject();
        apk.put("key", SourcePrefs.CURRENT_APK);
        apk.put("label", SourcePrefs.label(SourcePrefs.CURRENT_APK));
        apk.put("available", true);
        apk.put("note", "3 条公开示例流，用于检查网络与播放；第三方内容源尚未接通");
        options.put(apk);

        out.put("options", options);
        return out;
    }

    /** 按当前选择取列表。原有源原样转发，不做任何改动。 */
    private static final String EXTRA_ASSET = "source_extra.json";

    private JSONObject loadSourceVideos(Uri uri) throws Exception {
        if (!SourcePrefs.CURRENT_APK.equals(value(uri, "source", sourcePrefs.get()))) {
            return apiClient.loadVideos(value(uri, "mode", "classify"), intValue(uri, "classifyId", 2),
                intValue(uri, "sortType", 1), intValue(uri, "page", 1), boundedPageSize(intValue(uri, "pageSize", 24)),
                longValue(uri, "lastId", 0), value(uri, "q", ""));
        }
        return loadExtraSource(Math.max(1, intValue(uri, "page", 1)), value(uri, "q", ""));
    }

    /** 内置新源：assets/source_extra.json，字段对齐红心 video 模型（m3u8Url 即播放地址）。 */
    private JSONObject loadExtraSource(int page, String query) throws Exception {
        JSONObject out = new JSONObject();
        out.put("code", 200);
        out.put("source", SourcePrefs.CURRENT_APK);
        out.put("page", page);
        out.put("hasMore", false);
        out.put("lastId", 0);
        out.put("data", new org.json.JSONArray());
        out.put("count", 0);
        if (page > 1) return out;
        try (InputStream in = assets.open(EXTRA_ASSET)) {
            java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            int n;
            while ((n = in.read(chunk)) != -1) {
                buf.write(chunk, 0, n);
            }
            JSONObject root = new JSONObject(
                new String(buf.toByteArray(), java.nio.charset.StandardCharsets.UTF_8));
            org.json.JSONArray videos = root.optJSONArray("videos");
            if (videos == null) {
                videos = new org.json.JSONArray();
            }
            org.json.JSONArray normalized = new org.json.JSONArray();
            String needle = query.trim().toLowerCase(java.util.Locale.ROOT);
            for (int i = 0; i < videos.length(); i++) {
                JSONObject video = new JSONObject(videos.getJSONObject(i).toString());
                String searchable = video.optString("title") + " " + video.optString("nickName") + " " + video.optJSONArray("tags");
                if (!needle.isEmpty() && !searchable.toLowerCase(java.util.Locale.ROOT).contains(needle)) continue;
                String url = video.optString("m3u8Url");
                if (!url.startsWith("https://")) throw new java.io.IOException("测试源需要 HTTPS 播放地址");
                video.put("sourceKey", SourcePrefs.CURRENT_APK);
                video.put("m3u8Url", M3u8Rewriter.externalUrl(url));
                normalized.put(video);
            }
            out.put("data", normalized);
            out.put("count", normalized.length());
            out.put("note", root.optString("note", "内置新源"));
        }
        return out;
    }

    void close() {
        prefetchExecutor.shutdownNow();
        apiClient.close();
    }

    private void schedulePrefetch(String path, long videoId) {
        if (path.isEmpty()) {
            return;
        }
        String key = videoId + ":" + path;
        if (!activePrefetches.add(key)) {
            return;
        }
        prefetchExecutor.submit(() -> {
            try {
                apiClient.fetchM3u8(path, videoId);
            } catch (Exception ignored) {
            } finally {
                activePrefetches.remove(key);
            }
        });
    }

    private static int boundedPageSize(int value) {
        return Math.max(1, Math.min(48, value));
    }

    private static String value(Uri uri, String name, String fallback) {
        String value = uri.getQueryParameter(name);
        return value == null ? fallback : value;
    }

    private static int intValue(Uri uri, String name, int fallback) {
        try {
            return Integer.parseInt(value(uri, name, Integer.toString(fallback)));
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static long longValue(Uri uri, String name, long fallback) {
        try {
            return Long.parseLong(value(uri, name, Long.toString(fallback)));
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static WebResourceResponse json(JSONObject value, int status) {
        return bytes(value.toString().getBytes(StandardCharsets.UTF_8), "application/json", "UTF-8", status,
            headers("no-store"));
    }

    private static WebResourceResponse text(String value, String mime, int status) {
        return bytes(value.getBytes(StandardCharsets.UTF_8), mime, "UTF-8", status, headers("no-store"));
    }

    private static WebResourceResponse bytes(byte[] value, String mime, String charset, int status, Map<String, String> headers) {
        return response(status, status >= 400 ? "Error" : "OK", mime, charset, new ByteArrayInputStream(value), headers);
    }

    private static WebResourceResponse response(
        int status,
        String reason,
        String mime,
        String charset,
        InputStream stream,
        Map<String, String> headers
    ) {
        return new WebResourceResponse(mime, charset, status, reason, headers, stream);
    }

    private static Map<String, String> headers(String cacheControl) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Cache-Control", cacheControl);
        headers.put("Access-Control-Allow-Origin", "https://app.local");
        headers.put("X-Content-Type-Options", "nosniff");
        return headers;
    }

    private static Map<String, String> cacheHeaders(String path) {
        return headers(path.endsWith(".html") || path.equals("/") ? "no-cache" : "public, max-age=604800");
    }

    private static String charsetFor(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript") ? "UTF-8" : null;
    }
}
