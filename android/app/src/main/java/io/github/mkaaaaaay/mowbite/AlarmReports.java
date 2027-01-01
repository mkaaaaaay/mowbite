package io.github.mkaaaaaay.mowbite;

import android.content.Context;
import android.util.AtomicFile;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

// The last report of an alarm of each mower with a key on this phone (AlarmKeys): where it was, as of when, and the
// picture once it's loaded (AlarmPictureJob). One per mower, by the key that opened it, out of the phone's backup
// (data_extraction_rules.xml)
final class AlarmReports {
    private static final int VERSION = 1;
    static final String DIR = "alarm-reports";
    // where the share sheet may read from (file_paths.xml)
    static final String PICTURES = DIR + "/pictures";
    // an answer of the mower from before the report doesn't end its alarm
    private static final long JUST_CAME_MS = 10_000;

    private AlarmReports() {}

    private static AtomicFile file(Context c, String mower) {
        return new AtomicFile(new File(new File(c.getFilesDir(), DIR), mower + ".json"));
    }

    static File picture(Context c, String mower) {
        return new File(new File(c.getFilesDir(), PICTURES), mower + ".jpg");
    }

    // what's kept of this mower: alarm, t, state, name, api, lang, position, came (ms, this phone's clock), rang, todo (the
    // picture to load) and picture_t, or ended with alarm alone. null without any
    static synchronized JSONObject read(Context c, String mower) {
        try {
            return new JSONObject(new String(file(c, mower).readFully(), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    private static void write(Context c, String mower, JSONObject r) throws IOException {
        new File(c.getFilesDir(), PICTURES).mkdirs();
        AtomicFile f = file(c, mower);
        FileOutputStream out = f.startWrite();
        try {
            out.write(r.toString().getBytes(StandardCharsets.UTF_8));
            f.finishWrite(out);
        } catch (IOException e) {
            f.failWrite(out);
            throw e;
        }
    }

    // {"kind": "alarm_report", "v": 1, "box": ...}: one that no key opens or of a later version is left alone
    static synchronized void take(Context c, JSONObject push) {
        if (push.optInt("v") != VERSION) return;
        try {
            AlarmKeys.Opened box = AlarmKeys.open(Base64.decode(push.optString("box"), Base64.DEFAULT));
            if (box == null) return;
            JSONObject r = new JSONObject(new String(box.text, StandardCharsets.UTF_8));
            JSONObject before = read(c, box.mower);
            Long alarm = r.isNull("alarm") ? null : (Long) r.getLong("alarm");
            long now = System.currentTimeMillis();
            boolean same = before != null && AlarmRules.same(
                before.isNull("alarm") ? null : (Long) before.getLong("alarm"), before.optLong("came"), alarm, now);
            if (same && before.optBoolean("ended")) {
                // over already, known for sure by its since alone
                if (alarm != null && !before.isNull("alarm")) return;
                same = false;
            }
            // older than the one here
            if (same && r.optLong("t") < before.optLong("t")) return;
            JSONObject kept = new JSONObject()
                .put("alarm", alarm == null ? JSONObject.NULL : alarm)
                .put("t", r.optLong("t"))
                .put("state", r.optString("state"))
                .put("came", now)
                .put("name", r.optString("name"))
                .put("api", r.optString("api"))
                .put("lang", r.optString("lang"))
                .put("rang", same && before.optBoolean("rang"));
            JSONObject position = r.optJSONObject("position");
            if (position == null && same) position = before.optJSONObject("position");
            if (position != null) kept.put("position", position);
            // the picture before stays until the next one is there
            if (same && before.has("picture_t")) kept.put("picture_t", before.getLong("picture_t"));
            else picture(c, box.mower).delete();
            JSONObject todo = r.optJSONObject("picture");
            if (todo != null) kept.put("todo", todo.put("t", r.optLong("t")));
            else if (same && before.has("todo")) kept.put("todo", before.getJSONObject("todo"));
            write(c, box.mower, kept);
            // one without a position says nothing before its picture is there
            if (position != null || kept.has("picture_t")) show(c, box.mower, kept);
            if (todo != null) AlarmPictureJob.start(c, box.mower);
        } catch (JSONException | IOException | IllegalArgumentException e) {
            // not one of the mower's
        }
    }

    // the picture todo names, as long as the report still waits for it
    static synchronized void loaded(Context c, String mower, JSONObject todo, byte[] jpeg) throws IOException {
        JSONObject r = read(c, mower);
        if (r == null || !wants(r, todo)) return;
        // whole or not at all: the share sheet may be reading the one before
        File to = picture(c, mower);
        File part = new File(to.getPath() + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) {
            out.write(jpeg);
        }
        if (!part.renameTo(to)) throw new IOException("can't keep the picture");
        try {
            r.put("picture_t", todo.optLong("t")).remove("todo");
            write(c, mower, r);
            show(c, mower, r);
        } catch (JSONException e) {
            // (every number here fits into JSON)
        }
    }

    // given up on: gone from the server, or not one that opens
    static synchronized void lost(Context c, String mower, JSONObject todo) {
        JSONObject r = read(c, mower);
        if (r == null || !wants(r, todo)) return;
        r.remove("todo");
        try {
            write(c, mower, r);
        } catch (IOException e) {
            // asked for again with the next report
        }
    }

    private static boolean wants(JSONObject r, JSONObject todo) {
        JSONObject now = r.optJSONObject("todo");
        return now != null && now.optString("url").equals(todo.optString("url"));
    }

    private static void show(Context c, String mower, JSONObject r) throws JSONException, IOException {
        boolean shown = AlarmNotice.show(c, mower, r, !r.optBoolean("rang"));
        if (!shown || r.optBoolean("rang")) return;
        write(c, mower, r.put("rang", true));
    }

    // the mower answers and has no alarm: what still comes of this one is late
    static synchronized void over(Context c, String mower) {
        JSONObject r = read(c, mower);
        if (r == null || r.optBoolean("ended") || System.currentTimeMillis() - r.optLong("came") < JUST_CAME_MS) return;
        AlarmNotice.cancel(c, mower);
        picture(c, mower).delete();
        try {
            write(c, mower, new JSONObject().put("ended", true).put("alarm", r.opt("alarm")).put("came", r.optLong("came")));
        } catch (JSONException | IOException e) {
            file(c, mower).delete();
        }
    }

    // the message that the alarm is cleared, from the mower at api. anyone with the push address can send one, so a later
    // report of the same alarm still counts
    static synchronized void cleared(Context c, String api) {
        File[] all = new File(c.getFilesDir(), DIR).listFiles((d, name) -> name.endsWith(".json"));
        if (all == null || api.isEmpty()) return;
        for (File f : all) {
            String mower = f.getName().substring(0, f.getName().length() - ".json".length());
            JSONObject r = read(c, mower);
            if (r != null && api.equals(r.optString("api"))) forget(c, mower);
        }
    }

    static synchronized void forget(Context c, String mower) {
        AlarmNotice.cancel(c, mower);
        picture(c, mower).delete();
        file(c, mower).delete();
    }
}
