package com.redheart.cinemapro;

import static org.junit.Assert.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.Test;

public final class ExternalMediaProxyTest {
    static final class Connection extends HttpURLConnection {
        final Map<String, String> headers = new LinkedHashMap<>();
        final byte[] body;
        boolean disconnected;
        Connection(URL url, int status, String mime, String body) {
            super(url);
            this.responseCode = status;
            this.body = body.getBytes(StandardCharsets.UTF_8);
            headers.put("Content-Type", mime);
        }
        @Override public int getResponseCode() { return responseCode; }
        @Override public String getContentType() { return headers.get("Content-Type"); }
        @Override public String getHeaderField(String name) { return headers.get(name); }
        @Override public InputStream getInputStream() { return new ByteArrayInputStream(body); }
        @Override public void disconnect() { disconnected = true; }
        @Override public boolean usingProxy() { return false; }
        @Override public void connect() {}
    }

    @Test public void forwardsRangeAndStreamsWithoutLeakingCredentials() throws Exception {
        Connection upstream = new Connection(new URL("https://cdn.example/init.mp4"), 206, "video/mp4", "abcd");
        upstream.headers.put("Content-Range", "bytes 0-3/10");
        upstream.headers.put("Content-Length", "4");
        ExternalMediaProxy.Payload result = ExternalMediaProxy.fetch(upstream.getURL().toString(),
            Map.of("range", "bytes=0-3", "aut", "private-token", "Cookie", "private-cookie"), url -> upstream);
        assertEquals(206, result.status);
        assertEquals("bytes=0-3", upstream.getRequestProperty("Range"));
        assertNull(upstream.getRequestProperty("aut"));
        assertNull(upstream.getRequestProperty("Cookie"));
        assertEquals("bytes 0-3/10", result.headers.get("Content-Range"));
        assertFalse(upstream.disconnected);
        assertEquals("abcd", new String(result.stream.readAllBytes(), StandardCharsets.UTF_8));
        result.stream.close();
        assertTrue(upstream.disconnected);
    }

    @Test public void rewritesUsingTheRedirectDestination() throws Exception {
        Connection redirect = new Connection(new URL("https://origin.example/master.m3u8"), 302, "text/plain", "");
        redirect.headers.put("Location", "https://cdn.example/final/master.m3u8");
        Connection playlist = new Connection(new URL("https://cdn.example/final/master.m3u8"), 200,
            "application/vnd.apple.mpegurl", "#EXTM3U\nchild.m3u8\n");
        ExternalMediaProxy.Payload result = ExternalMediaProxy.fetch(redirect.getURL().toString(), Map.of(),
            url -> url.getHost().equals("origin.example") ? redirect : playlist);
        assertTrue(new String(result.stream.readAllBytes(), StandardCharsets.UTF_8)
            .contains(M3u8Rewriter.externalUrl("https://cdn.example/final/child.m3u8")));
        assertTrue(redirect.disconnected);
        assertTrue(playlist.disconnected);
    }

    @Test public void rejectsCleartextRedirectsAndLocalRecursion() throws Exception {
        for (String target : new String[] { "http://cdn.example/video", "https://app.local/api/source/media" }) {
            Connection redirect = new Connection(new URL("https://origin.example/master.m3u8"), 302, "text/plain", "");
            redirect.headers.put("Location", target);
            try {
                ExternalMediaProxy.fetch(redirect.getURL().toString(), Map.of(), url -> redirect);
                fail("Expected the redirected URL to be rejected");
            } catch (IOException expected) {
                assertTrue(redirect.disconnected);
            }
        }
    }

    @Test public void preservesUpstreamErrors() throws Exception {
        Connection upstream = new Connection(new URL("https://cdn.example/master.m3u8"), 403, "text/html", "denied");
        ExternalMediaProxy.Payload result = ExternalMediaProxy.fetch(upstream.getURL().toString(), Map.of(), url -> upstream);
        assertEquals(403, result.status);
        assertTrue(upstream.disconnected);
    }
}
