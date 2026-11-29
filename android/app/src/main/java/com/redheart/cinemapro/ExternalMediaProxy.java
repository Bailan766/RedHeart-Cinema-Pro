package com.redheart.cinemapro;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/** Same-origin transport for public HTTPS HLS. Never attaches ApiClient credentials. */
final class ExternalMediaProxy {
    interface ConnectionFactory {
        HttpURLConnection open(URL url) throws IOException;
    }

    static final class Payload {
        final int status;
        final String mime;
        final Map<String, String> headers;
        final InputStream stream;

        Payload(int status, String mime, Map<String, String> headers, InputStream stream) {
            this.status = status;
            this.mime = mime;
            this.headers = headers;
            this.stream = stream;
        }
    }

    static Payload fetch(String address, Map<String, String> requestHeaders) throws IOException {
        return fetch(address, requestHeaders, url -> (HttpURLConnection) url.openConnection());
    }

    static Payload fetch(String address, Map<String, String> requestHeaders, ConnectionFactory factory) throws IOException {
        URL url = new URL(address);
        for (int redirects = 0; redirects <= 5; redirects++) {
            validate(url);
            HttpURLConnection connection = factory.open(url);
            boolean streaming = false;
            try {
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(15000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 RedHeart/" + BuildConfig.VERSION_NAME);
                connection.setRequestProperty("Accept", "*/*");
                connection.setRequestProperty("Accept-Encoding", "identity");
                for (Map.Entry<String, String> header : requestHeaders.entrySet()) {
                    if ("Range".equalsIgnoreCase(header.getKey()) || "If-Range".equalsIgnoreCase(header.getKey())) {
                        connection.setRequestProperty(header.getKey(), header.getValue());
                    }
                }
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new IOException("Media redirect has no destination");
                    url = new URL(url, location);
                    continue;
                }
                Map<String, String> headers = new LinkedHashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("Access-Control-Allow-Origin", "https://app.local");
                headers.put("X-Content-Type-Options", "nosniff");
                if (status < 200 || status >= 300) {
                    return new Payload(status, "text/plain", headers, new ByteArrayInputStream(
                        ("Media server returned HTTP " + status).getBytes(StandardCharsets.UTF_8)));
                }
                String contentType = connection.getContentType();
                String mime = contentType == null ? "application/octet-stream" : contentType.split(";", 2)[0].trim();
                boolean playlist = url.getPath().toLowerCase(Locale.ROOT).endsWith(".m3u8")
                    || mime.toLowerCase(Locale.ROOT).contains("mpegurl");
                if (playlist) {
                    String text;
                    try (InputStream in = connection.getInputStream()) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buffer = new byte[8192];
                        int count;
                        while ((count = in.read(buffer)) != -1) {
                            if (out.size() + count > 2 * 1024 * 1024) throw new IOException("HLS playlist is too large");
                            out.write(buffer, 0, count);
                        }
                        text = new String(out.toByteArray(), StandardCharsets.UTF_8);
                    }
                    if (!text.trim().startsWith("#EXTM3U")) throw new IOException("Invalid HLS playlist");
                    byte[] rewritten = M3u8Rewriter.rewriteExternal(text, url.toString()).getBytes(StandardCharsets.UTF_8);
                    return new Payload(status, "application/vnd.apple.mpegurl", headers, new ByteArrayInputStream(rewritten));
                }
                for (String name : new String[] { "Content-Length", "Content-Range", "Accept-Ranges" }) {
                    String value = connection.getHeaderField(name);
                    if (value != null) headers.put(name, value);
                }
                InputStream stream = new FilterInputStream(connection.getInputStream()) {
                    @Override public void close() throws IOException {
                        try { super.close(); } finally { connection.disconnect(); }
                    }
                };
                streaming = true;
                return new Payload(status, mime, headers, stream);
            } finally {
                if (!streaming) connection.disconnect();
            }
        }
        throw new IOException("Too many media redirects");
    }

    private static void validate(URL url) throws IOException {
        if (!"https".equalsIgnoreCase(url.getProtocol()) || url.getHost().isEmpty()
                || "app.local".equalsIgnoreCase(url.getHost()) || url.getUserInfo() != null) {
            throw new IOException("Expected an external HTTPS media URL");
        }
    }
}
