package com.redheart.cinemapro;

import static org.junit.Assert.*;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public final class CurrentSourceClientTest {
    @Test public void excludesAdsAndDuplicatesWithoutReusingTheirPlaybackLinks() throws Exception {
        JSONObject video = new JSONObject().put("id", 42).put("title", "Example")
            .put("duration", 90).put("cover_horizontal", "https://images.example/cover.jpg");
        JSONObject ad = new JSONObject(video.toString()).put("id", 43).put("ad_slot_name", "banner")
            .put("mv_m3u8", "https://ads.example/list.m3u8");
        JSONArray result = CurrentSourceClient.normalizeRows(new JSONArray().put(video).put(ad).put(video).put(new JSONObject().put("id", 44)));
        assertEquals(1, result.length());
        JSONObject item = result.getJSONObject(0);
        assertEquals("current-42", item.getString("videoId"));
        assertEquals("42", item.getString("contentId"));
        assertEquals("", item.getString("m3u8Url"));
        assertTrue(item.getString("coverUrl").startsWith("/api/source/image?"));
    }

    @Test public void trustsImageBytesRatherThanEncryptedResponseContentType() {
        assertEquals("image/webp", CurrentSourceClient.imageMime(new byte[] {'R','I','F','F',0,0,0,0,'W','E','B','P'}));
        assertEquals("", CurrentSourceClient.imageMime(new byte[] {1,2,3,4}));
        assertEquals("", CurrentSourceClient.imageMime(new byte[0]));
    }
}
