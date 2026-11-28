package com.redheart.cinemapro;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

final class ApiClient {
    static final byte[] M3U8_AES_KEY = new byte[] {
        (byte) 0xc7, 0x71, (byte) 0x99, (byte) 0x93,
        (byte) 0xcb, 0x5b, (byte) 0x81, (byte) 0xce,
        (byte) 0xb1, 0x48, (byte) 0xf4, (byte) 0xa2,
        0x05, (byte) 0xd4, (byte) 0x8f, 0x05
    };
    private static final byte[] IMAGE_XOR_KEY = "2020-zq3-888".getBytes(StandardCharsets.UTF_8);
    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 12_000;

    private final AppConfig config;
    private final SharedPreferences preferences;
    private final TimedLruCache<String, String> playlistCache = new TimedLruCache<>(160, 5 * 60_000L);
    private final TimedLruCache<String, ImagePayload> imageCache = new TimedLruCache<>(80, 12 * 60 * 60_000L);
    private final TimedLruCache<String, JSONArray> recallCache = new TimedLruCache<>(64, 3 * 60_000L);
    private final ExecutorService recallExecutor = Executors.newFixedThreadPool(4);
    private final Set<String> imageOrigins = new LinkedHashSet<>();
    private volatile String baseUrl;
    private volatile String token;

    ApiClient(Context context, AppConfig config) {
        this.config = config;
        preferences = context.getSharedPreferences("network_session", Context.MODE_PRIVATE);
        token = preferences.getString("token", config.token);
        String savedBase = preferences.getString("base_url", config.apiDomains.get(0));
        baseUrl = config.apiDomains.contains(savedBase) ? savedBase : config.apiDomains.get(0);
        imageOrigins.addAll(config.imageDomains);
    }

    JSONObject loadInitialData() throws Exception {
        JSONObject result = new JSONObject();
        JSONObject categoriesResponse = apiGet("/api/video/classifyList");
        JSONArray categories = categoriesResponse.optJSONArray("data");
        if (categories == null) {
            categories = new JSONArray();
        }
        JSONObject user = new JSONObject();
        user.put("userId", 0);
        user.put("nickName", "本地用户");
        user.put("vipType", 0);
        user.put("freeWatches", 0);
        result.put("code", 200);
        result.put("user", user);
        result.put("domain", baseUrl);
        result.put("categories", categories);
        return result;
    }

    JSONObject loadVideos(String mode, int classifyId, int sortType, int page, int pageSize, long lastId, String query)
        throws Exception {
        JSONObject response;
        JSONArray rawList;
        switch (mode) {
            case "free":
                response = apiGet("/api/video/getFreeVideo?pageSize=" + pageSize + "&page=" + page);
                rawList = response.optJSONArray("data");
                break;
            case "brush":
                response = apiGet("/api/video/getBrushVideo?pageSize=" + pageSize + "&lastId=" + lastId);
                rawList = response.optJSONArray("data");
                break;
            case "short":
                response = apiGet("/api/short/video/getShortVideos?pageSize=" + pageSize + "&page=" + page);
                rawList = response.optJSONArray("data");
                break;
            case "hot":
                response = apiGet("/api/search/hotspot");
                rawList = response.optJSONArray("data");
                break;
            case "search":
                response = apiGet("/api/search/keyWord?pageSize=" + pageSize + "&page=" + page
                    + "&searchWord=" + encodeQuery(query) + "&searchType=1");
                rawList = response.optJSONArray("videoList");
                if (rawList == null) {
                    rawList = response.optJSONArray("data");
                }
                break;
            default:
                if (classifyId == 1) {
                    response = apiGet("/api/video/getBrushVideo?pageSize=" + pageSize + "&lastId=" + lastId);
                } else {
                    response = apiGet("/api/video/queryVideoByClassifyId?pageSize=" + pageSize + "&page=" + page
                        + "&classifyId=" + classifyId + "&sortType=" + sortType);
                }
                rawList = response.optJSONArray("data");
                break;
        }

        if (rawList == null) {
            rawList = new JSONArray();
        }
        JSONArray videos = new JSONArray();
        for (int i = 0; i < rawList.length(); i++) {
            JSONObject item = rawList.optJSONObject(i);
            if (item != null && !item.optString("videoUrl").isEmpty()) {
                videos.put(normalizeVideo(item));
            }
        }
        JSONObject result = new JSONObject();
        result.put("code", 200);
        result.put("data", videos);
        result.put("count", videos.length());
        return result;
    }

