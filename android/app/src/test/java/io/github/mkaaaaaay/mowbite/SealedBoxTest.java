package io.github.mkaaaaaay.mowbite;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertNull;

import java.util.Arrays;
import javax.crypto.spec.SecretKeySpec;
import org.junit.Test;

public class SealedBoxTest {

    // test case 15 of the GCM specification, MowBite OS checks its side with the same one
    private static final byte[] KEY = hex("feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308");
    private static final byte[] BOX = hex(
        "cafebabefacedbaddecaf888" +
        "522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa" +
        "8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662898015ad" +
        "b094dac5d93471bdec1a502270e3cc6c"
    );
    private static final byte[] TEXT = hex(
        "d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72" +
        "1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b391aafd255"
    );

    private static byte[] hex(String digits) {
        byte[] b = new byte[digits.length() / 2];
        for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(digits.substring(2 * i, 2 * i + 2), 16);
        return b;
    }

    private static byte[] open(byte[] key, byte[] box) {
        return SealedBox.open(new SecretKeySpec(key, "AES"), box);
    }

    @Test
    public void opensWhatTheMowerSealed() {
        assertArrayEquals(TEXT, open(KEY, BOX));
    }

    @Test
    public void staysShutWithAnotherKeyOrOnceChanged() {
        byte[] other = KEY.clone();
        other[0] ^= 1;
        assertNull(open(other, BOX));
        for (int at : new int[] {0, 12, BOX.length - 1}) {
            byte[] changed = BOX.clone();
            changed[at] ^= 1;
            assertNull(open(KEY, changed));
        }
        assertNull(open(KEY, Arrays.copyOf(BOX, 27)));
        assertNull(open(KEY, new byte[0]));
    }
}
