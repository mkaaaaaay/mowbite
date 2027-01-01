package io.github.mkaaaaaay.mowbite;

import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import org.junit.Test;

public class ManifestTest {

    // without it Android turns AlarmPictureJob down, neither the compiler nor lint says so
    @Test
    public void jobsMayWaitForTheNetwork() throws IOException {
        String manifest = new String(Files.readAllBytes(Paths.get("src/main/AndroidManifest.xml")), StandardCharsets.UTF_8);
        assertTrue(manifest.contains("\"android.permission.ACCESS_NETWORK_STATE\""));
    }
}
