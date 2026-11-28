package com.redheart.cinemapro;

import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

final class AppConfig {
    final List<String> apiDomains;
    final List<String> imageDomains;
    final String token;
    final String deviceId;

    AppConfig() {
        apiDomains = parseHttpsOrigins(BuildConfig.API_DOMAINS);
        imageDomains = parseHttpsOrigins(BuildConfig.IMAGE_DOMAINS);
        token = BuildConfig.API_TOKEN;
        deviceId = BuildConfig.DEVICE_ID;
        if (apiDomains.isEmpty() || imageDomains.isEmpty() || token.isEmpty() || deviceId.isEmpty()) {
            throw new IllegalStateException("Incomplete application configuration");
        }
    }

    private static List<String> parseHttpsOrigins(String raw) {
        Set<String> values = new LinkedHashSet<>();
        for (String candidate : raw.split(",")) {
            String value = candidate.trim();
            if (value.isEmpty()) {
                continue;
            }
            URI uri = URI.create(value);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) {
                throw new IllegalArgumentException("Only HTTPS origins are supported: " + value);
            }
            values.add(value.replaceAll("/+$", ""));
        }
        return Collections.unmodifiableList(new ArrayList<>(values));
    }
}
