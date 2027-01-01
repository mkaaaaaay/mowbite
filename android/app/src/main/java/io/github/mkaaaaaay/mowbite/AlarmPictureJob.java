package io.github.mkaaaaaay.mowbite;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.os.PersistableBundle;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import javax.crypto.spec.SecretKeySpec;
import org.json.JSONObject;

// Loads the picture a report of an alarm names (AlarmReports), sealed with a key of its own, and has it shown. The server
// keeps it for a few hours: tried again for as long
public class AlarmPictureJob extends JobService {
    private static final String MOWER = "mower";
    // a job of its own per mower, away from other ids
    private static final int ID = 0x41000000;
    private static final int MAX_BYTES = 4 << 20;
    private static final int TIMEOUT_MS = 20_000;
    private static final long RETRY_MS = 30_000;
    private static final long KEPT_S = 3 * 3600;

    static void start(Context c, String mower) {
        PersistableBundle extras = new PersistableBundle();
        extras.putString(MOWER, mower);
        JobInfo.Builder job = new JobInfo.Builder(ID | (mower.hashCode() & 0xffffff), new ComponentName(c, AlarmPictureJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setBackoffCriteria(RETRY_MS, JobInfo.BACKOFF_POLICY_LINEAR)
            .setExtras(extras);
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        // (Android 12: at once also in the background, turned down once the app used up its time for that)
        if (Build.VERSION.SDK_INT >= 31 && jobs.schedule(job.setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS) return;
        if (Build.VERSION.SDK_INT >= 31) job.setExpedited(false);
        jobs.schedule(job.build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        String mower = params.getExtras().getString(MOWER);
        JSONObject report = mower == null ? null : AlarmReports.read(this, mower);
        JSONObject todo = report == null ? null : report.optJSONObject("todo");
        if (todo == null) return false;
        new Thread(() -> {
            boolean again = false;
            try {
                byte[] jpeg = open(load(todo), todo);
                if (jpeg == null) AlarmReports.lost(this, mower, todo);
                else AlarmReports.loaded(this, mower, todo, jpeg);
            } catch (IOException e) {
                again = System.currentTimeMillis() / 1000 - report.optLong("came") / 1000 < KEPT_S;
                if (!again) AlarmReports.lost(this, mower, todo);
            }
            jobFinished(params, again);
        }).start();
        return true;
    }

    // out of time or the network gone: once more
    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    // null: not there any more or too large. an error worth another try as an exception
    private static byte[] load(JSONObject todo) throws IOException {
        URL url = new URL(todo.optString("url"));
        if (!"https".equals(url.getProtocol()) && !"http".equals(url.getProtocol())) return null;
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(TIMEOUT_MS);
        c.setReadTimeout(TIMEOUT_MS);
        try {
            int code = c.getResponseCode();
            if (code >= 400 && code < 500 && code != 408 && code != 429) return null;
            if (code != 200) throw new IOException("http " + code);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream all = new ByteArrayOutputStream();
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) > 0; ) {
                    if (all.size() + n > MAX_BYTES) return null;
                    all.write(buffer, 0, n);
                }
                return all.toByteArray();
            }
        } finally {
            c.disconnect();
        }
    }

    // null with another key, and for anything but a jpeg
    private static byte[] open(byte[] box, JSONObject todo) {
        try {
            byte[] key = Base64.decode(todo.optString("key"), Base64.DEFAULT);
            byte[] jpeg = box == null ? null : SealedBox.open(new SecretKeySpec(key, "AES"), box);
            return jpeg != null && jpeg.length > 2 && (jpeg[0] & 0xff) == 0xff && (jpeg[1] & 0xff) == 0xd8 ? jpeg : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
