package io.github.mkaaaaaay.mowbite;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Locale;

// What doesn't need Android about the reports of an alarm (AlarmReports)
final class AlarmRules {
    private static final long SAME_MS = 3_600_000;

    private AlarmRules() {}

    // whether a report is of the alarm of the one before (since in unix s, null without a safe clock on the mower: then one
    // within an hour is, came and now in ms)
    static boolean same(Long before, long came, Long alarm, long now) {
        if (before != null && alarm != null) return before.equals(alarm);
        return now - came >= 0 && now - came <= SAME_MS;
    }

    // how exact, as the page writes it (src/lib/alarm.ts wholeMeters): no tenths from 10 m on
    static String meters(double m, Locale lang) {
        if (m >= 10) return String.valueOf(Math.round(m));
        String s = BigDecimal.valueOf(Math.max(0.1, m)).setScale(1, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
        return Locale.GERMAN.getLanguage().equals(lang.getLanguage()) ? s.replace('.', ',') : s;
    }

    // src/lib/alarm.ts mapsLink
    static String mapsLink(double lat, double lon) {
        return String.format(Locale.ROOT, "https://www.google.com/maps/search/?api=1&query=%.6f,%.6f", lat, lon);
    }
}