    void close() {
        recallExecutor.shutdownNow();
    }

    static List<String> parseCsvParam(String raw, int maxItems) {
        List<String> items = new ArrayList<>();
        if (raw == null || raw.isEmpty() || maxItems <= 0) {
            return items;
        }
        Set<String> seen = new LinkedHashSet<>();
        for (String part : raw.split(",")) {
            String trimmed = part == null ? "" : part.trim();
            if (!trimmed.isEmpty() && seen.add(trimmed)) {
                items.add(trimmed);
                if (items.size() >= maxItems) {
                    break;
                }
            }
        }
        return items;
    }

    static List<Integer> parseIntCsvParam(String raw, int maxItems) {
        List<Integer> items = new ArrayList<>();
        if (raw == null || raw.isEmpty() || maxItems <= 0) {
            return items;
        }
        Set<Integer> seen = new LinkedHashSet<>();
        for (String part : raw.split(",")) {
            String trimmed = part == null ? "" : part.trim();
            if (trimmed.isEmpty()) {
                continue;
            }
            try {
                int parsed = Integer.parseInt(trimmed);
                if (parsed > 2 && seen.add(parsed)) {
                    items.add(parsed);
                    if (items.size() >= maxItems) {
                        break;
                    }
                }
            } catch (NumberFormatException ignored) {
            }
        }
        return items;
    }

    JSONObject loadRecommended(
        String tagsCsv,
        String authorsCsv,
        String classifiesCsv,
        int page,
        long lastId,
        boolean bypassCache
    ) throws Exception {
        int safePage = Math.max(1, page);
        long safeLastId = Math.max(0L, lastId);
        List<String> tags = parseCsvParam(tagsCsv, 3);
        List<String> authors = parseCsvParam(authorsCsv, 1);
        List<Integer> classifies = parseIntCsvParam(classifiesCsv, 1);

        List<RecallTask> tasks = new ArrayList<>();
        for (String tag : tags) {
            tasks.add(new RecallTask(
                "tag:" + tag,
                "/api/search/keyWord?pageSize=20&page=" + safePage + "&searchWord=" + encodeQuery(tag) + "&searchType=1",
                false,
                true
            ));
        }
        if (!authors.isEmpty() && tasks.size() < 4) {
            String author = authors.get(0);
            tasks.add(new RecallTask(
                "author:" + author,
                "/api/search/keyWord?pageSize=12&page=" + safePage + "&searchWord=" + encodeQuery(author) + "&searchType=1",
                false,
                true
            ));
        }
        if (!classifies.isEmpty() && tasks.size() < 4) {
            int cid = classifies.get(0);
            int sort = (safePage % 2 == 1) ? 2 : 1;
            tasks.add(new RecallTask(
                "classify:" + cid,
                "/api/video/queryVideoByClassifyId?pageSize=20&page=" + safePage + "&classifyId=" + cid + "&sortType=" + sort,
                false,
                true
            ));
        }
        tasks.add(new RecallTask(
            "explore",
            "/api/video/getBrushVideo?pageSize=24&lastId=" + safeLastId,
            true,
            false
        ));
        if (tags.isEmpty() && classifies.isEmpty() && safePage == 1) {
            tasks.add(new RecallTask("hot", "/api/search/hotspot", false, true));
        }

        RecallMergeResult merged = executeRecallTasks(tasks, 10_000L, bypassCache, 0L);
        JSONObject result = new JSONObject();
        result.put("code", 200);
        result.put("data", merged.videos);
        result.put("count", merged.videos.length());
        result.put("nextLastId", merged.brushLastId > 0 ? merged.brushLastId : safeLastId);
        return result;
    }

