package com.redheart.cinemapro;

import org.junit.Test;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.Collections;
import java.util.Locale;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

public final class LicenseCodecTest {

    @Test
    public void deriveDeviceCodeIsStableAndHasValidChecksum() {
        String code1 = LicenseCodec.deriveDeviceCode("com.redheart.cinemapro", "a1b2c3d4e5f60718");
        String code2 = LicenseCodec.deriveDeviceCode("com.redheart.cinemapro", "a1b2c3d4e5f60718");
        String other = LicenseCodec.deriveDeviceCode("com.redheart.cinemapro", "ffffffffffffffff");
        assertEquals(code1, code2);
        assertTrue(code1.matches("RH-[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}"));
        assertTrue(LicenseCodec.isValidDeviceCodeChecksum(code1));
        assertFalse(code1.equals(other));

        char flipped = code1.charAt(code1.length() - 1) == '2' ? '3' : '2';
        String corrupted = code1.substring(0, code1.length() - 1) + flipped;
        assertFalse(LicenseCodec.isValidDeviceCodeChecksum(corrupted));
    }

    @Test
    public void signVerifyAndExtractFromChatMessage() throws Exception {
        KeyPairGenerator gen = KeyPairGenerator.getInstance("EC");
        gen.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = gen.generateKeyPair();
        String spkiHex = toHex(pair.getPublic().getEncoded());
        Map<Integer, String> pubMap = Collections.singletonMap(1, spkiHex);

        String device = LicenseCodec.deriveDeviceCode("com.redheart.cinemapro", "deadbeef12345678");
        String otherDevice = LicenseCodec.deriveDeviceCode("com.redheart.cinemapro", "1122334455667788");

        String key = issueTestKey(pair, device, 696, 7, LicenseCodec.FLAG_NO_ACTIVATION_DEADLINE);

        String chatMsg = "你的红心永久激活码：\n" + key + "\n打开 App 点击粘贴并激活即可！";
        LicenseCodec.VerificationResult ok = LicenseCodec.verifyLicense(chatMsg, device, pubMap);
        assertTrue(ok.message, ok.valid);
        assertNotNull(ok.info);
        assertEquals("2026-11-28", ok.info.issueDate);
        assertEquals(7, ok.info.serial);
        assertTrue(ok.info.unlimitedActivation);

        LicenseCodec.VerificationResult wrongDevice = LicenseCodec.verifyLicense(key, otherDevice, pubMap);
        assertFalse(wrongDevice.valid);
        assertEquals("DEVICE_MISMATCH", wrongDevice.errorCode);

        char badChar = key.charAt(10) == 'A' ? 'B' : 'A';
        String tampered = key.substring(0, 10) + badChar + key.substring(11);
        LicenseCodec.VerificationResult crcFail = LicenseCodec.verifyLicense(tampered, device, pubMap);
        assertFalse(crcFail.valid);
    }

    @Test
    public void verifiesRealOfflineKeygenVectorsAgainstProductionPublicKey() {
        String device = LicenseCodec.deriveDeviceCode("com.redheart.cinemapro", "a1b2c3d4e5f60718");
        assertEquals("RH-WDDMN-D2QMB", device);

        String unlimitedKey = "RH6dCGfUPKrAa4CzgTSPb8EA62KsXDrrsYUUMwSgwcifFX7xpFDf8cgz8CdRrcjNyVo9FuJiHSgN3dqotnTcihrgBYPpjvXABwJCk3iST";
        LicenseCodec.VerificationResult r1 = LicenseCodec.verifyLicense("你的永久激活码：" + unlimitedKey + " 复制粘贴即可", device);
        assertTrue(r1.message, r1.valid);
        assertNotNull(r1.info);
        assertEquals("2026-11-28", r1.info.issueDate);
        assertEquals(1, r1.info.serial);
        assertTrue(r1.info.unlimitedActivation);

        String window48Key = "RH6dByz9KPVcZzvCr1FAURZfpn7ngDy1pGMAkKEcPvrk3qzKgmuj6vrEp2fGnVrpqn5DfvgJBFndJnQdw5do6oSMX6kVDx6XgB5W2r6uM";
        LicenseCodec.VerificationResult r2 = LicenseCodec.verifyLicense(window48Key, device);
        assertTrue(r2.message, r2.valid);
        assertNotNull(r2.info);
        assertEquals("2026-11-28", r2.info.issueDate);
        assertEquals(2, r2.info.serial);
        assertFalse(r2.info.unlimitedActivation);
    }

