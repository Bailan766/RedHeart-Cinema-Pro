package com.redheart.cinemapro;

import static org.junit.Assert.*;
import org.junit.Test;
import java.util.Base64;

public final class CurrentSourceCodecTest {
    private static final String KEY = "0123456789abcdef";
    private static final String IV = "abcdef0123456789";

    @Test public void matchesIndependentCipherAndSignatureVector() throws Exception {
        assertEquals("TT8ZX/D1KMJ8D6rqhSRhRw==", Base64.getEncoder().encodeToString(CurrentSourceCodec.encrypt("{\"page\":2}", KEY, IV)));
        assertEquals("6238e5add9a9a2d906e593afe9a7a109", CurrentSourceCodec.sign("test+data/==", 1700000000L, KEY));
    }

    @Test public void decodesUnicodeAndFullBlockPadding() throws Exception {
        for (String text : new String[] { "", "1234567890123456", "{\"value\":\"中文\"}" }) {
            assertEquals(text, CurrentSourceCodec.decrypt(CurrentSourceCodec.encrypt(text, KEY, IV), KEY, IV));
        }
    }

    @Test public void rejectsDamagedCiphertext() throws Exception {
        byte[] encrypted = CurrentSourceCodec.encrypt("{\"page\":2}", KEY, IV);
        try { CurrentSourceCodec.decrypt(java.util.Arrays.copyOf(encrypted, encrypted.length - 1), KEY, IV); fail("Truncated ciphertext accepted"); }
        catch (javax.crypto.IllegalBlockSizeException expected) { }
    }
}