    JSONObject loadRelated(long excludeVideoId, String tagsCsv, String author, String fallbackKeyword) throws Exception {
        List<String> tags = parseCsvParam(tagsCsv, 2);
        List<RecallTask> tasks = new ArrayList<>();
        for (String tag : tags) {
            tasks.add(new RecallTask(
                "tag:" + tag,
                "/api/search/keyWord?pageSize=16&page=1&searchWord=" + encodeQuery(tag) + "&searchType=1",
                false,
                true
            ));
        }
        String cleanAuthor = author == null ? "" : author.trim();
        if (!cleanAuthor.isEmpty() && !"官方推荐".equals(cleanAuthor) && !"精选频道".equals(cleanAuthor) && tasks.size() < 3) {
            tasks.add(new RecallTask(
                "author:" + cleanAuthor,
                "/api/search/keyWord?pageSize=12&page=1&searchWord=" + encodeQuery(cleanAuthor) + "&searchType=1",
                false,
                true
            ));
        }
        String cleanFallback = fallbackKeyword == null ? "" : fallbackKeyword.trim();
        if (tasks.isEmpty() && !cleanFallback.isEmpty()) {
            tasks.add(new RecallTask(
                "title",
                "/api/search/keyWord?pageSize=16&page=1&searchWord=" + encodeQuery(cleanFallback) + "&searchType=1",
                false,
                true
            ));
        }
        if (tasks.isEmpty()) {
            tasks.add(new RecallTask("explore", "/api/video/getBrushVideo?pageSize=16&lastId=0", true, false));
        }

        RecallMergeResult merged = executeRecallTasks(tasks, 8_000L, false, excludeVideoId);
        JSONObject result = new JSONObject();
        result.put("code", 200);
        result.put("data", merged.videos);
        result.put("count", merged.videos.length());
        return result;
    }

    private RecallMergeResult executeRecallTasks(
        List<RecallTask> tasks,
        long timeoutMs,
        boolean bypassCache,
        long excludeVideoId
    ) throws Exception {
        List<Future<RecallOutcome>> futures = new ArrayList<>(tasks.size());
        for (RecallTask task : tasks) {
            futures.add(recallExecutor.submit(() -> runRecallTask(task, bypassCache)));
        }

        Map<Long, JSONObject> merged = new LinkedHashMap<>();
        long brushLastId = 0L;
        int successCount = 0;
        Exception lastError = null;

        for (int i = 0; i < futures.size(); i++) {
            RecallTask task = tasks.get(i);
            try {
                RecallOutcome outcome = futures.get(i).get(timeoutMs, TimeUnit.MILLISECONDS);
                successCount++;
                if (task.isBrush && outcome.items.length() > 0) {
                    JSONObject last = outcome.items.optJSONObject(outcome.items.length() - 1);
                    if (last != null) {
                        brushLastId = last.optLong("videoId", brushLastId);
                    }
                }
                for (int j = 0; j < outcome.items.length(); j++) {
                    JSONObject item = outcome.items.optJSONObject(j);
                    if (item == null) {
                        continue;
                    }
                    long videoId = item.optLong("videoId");
                    if (videoId <= 0 || videoId == excludeVideoId) {
                        continue;
                    }
                    JSONObject existing = merged.get(videoId);
                    if (existing == null) {
                        JSONObject copy = new JSONObject(item.toString());
                        JSONArray sources = new JSONArray();
                        sources.put(task.sourceTag);
                        copy.put("recallSources", sources);
                        merged.put(videoId, copy);
                    } else {
                        JSONArray sources = existing.optJSONArray("recallSources");
                        if (sources == null) {
                            sources = new JSONArray();
                            existing.put("recallSources", sources);
                        }
                        appendUnique(sources, task.sourceTag);
                    }
                }
            } catch (Exception error) {
                lastError = error;
            }
        }

        if (successCount == 0 && merged.isEmpty() && lastError != null) {
            throw lastError;
        }
        JSONArray array = new JSONArray();
        for (JSONObject item : merged.values()) {
            array.put(item);
        }
        return new RecallMergeResult(array, brushLastId);
    }

