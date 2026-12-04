package com.redheart.cinemapro;

import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class M3u8Rewriter {
    private static final Pattern KEY_URI = Pattern.compile("URI=\\\"[^\\\"]*\\\"");
    private static final Pattern ATTRIBUTE_URI = Pattern.compile("URI=\"([^\"]*)\"");

    private M3u8Rewriter() {}

    /** Public HLS keeps its own keys and proxies every referenced resource. */
    static String rewriteExternal(String playlist, String finalUrl) {
        URI base = URI.create(finalUrl);
        StringBuilder output = new StringBuilder(playlist.length() + 512);
        for (String raw : playlist.split("\\r?\\n", -1)) {
            String line = raw.trim();
            if (line.startsWith("#")) {
                Matcher matcher = ATTRIBUTE_URI.matcher(line);
                StringBuffer rewritten = new StringBuffer();
                while (matcher.find()) {
                    matcher.appendReplacement(rewritten, Matcher.quoteReplacement(
                        "URI=\"" + resolveExternal(base, matcher.group(1)) + "\""));
                }
                matcher.appendTail(rewritten);
                line = rewritten.toString();
            } else if (!line.isEmpty()) {
                line = resolveExternal(base, line);
            }
            output.append(line).append('\n');
        }
        return output.toString();
    }

    private static String resolveExternal(URI base, String rawRef) {
        String trimmed = rawRef == null ? "" : rawRef.trim();
        if (trimmed.isEmpty() || trimmed.startsWith("data:")) return trimmed;
        try {
            return externalUrl(base.resolve(trimmed).toString());
        } catch (IllegalArgumentException firstError) {
            try {
                return externalUrl(base.resolve(trimmed.replace(" ", "%20")).toString());
            } catch (IllegalArgumentException ignored) {
                return trimmed;
            }
        }
    }

    static String externalUrl(String url) {
        if (url.startsWith("data:")) return url;
        try {
            return "/api/source/media?url=" + URLEncoder.encode(url, StandardCharsets.UTF_8.name());
        } catch (java.io.UnsupportedEncodingException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    static String rewrite(String playlist, String finalUrl) {
        URI base = URI.create(finalUrl);
        StringBuilder output = new StringBuilder(playlist.length() + 256);
        for (String rawLine : playlist.split("\\r?\\n", -1)) {
            String line = rawLine.trim();
            if (line.startsWith("#EXT-X-KEY")) {
                if (KEY_URI.matcher(line).find()) {
                    line = KEY_URI.matcher(line).replaceFirst("URI=\\\"/api/key\\\"");
                } else {
                    line = line + ",URI=\"/api/key\"";
                }
            } else if (!line.isEmpty() && !line.startsWith("#")) {
                line = base.resolve(line).toString();
            }
            output.append(line).append('\n');
        }
        return output.toString();
    }
}
