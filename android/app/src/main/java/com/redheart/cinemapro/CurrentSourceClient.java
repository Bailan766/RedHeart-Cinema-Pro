package com.redheart.cinemapro;

import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;

/** Content endpoints only. Advertising sections and account credentials are not imported. */
final class CurrentSourceClient {
    private final String clientId;
    private final TimedLruCache<String, ApiClient.ImagePayload> images = new TimedLruCache<>(40, 60 * 60_000L);

    CurrentSourceClient(String clientId) {
        this.clientId = clientId;
    }

    static boolean configured() {
        return !BuildConfig.CURRENT_SOURCE_BASE.isEmpty() && !BuildConfig.CURRENT_SOURCE_KEY.isEmpty()
            && !BuildConfig.CURRENT_SOURCE_IV.isEmpty();
    }

    JSONObject loadVideos(int page, String query, String cursor) throws Exception {
        boolean search = !query.trim().isEmpty();
        JSONObject params = new JSONObject().put("page", Math.max(1, page));
        if (search) params.put("word", query.trim()).put("limit", 20).put("last_ix", page == 1 ? "0" : cursor);
        else params.put("nag_id", 208).put("sort", "new");
        JSONObject data = request(search ? "/api/mv/search" : "/api/tabnew/list_construct", params);
        JSONArray rows = data.optJSONArray(search ? "list" : "bot_style_two");
        if (rows == null) rows = new JSONArray();
        JSONArray videos = normalizeRows(rows);
        String nextCursor = search ? data.optString("last_ix", "0") : "0";
        boolean hasMore = search ? rows.length() > 0 && !nextCursor.equals("0") && !nextCursor.equals(cursor) : videos.length() >= 15;
        return new JSONObject().put("code", 200).put("source", SourcePrefs.CURRENT_APK)
            .put("page", page).put("hasMore", hasMore).put("lastId", nextCursor)
            .put("count", videos.length()).put("data", videos);
    }

    JSONObject loadDetail(String id) throws Exception {
        if (!id.matches("[0-9]{1,18}")) throw new IOException("视频编号无效");
        JSONObject data = request("/api/mv/getDetail", new JSONObject().put("id", id));
        JSONObject detail = data.optJSONObject("detail");
        if (detail == null || !id.equals(String.valueOf(detail.optLong("id")))) throw new IOException("未取得对应视频的详情");
        JSONObject video = normalizeVideo(detail);
        boolean preview = detail.optInt("coins") > 0 && detail.optInt("is_pay") == 0;
        JSONObject sources = detail.optJSONObject(preview ? "preview_sources" : "video_sources");
        String url = sources == null ? "" : sources.optString("url_264");
        if (!isHttps(url)) url = preview ? detail.optString("preview_url") : detail.optString("source_240");
        if (!isHttps(url)) throw new IOException("该内容暂未返回可用播放地址");
        video.put("m3u8Url", M3u8Rewriter.externalUrl(url));
        video.put("previewOnly", preview);
        video.put("resolvedAt", System.currentTimeMillis());
        return new JSONObject().put("code", 200).put("data", video);
    }

    ApiClient.ImagePayload fetchImage(String url) throws Exception {
        ApiClient.ImagePayload cached = images.get(url);
        if (cached != null) return cached;
        ExternalMediaProxy.Payload response = ExternalMediaProxy.fetch(url, java.util.Collections.emptyMap());
        byte[] bytes;
        try (InputStream in = response.stream; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (response.status != 200) throw new IOException("封面加载失败");
            byte[] buffer = new byte[8192]; int n;
            while ((n = in.read(buffer)) != -1) {
                if (out.size() + n > 4 * 1024 * 1024) throw new IOException("封面图片过大");
                out.write(buffer, 0, n);
            }
            bytes = out.toByteArray();
        }
        String mime = imageMime(bytes);
        if (mime.isEmpty()) {
            bytes = CurrentSourceCodec.decryptBytes(bytes, BuildConfig.CURRENT_SOURCE_IMAGE_KEY, BuildConfig.CURRENT_SOURCE_IMAGE_IV);
            mime = imageMime(bytes);
        }
        if (mime.isEmpty()) throw new IOException("封面图片格式不正确");
        ApiClient.ImagePayload image = new ApiClient.ImagePayload(bytes, mime);
        images.put(url, image);
        return image;
    }