    private RecallOutcome runRecallTask(RecallTask task, boolean bypassCache) throws Exception {
        if (task.cacheable && !bypassCache) {
            JSONArray cached = recallCache.get(task.endpoint);
            if (cached != null) {
                return new RecallOutcome(cached);
            }
        }
        JSONObject response = apiGet(task.endpoint);
        JSONArray rawList = response.optJSONArray("videoList");
        if (rawList == null) {
            rawList = response.optJSONArray("data");
        }
        JSONArray normalized = new JSONArray();
        if (rawList != null) {
            for (int i = 0; i < rawList.length(); i++) {
                JSONObject item = rawList.optJSONObject(i);
                if (item != null && !item.optString("videoUrl").isEmpty()) {
                    normalized.put(normalizeVideo(item));
                }
            }
        }
        if (task.cacheable) {
            recallCache.put(task.endpoint, normalized);
        }
        return new RecallOutcome(normalized);
    }

    private static void appendUnique(JSONArray array, String value) {
        for (int i = 0; i < array.length(); i++) {
            if (value.equals(array.optString(i))) {
                return;
            }
        }
        array.put(value);
    }

    String fetchM3u8(String videoPath, long videoId) throws Exception {
        String cleanPath = videoPath == null ? "" : videoPath.replaceFirst("^/+", "");
        String cacheKey = videoId + ":" + cleanPath;
        String cached = playlistCache.get(cacheKey);
        if (cached != null) {
            return cached;
        }

        TextPayload playlist = null;
        if (!cleanPath.isEmpty()) {
            playlist = tryPlaylist(baseUrl + "/api/m3u8/decode?path=" + encodePathQuery(cleanPath));
        }

        String authKey = "";
        String playPath = "";
        if (playlist == null && videoId > 0) {
            JSONObject watch = apiGet("/api/video/can/watch?videoId=" + videoId);
            cleanPath = watch.optString("videoUrl", cleanPath).replaceFirst("^/+", "");
            authKey = watch.optString("authKey");
            playPath = watch.optString("playPath");
        }

        if (playlist == null && isHttpsUrl(playPath)) {
            playlist = tryPlaylist(playPath);
        }
        if (playlist == null && !authKey.isEmpty() && !cleanPath.isEmpty()) {
            playlist = tryPlaylist(baseUrl + "/api/m3u8/decode/authPath?auth_key=" + encodeQuery(authKey)
                + "&path=" + encodePathQuery(cleanPath));
        }
        if (playlist == null && !cleanPath.isEmpty()) {
            playlist = tryPlaylist(baseUrl + "/api/m3u8/decode/dynamic?path=" + encodePathQuery(cleanPath));
        }
        if (playlist == null) {
            throw new IOException("Unable to load the playlist");
        }

        String rewritten = M3u8Rewriter.rewrite(playlist.text, playlist.finalUrl);
        playlistCache.put(cacheKey, rewritten);
        return rewritten;
    }

