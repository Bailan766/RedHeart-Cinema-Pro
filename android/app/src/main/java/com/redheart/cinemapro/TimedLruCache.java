package com.redheart.cinemapro;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

final class TimedLruCache<K, V> {
    private final int maxEntries;
    private final long ttlMillis;
    private final LinkedHashMap<K, Entry<V>> entries = new LinkedHashMap<>(16, 0.75f, true);

    TimedLruCache(int maxEntries, long ttlMillis) {
        if (maxEntries < 1 || ttlMillis < 1) {
            throw new IllegalArgumentException("Cache bounds must be positive");
        }
        this.maxEntries = maxEntries;
        this.ttlMillis = ttlMillis;
    }

    synchronized V get(K key) {
        Entry<V> entry = entries.get(key);
        if (entry == null) {
            return null;
        }
        if (entry.expiresAt <= System.currentTimeMillis()) {
            entries.remove(key);
            return null;
        }
        return entry.value;
    }

    synchronized void put(K key, V value) {
        entries.put(key, new Entry<>(value, System.currentTimeMillis() + ttlMillis));
        pruneExpired();
        while (entries.size() > maxEntries) {
            Iterator<Map.Entry<K, Entry<V>>> iterator = entries.entrySet().iterator();
            iterator.next();
            iterator.remove();
        }
    }

    synchronized int size() {
        pruneExpired();
        return entries.size();
    }

    synchronized void clear() {
        entries.clear();
    }

    private void pruneExpired() {
        long now = System.currentTimeMillis();
        entries.entrySet().removeIf(entry -> entry.getValue().expiresAt <= now);
    }

    private static final class Entry<V> {
        final V value;
        final long expiresAt;

        Entry(V value, long expiresAt) {
            this.value = value;
            this.expiresAt = expiresAt;
        }
    }
}
