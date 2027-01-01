package io.github.mkaaaaaay.mowbite;

import android.security.keystore.KeyProperties;
import android.security.keystore.KeyProtection;
import android.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Key;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import javax.crypto.spec.SecretKeySpec;

// The keys the mowers seal the reports of an alarm with, one per mower, in Android's keystore: there they only open boxes
// and never come out again. They work with the phone locked, a report comes at any time
final class AlarmKeys {
    private static final String STORE = "AndroidKeyStore";
    private static final String PREFIX = "alarm-report.";
    private static final int KEY_BYTES = 32;
    // a mower whose answer got lost has one of the last of them
    private static final int PER_MOWER = 4;

    private AlarmKeys() {}

    private static KeyStore store() throws GeneralSecurityException, IOException {
        KeyStore s = KeyStore.getInstance(STORE);
        s.load(null);
        return s;
    }

    // the mower's address as the app calls it, hashed: a name for the keystore
    static String hash(String mower) throws GeneralSecurityException {
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(mower.getBytes(StandardCharsets.UTF_8));
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 8; i++) s.append(String.format("%02x", hash[i]));
        return s.toString();
    }

    private static String prefix(String mower) throws GeneralSecurityException {
        return PREFIX + hash(mower) + ".";
    }

    // what a key opened, and the mower it's for (hash)
    static final class Opened {
        final String mower;
        final byte[] text;

        private Opened(String id, byte[] text) {
            this.mower = id.substring(PREFIX.length(), id.lastIndexOf('.'));
            this.text = text;
        }
    }

    // oldest first, their ids end with the time they were made
    private static List<String> ids(KeyStore s, String prefix) throws GeneralSecurityException {
        List<String> ids = new ArrayList<>();
        for (String id : Collections.list(s.aliases())) if (id.startsWith(prefix)) ids.add(id);
        Collections.sort(ids);
        return ids;
    }

    // id and key in base64, for notify.push_add alone
    static synchronized String[] create(String mower) throws GeneralSecurityException, IOException {
        KeyStore s = store();
        String prefix = prefix(mower);
        List<String> before = ids(s, prefix);
        for (int i = 0; i <= before.size() - PER_MOWER; i++) s.deleteEntry(before.get(i));
        byte[] key = new byte[KEY_BYTES];
        new SecureRandom().nextBytes(key);
        String id = prefix + String.format("%016x", System.currentTimeMillis());
        try {
            s.setEntry(
                id,
                new KeyStore.SecretKeyEntry(new SecretKeySpec(key, KeyProperties.KEY_ALGORITHM_AES)),
                new KeyProtection.Builder(KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            );
            return new String[] {id, Base64.encodeToString(key, Base64.NO_WRAP)};
        } finally {
            Arrays.fill(key, (byte) 0);
        }
    }

    // the mower has this one, those before it are done
    static synchronized void taken(String mower, String id) throws GeneralSecurityException, IOException {
        KeyStore s = store();
        if (!s.containsAlias(id)) return;
        for (String other : ids(s, prefix(mower))) if (other.compareTo(id) < 0) s.deleteEntry(other);
    }

    static synchronized boolean any(String mower) throws GeneralSecurityException, IOException {
        return !ids(store(), prefix(mower)).isEmpty();
    }

    static synchronized void forget(String mower) throws GeneralSecurityException, IOException {
        KeyStore s = store();
        for (String id : ids(s, prefix(mower))) s.deleteEntry(id);
    }

    // a box doesn't say whose it is: the key that opens it does. null when none of them is right
    static synchronized Opened open(byte[] box) {
        try {
            KeyStore s = store();
            for (String id : ids(s, PREFIX)) {
                Key key = s.getKey(id, null);
                byte[] text = key == null ? null : SealedBox.open(key, box);
                if (text != null) return new Opened(id, text);
            }
        } catch (GeneralSecurityException | IOException e) {
            // without the keystore there's nothing to open it with
        }
        return null;
    }
}