    ImagePayload fetchImage(String path) throws Exception {
        String normalized = path == null ? "" : path.trim();
        ImagePayload cached = imageCache.get(normalized);
        if (cached != null) {
            return cached;
        }

        List<String> candidates = new ArrayList<>();
        if (isHttpsUrl(normalized)) {
            URI uri = URI.create(normalized);
            if (!isAllowedImageHost(uri.getHost())) {
                throw new IOException("Image host is not allowed");
            }
            candidates.add(normalized);
        } else {
            String relative = normalized.replaceFirst("^/+", "");
            synchronized (imageOrigins) {
                for (String origin : imageOrigins) {
                    candidates.add(origin + "/" + relative);
                }
            }
        }

        IOException lastError = null;
        for (String url : candidates) {
            try {
                HttpURLConnection connection = open(url, false);
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36");
                connection.setRequestProperty("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");
                connection.setRequestProperty("Referer", baseUrl + "/");
                int status = connection.getResponseCode();
                if (status >= 200 && status < 300) {
                    byte[] bytes = readAll(connection.getInputStream());
                    if (bytes.length > 64) {
                        decryptImagePrefix(bytes);
                        ImagePayload payload = new ImagePayload(bytes, detectMime(bytes));
                        imageCache.put(normalized, payload);
                        return payload;
                    }
                }
                connection.disconnect();
            } catch (IOException error) {
                lastError = error;
            }
        }
        throw lastError != null ? lastError : new IOException("Image not found");
    }

