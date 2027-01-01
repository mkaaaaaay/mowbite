package io.github.mkaaaaaay.mowbite;

import java.security.GeneralSecurityException;
import java.security.Key;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;

// What the mower seals for this phone alone (notify.push_add with a key): 12 bytes nonce, the content in AES-256-GCM, its
// tag of 16 bytes at the end
final class SealedBox {
    private static final int NONCE_BYTES = 12;
    private static final int TAG_BYTES = 16;

    private SealedBox() {}

    // null with another key and for a box changed on its way
    static byte[] open(Key key, byte[] box) {
        if (box.length < NONCE_BYTES + TAG_BYTES) return null;
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BYTES * 8, box, 0, NONCE_BYTES));
            return c.doFinal(box, NONCE_BYTES, box.length - NONCE_BYTES);
        } catch (GeneralSecurityException | RuntimeException e) {
            return null;
        }
    }
}
