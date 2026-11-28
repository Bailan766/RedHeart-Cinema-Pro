package com.redheart.cinemapro;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Collections;
import java.util.GregorianCalendar;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class LicenseCodec {
    static final int FORMAT_VERSION = 1;
    static final int KEY_ID_DEFAULT = 1;
    static final int FLAG_NO_ACTIVATION_DEADLINE = 0x01;
    static final int CARD_TYPE_PERMANENT = 0xFF;
    static final long EPOCH_2025_UTC8_MS = 1_735_660_800_000L; // 2025-01-01 00:00:00 UTC+8
    static final long MILLIS_PER_DAY = 86_400_000L;

    static final String DEVICE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final String BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    private static final int[] BASE58_INDEX = new int[128];
    private static final byte[] SIGN_DOMAIN = "RH-CINEMA-LIC-V1|".getBytes(StandardCharsets.UTF_8);
    private static final int PAYLOAD_LEN = 10;
    private static final int SIG_LEN = 64;
    private static final int CRC_LEN = 2;
    private static final int TOTAL_BIN_LEN = PAYLOAD_LEN + SIG_LEN + CRC_LEN;
    private static final Pattern KEY_PATTERN = Pattern.compile("RH[1-9A-HJ-NP-Za-km-z]{96,124}");

    static final Map<Integer, String> DEFAULT_PUBLIC_KEYS;

    static {
        Arrays.fill(BASE58_INDEX, -1);
        for (int i = 0; i < BASE58_ALPHABET.length(); i++) {
            BASE58_INDEX[BASE58_ALPHABET.charAt(i)] = i;
        }
        Map<Integer, String> keys = new LinkedHashMap<>();
        keys.put(
            1,
            "3059301306072a8648ce3d020106082a8648ce3d03010703420004d476c84bb63cc944114bb807efa6cf2922d9e802d1c10a2cb073eb777062c645f44141fb137c8a493d9d275d37343e9632fbb6a01a46d1ec6049e993da340a64"
        );
        DEFAULT_PUBLIC_KEYS = Collections.unmodifiableMap(keys);
    }

    private LicenseCodec() {}

    static String deriveDeviceCode(String packageName, String rawSeed) {
        String safePkg = packageName == null ? "" : packageName.trim();
        String safeSeed = rawSeed == null ? "" : rawSeed.trim();
        byte[] hash = sha256(("RH-CINEMA-DEV-V1|" + safePkg + "|" + safeSeed).getBytes(StandardCharsets.UTF_8));
        long bits = 0L;
        for (int i = 0; i < 6; i++) {
            bits = (bits << 8) | (hash[i] & 0xFFL);
        }
        StringBuilder body = new StringBuilder(10);
        for (int i = 0; i < 9; i++) {
            int idx = (int) ((bits >>> (43 - i * 5)) & 0x1FL);
            body.append(DEVICE_ALPHABET.charAt(idx));
        }
        byte[] chkHash = sha256(("RH-DEV-CHK|" + body).getBytes(StandardCharsets.UTF_8));
        body.append(DEVICE_ALPHABET.charAt(chkHash[0] & 0x1F));
        return "RH-" + body.substring(0, 5) + "-" + body.substring(5, 10);
    }

    static String canonicalizeDeviceCode(String input) {
        if (input == null) {
            return null;
        }
        String cleaned = input.toUpperCase(Locale.US).replaceAll("[^A-Z0-9]", "");
        if (!cleaned.startsWith("RH") || cleaned.length() != 12) {
            return null;
        }
        for (int i = 2; i < 12; i++) {
            if (DEVICE_ALPHABET.indexOf(cleaned.charAt(i)) < 0) {
                return null;
            }
        }
        return cleaned;
    }

    static boolean isValidDeviceCodeChecksum(String input) {
        String canonical = canonicalizeDeviceCode(input);
        if (canonical == null) {
            return false;
        }
        String nine = canonical.substring(2, 11);
        byte[] chkHash = sha256(("RH-DEV-CHK|" + nine).getBytes(StandardCharsets.UTF_8));
        char expected = DEVICE_ALPHABET.charAt(chkHash[0] & 0x1F);
        return canonical.charAt(11) == expected;
    }

    static int computeDeviceTag(String canonicalDeviceCode) {
        byte[] hash = sha256(("RH-DEVTAG|" + canonicalDeviceCode).getBytes(StandardCharsets.UTF_8));
        return ((hash[0] & 0xFF) << 8) | (hash[1] & 0xFF);
    }

    static String extractCandidateKey(String rawInput) {
        if (rawInput == null || rawInput.trim().isEmpty()) {
            return null;
        }
        Matcher direct = KEY_PATTERN.matcher(rawInput);
        if (direct.find()) {
            return direct.group();
        }
        String collapsed = rawInput.replaceAll("[\\s\\u200B-\\u200D\\uFEFF]+", "");
        Matcher compact = KEY_PATTERN.matcher(collapsed);
        if (compact.find()) {
            return compact.group();
        }
        return null;
    }

    static VerificationResult verifyLicense(String rawInput, String displayDeviceCode) {
        return verifyLicense(rawInput, displayDeviceCode, DEFAULT_PUBLIC_KEYS);
    }

    static VerificationResult verifyLicense(
        String rawInput,
        String displayDeviceCode,
        Map<Integer, String> publicKeys
    ) {
        String canonicalDevice = canonicalizeDeviceCode(displayDeviceCode);
        if (canonicalDevice == null) {
            return VerificationResult.fail("DEVICE_INVALID", "设备码异常，请重启应用后重试");
        }
        String candidate = extractCandidateKey(rawInput);
        if (candidate == null) {
            return VerificationResult.fail("INVALID_FORMAT", "未识别到有效激活码，请检查是否完整复制");
        }
        byte[] decoded = base58Decode(candidate.substring(2));
        if (decoded == null || decoded.length != TOTAL_BIN_LEN) {
            return VerificationResult.fail("INVALID_FORMAT", "激活码格式有误或内容不完整");
        }
        int expectedCrc = crc16Ccitt(decoded, 0, PAYLOAD_LEN + SIG_LEN);
        int actualCrc = ((decoded[TOTAL_BIN_LEN - 2] & 0xFF) << 8) | (decoded[TOTAL_BIN_LEN - 1] & 0xFF);
        if (expectedCrc != actualCrc) {
            return VerificationResult.fail("CHECKSUM_MISMATCH", "激活码校验失败，请确认没有漏字或多粘贴字符");
        }

        byte[] payload = Arrays.copyOfRange(decoded, 0, PAYLOAD_LEN);
        byte[] rawSig = Arrays.copyOfRange(decoded, PAYLOAD_LEN, PAYLOAD_LEN + SIG_LEN);

        int version = payload[0] & 0xFF;
        if (version != FORMAT_VERSION) {
            return VerificationResult.fail("UNSUPPORTED_VERSION", "该激活码版本较新，请先升级应用到最新版本");
        }
        int keyId = payload[1] & 0xFF;
        String pubKeyHex = publicKeys == null ? null : publicKeys.get(keyId);
        if (pubKeyHex == null || pubKeyHex.isEmpty()) {
            return VerificationResult.fail("UNKNOWN_KEY", "无法识别该激活码密钥版本，请更新应用或联系管理员");
        }
        int flags = payload[2] & 0xFF;
        int cardType = payload[3] & 0xFF;
        if (cardType != CARD_TYPE_PERMANENT) {
            return VerificationResult.fail("UNSUPPORTED_CARD", "当前版本仅支持永久激活码");
        }
        int issueDay = ((payload[4] & 0xFF) << 8) | (payload[5] & 0xFF);
        int serial = ((payload[6] & 0xFF) << 8) | (payload[7] & 0xFF);
        int deviceTag = ((payload[8] & 0xFF) << 8) | (payload[9] & 0xFF);

        int expectedTag = computeDeviceTag(canonicalDevice);
        if (deviceTag != expectedTag) {
            return VerificationResult.fail("DEVICE_MISMATCH", "该激活码绑定的是其他手机，当前设备无法使用");
        }

        byte[] signingInput = buildSigningMessage(payload, canonicalDevice);
        if (!verifyEcdsaP256(pubKeyHex, signingInput, rawSig)) {
            return VerificationResult.fail("SIGNATURE_INVALID", "激活码验证失败，请确认激活码与本机设备码匹配");
        }

        boolean unlimited = (flags & FLAG_NO_ACTIVATION_DEADLINE) != 0;
        LicenseInfo info = new LicenseInfo(
            candidate,
            version,
            keyId,
            flags,
            cardType,
            issueDay,
            formatBeijingDate(issueDay),
            serial,
            unlimited
        );
        return VerificationResult.ok(info);
    }

    static byte[] buildSigningMessage(byte[] payload, String canonicalDeviceCode) {
        byte[] devBytes = canonicalDeviceCode.getBytes(StandardCharsets.UTF_8);
        byte[] message = new byte[SIGN_DOMAIN.length + payload.length + devBytes.length];
        System.arraycopy(SIGN_DOMAIN, 0, message, 0, SIGN_DOMAIN.length);
        System.arraycopy(payload, 0, message, SIGN_DOMAIN.length, payload.length);
        System.arraycopy(devBytes, 0, message, SIGN_DOMAIN.length + payload.length, devBytes.length);
        return message;
    }

    static int millisToBeijingDay(long utcMillis) {
        long delta = utcMillis - EPOCH_2025_UTC8_MS;
        return (int) Math.floorDiv(delta, MILLIS_PER_DAY);
    }

    static String formatBeijingDate(int dayIndex) {
        long millis = EPOCH_2025_UTC8_MS + dayIndex * MILLIS_PER_DAY + (MILLIS_PER_DAY / 2);
        Calendar cal = new GregorianCalendar(TimeZone.getTimeZone("GMT+8"), Locale.US);
        cal.setTimeInMillis(millis);
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        );
    }

    static boolean isWithinActivationWindow(int issueDay, int currentDay) {
        return currentDay >= issueDay - 1 && currentDay <= issueDay + 1;
    }

    static String base58Encode(byte[] input) {
        if (input == null || input.length == 0) {
            return "";
        }
        int zeros = 0;
        while (zeros < input.length && input[zeros] == 0) {
            zeros++;
        }
        BigInteger value = new BigInteger(1, input);
        BigInteger base = BigInteger.valueOf(58);
        StringBuilder sb = new StringBuilder(input.length * 2);
        while (value.signum() > 0) {
            BigInteger[] divRem = value.divideAndRemainder(base);
            sb.append(BASE58_ALPHABET.charAt(divRem[1].intValue()));
            value = divRem[0];
        }
        for (int i = 0; i < zeros; i++) {
            sb.append(BASE58_ALPHABET.charAt(0));
        }
        return sb.reverse().toString();
    }

    static byte[] base58Decode(String input) {
        if (input == null || input.isEmpty()) {
            return null;
        }
        int zeros = 0;
        while (zeros < input.length() && input.charAt(zeros) == BASE58_ALPHABET.charAt(0)) {
            zeros++;
        }
        BigInteger value = BigInteger.ZERO;
        BigInteger base = BigInteger.valueOf(58);
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            if (c >= BASE58_INDEX.length || BASE58_INDEX[c] < 0) {
                return null;
            }
            value = value.multiply(base).add(BigInteger.valueOf(BASE58_INDEX[c]));
        }
        byte[] raw = value.signum() == 0 ? new byte[0] : value.toByteArray();
        int start = raw.length > 0 && raw[0] == 0 ? 1 : 0;
        int rawLen = raw.length - start;
        byte[] out = new byte[zeros + rawLen];
        if (rawLen > 0) {
            System.arraycopy(raw, start, out, zeros, rawLen);
        }
        return out;
    }

    static int crc16Ccitt(byte[] data, int offset, int length) {
        int crc = 0xFFFF;
        for (int i = offset; i < offset + length; i++) {
            crc ^= (data[i] & 0xFF) << 8;
            for (int bit = 0; bit < 8; bit++) {
                if ((crc & 0x8000) != 0) {
                    crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
                } else {
                    crc = (crc << 1) & 0xFFFF;
                }
            }
        }
        return crc;
    }

    static byte[] rawRsToDer(byte[] rs) {
        if (rs == null || rs.length != SIG_LEN) {
            return null;
        }
        byte[] r = encodeDerUnsignedInt(rs, 0, 32);
        byte[] s = encodeDerUnsignedInt(rs, 32, 32);
        if (r == null || s == null) {
            return null;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(6 + r.length + s.length);
        out.write(0x30);
        out.write(2 + r.length + 2 + s.length);
        out.write(0x02);
        out.write(r.length);
        out.write(r, 0, r.length);
        out.write(0x02);
        out.write(s.length);
        out.write(s, 0, s.length);
        return out.toByteArray();
    }

    private static byte[] encodeDerUnsignedInt(byte[] src, int offset, int length) {
        int start = offset;
        int end = offset + length;
        while (start < end && src[start] == 0) {
            start++;
        }
        if (start == end) {
            return null;
        }
        boolean needsPad = (src[start] & 0x80) != 0;
        int len = (end - start) + (needsPad ? 1 : 0);
        byte[] out = new byte[len];
        System.arraycopy(src, start, out, needsPad ? 1 : 0, end - start);
        return out;
    }

    private static boolean verifyEcdsaP256(String spkiHex, byte[] message, byte[] rawRs) {
        try {
            byte[] derSig = rawRsToDer(rawRs);
            if (derSig == null) {
                return false;
            }
            byte[] keyBytes = hexToBytes(spkiHex);
            PublicKey publicKey = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(keyBytes));
            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(publicKey);
            verifier.update(message);
            return verifier.verify(derSig);
        } catch (Exception ignored) {
            return false;
        }
    }

    static byte[] hexToBytes(String hex) {
        int len = hex.length();
        byte[] data = new byte[len / 2];
        for (int i = 0; i < len; i += 2) {
            data[i / 2] = (byte) ((Character.digit(hex.charAt(i), 16) << 4)
                + Character.digit(hex.charAt(i + 1), 16));
        }
        return data;
    }

    static byte[] sha256(byte[] input) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(input);
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    static final class LicenseInfo {
        final String canonicalKey;
        final int version;
        final int keyId;
        final int flags;
        final int cardType;
        final int issueDay;
        final String issueDate;
        final int serial;
        final boolean unlimitedActivation;

        LicenseInfo(
            String canonicalKey,
            int version,
            int keyId,
            int flags,
            int cardType,
            int issueDay,
            String issueDate,
            int serial,
            boolean unlimitedActivation
        ) {
            this.canonicalKey = canonicalKey;
            this.version = version;
            this.keyId = keyId;
            this.flags = flags;
            this.cardType = cardType;
            this.issueDay = issueDay;
            this.issueDate = issueDate;
            this.serial = serial;
            this.unlimitedActivation = unlimitedActivation;
        }
    }

    static final class VerificationResult {
        final boolean valid;
        final String errorCode;
        final String message;
        final LicenseInfo info;

        private VerificationResult(boolean valid, String errorCode, String message, LicenseInfo info) {
            this.valid = valid;
            this.errorCode = errorCode;
            this.message = message;
            this.info = info;
        }

        static VerificationResult ok(LicenseInfo info) {
            return new VerificationResult(true, "", "OK", info);
        }

        static VerificationResult fail(String errorCode, String message) {
            return new VerificationResult(false, errorCode, message, null);
        }
    }
}
