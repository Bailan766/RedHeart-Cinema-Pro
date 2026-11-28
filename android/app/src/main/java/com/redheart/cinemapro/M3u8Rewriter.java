package com.redheart.cinemapro;

import java.net.URI;
import java.util.regex.Pattern;

final class M3u8Rewriter {
    private static final Pattern KEY_URI = Pattern.compile("URI=\\\"[^\\\"]*\\\"");

    private M3u8Rewriter() {}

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
