package com.redheart.cinemapro;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Encoding verified against the original client's POST requests and live responses. */
final class CurrentSourceCodec {
    static byte[] encrypt(String json, String key, String iv) throws Exception {
        return crypt(Cipher.ENCRYPT_MODE, json.getBytes(StandardCharsets.UTF_8), key, iv);
    }

    static String decrypt(byte[] encrypted, String key, String iv) throws Exception {
        return new String(decryptBytes(encrypted, key, iv), StandardCharsets.UTF_8);
    }

    static byte[] decryptBytes(byte[] encrypted, String key, String iv) throws Exception {
        return crypt(Cipher.DECRYPT_MODE, encrypted, key, iv);
    }

    private static byte[] crypt(int mode, byte[] input, String key, String iv) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(mode, new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "AES"),
            new IvParameterSpec(iv.getBytes(StandardCharsets.UTF_8)));
        return cipher.doFinal(input);
    }

    static String sign(String encoded, long timestamp, String key) throws Exception {
        String canonical = "_ver=v2&client=android&data=" + encoded + "&timestamp=" + timestamp + key;
        return digest("MD5", digest("SHA-256", canonical));
    }

    private static String digest(String algorithm, String value) throws Exception {
        byte[] bytes = MessageDigest.getInstance(algorithm).digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) hex.append(Character.forDigit((b >>> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        return hex.toString();
    }
}