    static String imageMime(byte[] bytes) {
        if (bytes.length >= 3 && (bytes[0] & 255) == 255 && (bytes[1] & 255) == 216 && (bytes[2] & 255) == 255) return "image/jpeg";
        if (bytes.length >= 8 && bytes[0] == (byte) 137 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G') return "image/png";
        if (bytes.length >= 12 && new String(bytes, 0, 4, StandardCharsets.US_ASCII).equals("RIFF")
            && new String(bytes, 8, 4, StandardCharsets.US_ASCII).equals("WEBP")) return "image/webp";
        if (bytes.length >= 6 && new String(bytes, 0, 3, StandardCharsets.US_ASCII).equals("GIF")) return "image/gif";
        return "";
    }

    private JSONObject request(String path, JSONObject params) throws Exception {
        if (!configured()) throw new IOException("新内容源尚未配置");
        JSONObject payload = new JSONObject().put("oauth_id", clientId).put("bundleId", "me.yyqjz.mhdxax")
            .put("version", "1.0.2").put("oauth_type", "android").put("device_model", "RedHeart")
            .put("device_brand", "Android").put("support_webp", 1);
        java.util.Iterator<String> keys = params.keys();
        while (keys.hasNext()) { String key = keys.next(); payload.put(key, params.get(key)); }
        String data = Base64.encodeToString(CurrentSourceCodec.encrypt(payload.toString(),
            BuildConfig.CURRENT_SOURCE_KEY, BuildConfig.CURRENT_SOURCE_IV), Base64.NO_WRAP);
        long timestamp = System.currentTimeMillis() / 1000;
        // 上游接口按原始 Base64（保留 '+'、'/'、'='）验签与解码，此处有意不做表单 URL 编码
        String body = "_ver=v2&client=android&timestamp=" + timestamp + "&data=" + data + "&sign="
            + CurrentSourceCodec.sign(data, timestamp, BuildConfig.CURRENT_SOURCE_KEY);
        URL address = new URL(BuildConfig.CURRENT_SOURCE_BASE + path);
        if (!isHttps(address.toString())) throw new IOException("内容接口需要 HTTPS");
        HttpURLConnection connection = (HttpURLConnection) address.openConnection();
        try {
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(12000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setRequestProperty("User-Agent", "Dart/3.4 (dart:io)");
            connection.setDoOutput(true);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (java.io.OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            if (connection.getResponseCode() != 200) throw new IOException("内容接口请求失败（HTTP " + connection.getResponseCode() + "）");
            byte[] response;
            try (InputStream in = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192]; int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size() + n > 4 * 1024 * 1024) throw new IOException("内容响应过大");
                    out.write(buffer, 0, n);
                }
                response = out.toByteArray();
            }
            JSONObject envelope = new JSONObject(new String(response, StandardCharsets.UTF_8));
            if (envelope.optInt("errcode", -1) != 0) throw new IOException("内容接口暂不可用");
            JSONObject decoded = new JSONObject(CurrentSourceCodec.decrypt(Base64.decode(envelope.getString("data"), Base64.DEFAULT),
                BuildConfig.CURRENT_SOURCE_KEY, BuildConfig.CURRENT_SOURCE_IV));
            if (decoded.optInt("status") != 1) throw new IOException("内容服务未返回成功结果");
            JSONObject result = decoded.optJSONObject("data");
            if (result == null) throw new IOException("内容响应格式不正确");
            return result;
        } finally { connection.disconnect(); }
    }

    static JSONArray normalizeRows(JSONArray rows) throws Exception {
        JSONArray result = new JSONArray();
        Set<Long> seen = new LinkedHashSet<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject item = rows.optJSONObject(i);
            if (item == null || item.has("ad_slot_name") || item.has("advertise_code")
                    || !item.has("duration") || item.optLong("id") <= 0 || !seen.add(item.optLong("id"))) continue;
            result.put(normalizeVideo(item));
        }
        return result;
    }

    private static JSONObject normalizeVideo(JSONObject item) throws Exception {
        String id = String.valueOf(item.optLong("id"));
        JSONArray tags = new JSONArray();
        for (String tag : item.optString("tags").split("[,，]")) if (!tag.trim().isEmpty()) tags.put(tag.trim());
        String cover = item.optString("cover_horizontal");
        String vertical = item.optString("cover_vertical");
        return new JSONObject().put("videoId", "current-" + id).put("contentId", id)
            .put("sourceKey", SourcePrefs.CURRENT_APK).put("title", item.optString("title", "未命名视频"))
            .put("coverUrl", imageUrl(cover)).put("verticalCoverUrl", imageUrl(vertical))
            .put("playTime", item.optLong("duration")).put("width", 1280).put("height", 720)
            .put("nickName", item.optString("publisher", "精选频道")).put("tags", tags)
            .put("watchNum", item.optLong("count_play_fake")).put("likeNum", item.optLong("favorites"))
            .put("m3u8Url", "");
    }

    private static boolean isHttps(String value) {
        try {
            URI uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null;
        } catch (Exception ignored) { return false; }
    }

    private static String imageUrl(String value) throws Exception {
        return isHttps(value) ? "/api/source/image?url=" + java.net.URLEncoder.encode(value, "UTF-8") : "";
    }
}
