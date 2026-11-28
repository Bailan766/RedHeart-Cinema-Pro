package com.redheart.cinemapro;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

public final class TimedLruCacheTest {
    @Test
    public void evictsLeastRecentlyUsedEntry() {
        TimedLruCache<String, String> cache = new TimedLruCache<>(2, 10_000);
        cache.put("first", "1");
        cache.put("second", "2");
        assertEquals("1", cache.get("first"));

        cache.put("third", "3");

        assertEquals("1", cache.get("first"));
        assertNull(cache.get("second"));
        assertEquals("3", cache.get("third"));
    }

    @Test
    public void removesExpiredEntries() throws Exception {
        TimedLruCache<String, String> cache = new TimedLruCache<>(2, 5);
        cache.put("item", "value");

        Thread.sleep(25);

        assertNull(cache.get("item"));
        assertEquals(0, cache.size());
    }
}