    long fetchNetworkTimeMillis() {
        List<String> origins = new ArrayList<>();
        origins.add(baseUrl);
        for (String domain : config.apiDomains) {
            if (!origins.contains(domain)) {
                origins.add(domain);
            }
        }
        synchronized (imageOrigins) {
            for (String origin : imageOrigins) {
                if (!origins.contains(origin)) {
                    origins.add(origin);
                }
            }
        }
        for (String origin : origins) {
            HttpURLConnection connection = null;
            try {
                connection = open(origin + "/", false);
                connection.setRequestMethod("HEAD");
                connection.setConnectTimeout(5_000);
                connection.setReadTimeout(5_000);
                connection.getResponseCode();
                long serverDate = connection.getDate();
                if (serverDate > 1_700_000_000_000L) {
                    return serverDate;
                }
            } catch (Exception ignored) {
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        }
        return -1L;
    }

    private JSONObject apiGet(String endpoint) throws Exception {
        List<String> domains = new ArrayList<>();
        domains.add(baseUrl);
        for (String domain : config.apiDomains) {
            if (!domains.contains(domain)) {
                domains.add(domain);
            }
        }

        Exception lastError = null;
        for (String domain : domains) {
            try {
                HttpURLConnection connection = open(domain + endpoint, true);
                int status = connection.getResponseCode();
                String refreshedToken = connection.getHeaderField("refresh-authorization");
                if (refreshedToken != null && !refreshedToken.isEmpty()) {
                    token = refreshedToken;
                    preferences.edit().putString("token", refreshedToken).apply();
                }
                if (status < 200 || status >= 300) {
                    connection.disconnect();
                    continue;
                }
                JSONObject root = new JSONObject(new String(readAll(connection.getInputStream()), StandardCharsets.UTF_8));
                connection.disconnect();
                String encData = root.optString("encData");
                JSONObject decoded = encData.isEmpty() ? root : new JSONObject(aesCbcDecrypt(token, encData));
                baseUrl = domain;
                preferences.edit().putString("base_url", domain).apply();
                return decoded;
            } catch (Exception error) {
                lastError = error;
            }
        }
        throw lastError != null ? lastError : new IOException("All API domains failed");
    }

    private TextPayload tryPlaylist(String url) {
        try {
            HttpURLConnection connection = open(url, true);
            int status = connection.getResponseCode();
            if (status >= 200 && status < 300) {
                String text = new String(readAll(connection.getInputStream()), StandardCharsets.UTF_8);
                String finalUrl = connection.getURL().toString();
                connection.disconnect();
                if (text.contains("#EXTM3U")) {
                    return new TextPayload(text, finalUrl);
                }
            }
            connection.disconnect();
        } catch (Exception ignored) {
        }
        return null;
    }

    private HttpURLConnection open(String url, boolean authenticated) throws IOException {
        URL parsed = new URL(url);
        if (!"https".equalsIgnoreCase(parsed.getProtocol())) {
            throw new IOException("Cleartext network access is disabled");
        }
        HttpURLConnection connection = (HttpURLConnection) parsed.openConnection();
        connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
        connection.setReadTimeout(READ_TIMEOUT_MS);
        connection.setInstanceFollowRedirects(true);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("User-Agent", "okhttp/4.12.0");
        if (authenticated) {
            for (java.util.Map.Entry<String, String> header : requestHeaders().entrySet()) {
                connection.setRequestProperty(header.getKey(), header.getValue());
            }
        }
        return connection;
    }

    private java.util.Map<String, String> requestHeaders() {
        java.util.Map<String, String> headers = new java.util.LinkedHashMap<>();
        String millis = Long.toString(System.currentTimeMillis());
        String timestamp = millis.substring(3, 11);
        headers.put("Content-Type", "application/json");
        headers.put("device", "Android");
        headers.put("deviceBrand", android.os.Build.BRAND);
        headers.put("deviceModel", android.os.Build.MODEL);
        headers.put("systemVersion", Integer.toString(android.os.Build.VERSION.SDK_INT));
        headers.put("systemName", "Android");
        headers.put("appVersion", BuildConfig.VERSION_NAME);
        headers.put("deviceId", config.deviceId);
        headers.put("t", timestamp);
        headers.put("s", md5Hex(timestamp));
        headers.put("aut", token);
        return headers;
    }

    private static JSONObject normalizeVideo(JSONObject source) throws Exception {
        String cover = firstString(source.optJSONArray("coverImg"));
        String vertical = firstString(source.optJSONArray("verticalImg"));
        String selectedCover = cover.isEmpty() ? vertical : cover;
        String logo = source.optString("logo");
        long videoId = source.optLong("videoId");
        String videoUrl = source.optString("videoUrl");

        JSONObject video = new JSONObject();
        video.put("videoId", videoId);
        video.put("title", source.optString("title", "未命名视频").trim());
        video.put("subtitle", source.optString("subtitle"));
        video.put("videoUrl", videoUrl);
        video.put("coverUrl", selectedCover.isEmpty() ? "" : "/api/img?path=" + encodeQuery(selectedCover));
        video.put("verticalCoverUrl", (vertical.isEmpty() ? selectedCover : vertical).isEmpty() ? ""
            : "/api/img?path=" + encodeQuery(vertical.isEmpty() ? selectedCover : vertical));
        video.put("avatarUrl", logo.isEmpty() ? "" : "/api/img?path=" + encodeQuery(logo));
        video.put("playTime", source.optLong("playTime"));
        video.put("width", source.optInt("width", 1280));
        video.put("height", source.optInt("height", 720));
        video.put("nickName", source.optString("nickName", "官方推荐"));
        video.put("userId", source.optLong("userId"));
        video.put("watchNum", source.optLong("fakeWatchNum"));
        video.put("likes", source.optLong("fakeLikes"));
        video.put("favorites", source.optLong("fakeFavorites"));
        video.put("commentNum", source.optLong("commentNum"));
        video.put("tags", source.optJSONArray("tagTitles") == null ? new JSONArray() : source.optJSONArray("tagTitles"));
        video.put("createdAt", source.optString("createdAt"));
        video.put("m3u8Url", videoUrl.isEmpty() ? "" : "/api/m3u8?videoId=" + videoId + "&path=" + encodeQuery(videoUrl));
        return video;
    }

    private boolean isAllowedImageHost(String host) {
        if (host == null) {
            return false;
        }
        synchronized (imageOrigins) {
            for (String origin : imageOrigins) {
                if (host.equalsIgnoreCase(URI.create(origin).getHost())) {
                    return true;
                }
            }
        }
        return false;
    }

    private static String firstString(JSONArray values) {
        return values == null || values.length() == 0 ? "" : values.optString(0, "");
    }

    private static boolean isHttpsUrl(String value) {
        try {
            URI uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String encodeQuery(String value) {
        try {
            return URLEncoder.encode(value == null ? "" : value, "UTF-8").replace("+", "%20");
        } catch (java.io.UnsupportedEncodingException error) {
            throw new IllegalStateException(error);
        }
    }

    private static String encodePathQuery(String value) {
        return encodeQuery(value).replace("%2F", "/");
    }

    private static String aesCbcDecrypt(String token, String encoded) throws Exception {
        byte[] key = token.substring(2, 18).getBytes(StandardCharsets.UTF_8);
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(key));
        byte[] decrypted = cipher.doFinal(android.util.Base64.decode(encoded, android.util.Base64.DEFAULT));
        return new String(decrypted, StandardCharsets.UTF_8);
    }

    private static String md5Hex(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("MD5").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder(32);
            for (byte item : digest) {
                result.append(String.format(Locale.US, "%02x", item & 0xff));
            }
            return result.toString();
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    private static byte[] readAll(InputStream stream) throws IOException {
        try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
            return output.toByteArray();
        }
    }

    private static void decryptImagePrefix(byte[] bytes) {
        if (isPlainImage(bytes)) {
            return;
        }
        int limit = Math.min(100, bytes.length);
        for (int i = 0; i < limit; i++) {
            bytes[i] ^= IMAGE_XOR_KEY[i % IMAGE_XOR_KEY.length];
        }
    }

    private static boolean isPlainImage(byte[] bytes) {
        return startsWith(bytes, new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47})
            || startsWith(bytes, new byte[] {(byte) 0xff, (byte) 0xd8, (byte) 0xff})
            || startsWith(bytes, "GIF".getBytes(StandardCharsets.US_ASCII))
            || (startsWith(bytes, "RIFF".getBytes(StandardCharsets.US_ASCII)) && bytes.length > 12
                && new String(bytes, 8, 4, StandardCharsets.US_ASCII).equals("WEBP"));
    }

    private static String detectMime(byte[] bytes) {
        if (startsWith(bytes, new byte[] {(byte) 0x89, 0x50, 0x4e, 0x47})) {
            return "image/png";
        }
        if (startsWith(bytes, "GIF".getBytes(StandardCharsets.US_ASCII))) {
            return "image/gif";
        }
        if (startsWith(bytes, "RIFF".getBytes(StandardCharsets.US_ASCII))) {
            return "image/webp";
        }
        return "image/jpeg";
    }

    private static boolean startsWith(byte[] bytes, byte[] prefix) {
        if (bytes.length < prefix.length) {
            return false;
        }
        for (int i = 0; i < prefix.length; i++) {
            if (bytes[i] != prefix[i]) {
                return false;
            }
        }
        return true;
    }

    static final class ImagePayload {
        final byte[] bytes;
        final String mimeType;

        ImagePayload(byte[] bytes, String mimeType) {
            this.bytes = bytes;
            this.mimeType = mimeType;
        }
    }

    private static final class TextPayload {
        final String text;
        final String finalUrl;

        TextPayload(String text, String finalUrl) {
            this.text = text;
            this.finalUrl = finalUrl;
        }
    }

    private static final class RecallTask {
        final String sourceTag;
        final String endpoint;
        final boolean isBrush;
        final boolean cacheable;

        RecallTask(String sourceTag, String endpoint, boolean isBrush, boolean cacheable) {
            this.sourceTag = sourceTag;
            this.endpoint = endpoint;
            this.isBrush = isBrush;
            this.cacheable = cacheable;
        }
    }

    private static final class RecallOutcome {
        final JSONArray items;

        RecallOutcome(JSONArray items) {
            this.items = items;
        }
    }

    private static final class RecallMergeResult {
        final JSONArray videos;
        final long brushLastId;

        RecallMergeResult(JSONArray videos, long brushLastId) {
            this.videos = videos;
            this.brushLastId = brushLastId;
        }
    }
}