    @Test
    public void beijingDateAndWindowMathAreAccurate() {
        assertEquals("2025-01-01", LicenseCodec.formatBeijingDate(0));
        assertEquals("2026-11-28", LicenseCodec.formatBeijingDate(696));
        assertEquals(696, LicenseCodec.millisToBeijingDay(LicenseCodec.EPOCH_2025_UTC8_MS + 696L * LicenseCodec.MILLIS_PER_DAY + 3600_000L));
        assertTrue(LicenseCodec.isWithinActivationWindow(696, 696));
        assertTrue(LicenseCodec.isWithinActivationWindow(696, 697));
        assertFalse(LicenseCodec.isWithinActivationWindow(696, 698));
        assertFalse(LicenseCodec.isWithinActivationWindow(696, 694));
    }

    private static String issueTestKey(KeyPair pair, String displayDevice, int issueDay, int serial, int flags) throws Exception {
        String canonical = LicenseCodec.canonicalizeDeviceCode(displayDevice);
        int tag = LicenseCodec.computeDeviceTag(canonical);
        byte[] payload = new byte[] {
            (byte) LicenseCodec.FORMAT_VERSION,
            (byte) LicenseCodec.KEY_ID_DEFAULT,
            (byte) flags,
            (byte) LicenseCodec.CARD_TYPE_PERMANENT,
            (byte) ((issueDay >>> 8) & 0xFF),
            (byte) (issueDay & 0xFF),
            (byte) ((serial >>> 8) & 0xFF),
            (byte) (serial & 0xFF),
            (byte) ((tag >>> 8) & 0xFF),
            (byte) (tag & 0xFF)
        };
        Signature signer = Signature.getInstance("SHA256withECDSA");
        signer.initSign(pair.getPrivate());
        signer.update(LicenseCodec.buildSigningMessage(payload, canonical));
        byte[] rawSig = derToRawRs(signer.sign());

        byte[] full = new byte[76];
        System.arraycopy(payload, 0, full, 0, 10);
        System.arraycopy(rawSig, 0, full, 10, 64);
        int crc = LicenseCodec.crc16Ccitt(full, 0, 74);
        full[74] = (byte) ((crc >>> 8) & 0xFF);
        full[75] = (byte) (crc & 0xFF);
        return "RH" + LicenseCodec.base58Encode(full);
    }

    private static byte[] derToRawRs(byte[] der) {
        int idx = 2;
        if (der[1] < 0) idx += (der[1] & 0x7F);
        assertEquals(0x02, der[idx++]);
        int rLen = der[idx++] & 0xFF;
        byte[] r = slice32(der, idx, rLen);
        idx += rLen;
        assertEquals(0x02, der[idx++]);
        int sLen = der[idx++] & 0xFF;
        byte[] s = slice32(der, idx, sLen);
        byte[] out = new byte[64];
        System.arraycopy(r, 0, out, 0, 32);
        System.arraycopy(s, 0, out, 32, 32);
        return out;
    }

    private static byte[] slice32(byte[] src, int offset, int len) {
        byte[] out = new byte[32];
        int copyOffset = offset;
        int copyLen = len;
        while (copyLen > 32 && src[copyOffset] == 0) {
            copyOffset++;
            copyLen--;
        }
        System.arraycopy(src, copyOffset, out, 32 - copyLen, copyLen);
        return out;
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xFF));
        }
        return sb.toString();
    }
}
