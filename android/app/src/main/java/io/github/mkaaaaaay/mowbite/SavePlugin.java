package io.github.mkaaaaaay.mowbite;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

// A file the page wrote to the cache's shared folder (src/lib/saveFile.ts) goes where the user says in the system's
// save dialog. No storage permission: the dialog hands out the one document it made
@CapacitorPlugin(name = "MowbiteSave")
public class SavePlugin extends Plugin {

    private static final String SHARED = "shared";

    // only a file that lies in the shared folder itself, whatever the name says
    private File source(String name) {
        if (name == null || name.isEmpty()) return null;
        File dir = new File(getContext().getCacheDir(), SHARED);
        File file = new File(dir, name);
        try {
            return dir.getCanonicalFile().equals(file.getCanonicalFile().getParentFile()) && file.isFile() ? file : null;
        } catch (IOException e) {
            return null;
        }
    }

    @PluginMethod
    public void save(PluginCall call) {
        String name = call.getString("name");
        if (source(name) == null) {
            call.reject("no such file");
            return;
        }
        Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type", "application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(call, pick, "picked");
        } catch (ActivityNotFoundException e) {
            call.reject("this device has no save dialog");
        }
    }

    // saved: false when the dialog was left without a place
    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        Uri to = result.getResultCode() == Activity.RESULT_OK && data != null ? data.getData() : null;
        if (to == null) {
            done(call, false);
            return;
        }
        File from = source(call.getString("name"));
        if (from == null) {
            call.reject("no such file");
            return;
        }
        getBridge().execute(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            try (InputStream in = new FileInputStream(from); OutputStream out = resolver.openOutputStream(to, "wt")) {
                if (out == null) throw new IOException("can't write there");
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            } catch (IOException | RuntimeException e) {
                // half a file helps nobody
                try {
                    DocumentsContract.deleteDocument(resolver, to);
                } catch (Exception ignored) {}
                call.reject(e.getMessage() != null ? e.getMessage() : e.toString());
                return;
            }
            done(call, true);
        });
    }

    private static void done(PluginCall call, boolean saved) {
        JSObject r = new JSObject();
        r.put("saved", saved);
        call.resolve(r);
    }
}
