package io.github.mkaaaaaay.mowbite;

import android.Manifest;
import android.app.Notification;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.text.format.DateFormat;
import android.text.format.DateUtils;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;

// The notification of an alarm's report (AlarmReports), in the mower's language: the first of an alarm rings, the next
// take its place quietly. On a lock screen that hides contents only the title
final class AlarmNotice {
    private static final String TAG = "alarm-report";
    // a notification's picture is never wider on the screen
    private static final int WIDE_PX = 1024;

    private AlarmNotice() {}

    private static Context in(Context c, Locale lang) {
        Configuration conf = new Configuration(c.getResources().getConfiguration());
        conf.setLocale(lang);
        return c.createConfigurationContext(conf);
    }

    private static String time(Context said, long t) {
        Date d = new Date(t * 1000);
        return DateUtils.isToday(t * 1000)
            ? DateFormat.getTimeFormat(said).format(d)
            : DateFormat.getMediumDateFormat(said).format(d) + ", " + DateFormat.getTimeFormat(said).format(d);
    }

    private static Bitmap decode(File f) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getPath(), o);
        if (o.outWidth <= 0) return null;
        o.inSampleSize = 1;
        while (o.outWidth / (o.inSampleSize * 2) >= WIDE_PX) o.inSampleSize *= 2;
        o.inJustDecodeBounds = false;
        return BitmapFactory.decodeFile(f.getPath(), o);
    }

    // false: nothing shown, Android doesn't let it
    static boolean show(Context c, String mower, JSONObject r, boolean first) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(c, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        PushNotifier.channels(c);
        Locale lang = "de".equals(r.optString("lang")) ? Locale.GERMAN : Locale.ENGLISH;
        Context said = in(c, lang);
        String name = r.optString("name");
        String title = name.isEmpty() ? said.getString(R.string.alarm_report) : said.getString(R.string.alarm_report_of, name);
        JSONObject at = r.optJSONObject("position");
        File file = AlarmReports.picture(c, mower);
        Bitmap picture = r.has("picture_t") ? decode(file) : null;
        if (at == null && picture == null) return false;
        String link = at == null ? null : AlarmRules.mapsLink(at.optDouble("lat"), at.optDouble("lon"));
        String exact = at == null ? null : AlarmRules.meters(at.optDouble("accuracy"), lang);
        String as = time(said, at == null ? r.optLong("picture_t") : at.optLong("t"));
        String text = at == null ? said.getString(R.string.alarm_picture, as) : said.getString(R.string.alarm_position, exact, as);

        int id = mower.hashCode();
        String api = r.optString("api");
        Intent open = new Intent(c, MainActivity.class)
            .setAction(c.getPackageName() + ".REPORT." + mower)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(PushNotifier.EXTRA_PATH, "/")
            .putExtra(PushNotifier.EXTRA_API, PushNotifier.trustedApi(api) ? api : "");
        Notification hidden = look(c, title).build();
        NotificationCompat.Builder b = look(c, title)
            .setContentText(text)
            .setContentIntent(activity(c, id, open))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_ERROR)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(hidden)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setSilent(!first)
            .setWhen(r.optLong("came"))
            .setShowWhen(true);
        if (picture != null)
            b.setLargeIcon(picture).setStyle(
                new NotificationCompat.BigPictureStyle().bigPicture(picture).bigLargeIcon((Bitmap) null).setSummaryText(text));
        if (link != null)
            b.addAction(0, said.getString(R.string.alarm_maps), activity(c, id + 1, new Intent(Intent.ACTION_VIEW, Uri.parse(link))));
        b.addAction(0, said.getString(R.string.alarm_share), activity(c, id + 2, share(c, said, name, link, exact, as, picture == null ? null : file)));
        NotificationManagerCompat.from(c).notify(TAG, id, b.build());
        return true;
    }

    private static NotificationCompat.Builder look(Context c, String title) {
        return new NotificationCompat.Builder(c, PushNotifier.PROBLEMS)
            .setSmallIcon(R.drawable.ic_stat_mowbite)
            .setColor(ContextCompat.getColor(c, R.color.push_accent))
            .setContentTitle(title);
    }

    private static PendingIntent activity(Context c, int id, Intent i) {
        return PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // the same words as from the page (src/lib/alarm.ts shareText), with the picture
    private static Intent share(Context c, Context said, String name, String link, String exact, String as, File picture) {
        Intent send = new Intent(Intent.ACTION_SEND).setType(picture == null ? "text/plain" : "image/jpeg");
        if (link != null)
            send.putExtra(
                Intent.EXTRA_TEXT,
                said.getString(R.string.alarm_share_text, name.isEmpty() ? said.getString(R.string.alarm_mower) : name, as, exact) + "\n" + link
            );
        if (picture != null) {
            Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", picture);
            send.putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(null, uri));
        }
        return Intent.createChooser(send, null);
    }

    static void cancel(Context c, String mower) {
        NotificationManagerCompat.from(c).cancel(TAG, mower.hashCode());
    }
}
