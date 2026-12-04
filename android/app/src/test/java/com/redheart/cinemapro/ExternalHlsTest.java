package com.redheart.cinemapro;

import static org.junit.Assert.*;
import org.junit.Test;

public final class ExternalHlsTest {
    @Test public void proxiesMasterVariantsAndAlternateAudio() {
        String result = M3u8Rewriter.rewriteExternal("#EXTM3U\r\n"
            + "#EXT-X-MEDIA:TYPE=AUDIO,URI=\"audio/list.m3u8?q=a&v=2\"\r\n"
            + "#EXT-X-STREAM-INF:BANDWIDTH=128000\r\nvideo/list.m3u8\r\n",
            "https://media.example/redirected/master.m3u8");
        assertTrue(result.contains(M3u8Rewriter.externalUrl("https://media.example/redirected/video/list.m3u8")));
        assertTrue(result.contains("URI=\"" + M3u8Rewriter.externalUrl("https://media.example/redirected/audio/list.m3u8?q=a&v=2") + "\""));
    }

    @Test public void proxiesFmp4SegmentsAndPreservesExternalKeys() {
        String result = M3u8Rewriter.rewriteExternal("#EXTM3U\n"
            + "#EXT-X-KEY:METHOD=AES-128,URI=\"../keys/key.bin?token=x\"\n"
            + "#EXT-X-MAP:URI=\"init.mp4\",BYTERANGE=\"100@0\"\n"
            + "#EXT-X-PART:DURATION=0.5,URI=\"part.m4s\"\n"
            + "#EXT-X-KEY:METHOD=NONE\n//cdn.example/segment.m4s\n",
            "https://media.example/video/list.m3u8");
        assertFalse(result.contains("/api/key"));
        assertTrue(result.contains(M3u8Rewriter.externalUrl("https://media.example/keys/key.bin?token=x")));
        assertTrue(result.contains(M3u8Rewriter.externalUrl("https://media.example/video/init.mp4")));
        assertTrue(result.contains(M3u8Rewriter.externalUrl("https://media.example/video/part.m4s")));
        assertTrue(result.contains(M3u8Rewriter.externalUrl("https://cdn.example/segment.m4s")));
        assertTrue(result.contains("#EXT-X-KEY:METHOD=NONE\n"));
        assertTrue(result.contains("BYTERANGE=\"100@0\""));
    }

    @Test public void retainsInlineKeys() {
        String key = "data:application/octet-stream;base64,AAAA";
        assertTrue(M3u8Rewriter.rewriteExternal("#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"" + key + "\"\n",
            "https://media.example/list.m3u8").contains(key));
    }

    @Test public void handlesEmptySpacesAndInvalidUrisWithoutThrowing() {
        String result = M3u8Rewriter.rewriteExternal("#EXTM3U\n"
            + "#EXT-X-KEY:METHOD=AES-128,URI=\"\"\n"
            + "#EXT-X-MAP:URI=\"init part.mp4\"\n"
            + "#EXT-X-KEY:METHOD=AES-128,URI=\"http://[::invalid\"\n"
            + "seg 01.ts\n"
            + "bad[segment].ts\n",
            "https://media.example/video/list.m3u8");
        assertTrue(result.contains("URI=\"\"\n"));
        assertTrue(result.contains("URI=\"" + M3u8Rewriter.externalUrl("https://media.example/video/init%20part.mp4") + "\""));
        assertTrue(result.contains("URI=\"http://[::invalid\""));
        assertTrue(result.contains(M3u8Rewriter.externalUrl("https://media.example/video/seg%2001.ts")));
        assertTrue(result.contains("bad[segment].ts\n"));
    }
}
