package com.redheart.cinemapro;

import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class M3u8RewriterTest {
    @Test
    public void rewritesKeyAndRelativeMediaUrls() {
        String playlist = "#EXTM3U\n"
            + "#EXT-X-KEY:METHOD=AES-128,URI=\"secret.key\"\n"
            + "segment-1.ts\n"
            + "../segment-2.ts\n";

        String rewritten = M3u8Rewriter.rewrite(
            playlist,
            "https://media.example/video/master/index.m3u8"
        );

        assertTrue(rewritten.contains("URI=\"/api/key\""));
        assertTrue(rewritten.contains("https://media.example/video/master/segment-1.ts"));
        assertTrue(rewritten.contains("https://media.example/video/segment-2.ts"));
    }

    @Test
    public void keepsAbsoluteUrlsUnchanged() {
        String rewritten = M3u8Rewriter.rewrite(
            "#EXTM3U\nhttps://cdn.example/segment.ts\n",
            "https://media.example/master.m3u8"
        );

        assertTrue(rewritten.contains("https://cdn.example/segment.ts"));
    }
}
