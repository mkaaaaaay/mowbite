package io.github.mkaaaaaay.mowbite;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.Locale;
import org.junit.Test;

public class AlarmRulesTest {
    private static final long HOUR = 3_600_000;

    @Test
    public void theSinceOfAnAlarmTellsItFromTheNext() {
        assertTrue(AlarmRules.same(100L, 0, 100L, 5 * HOUR));
        assertFalse(AlarmRules.same(100L, 0, 200L, 1));
    }

    @Test
    public void withoutASafeClockOneWithinAnHourIsTheSame() {
        assertTrue(AlarmRules.same(null, 0, null, HOUR));
        assertTrue(AlarmRules.same(null, 0, 200L, HOUR));
        assertFalse(AlarmRules.same(null, 0, null, HOUR + 1));
        assertFalse(AlarmRules.same(100L, HOUR, null, 0));
    }

    @Test
    public void saysHowExactAsThePageDoes() {
        assertEquals("6,4", AlarmRules.meters(6.4, Locale.GERMAN));
        assertEquals("6.4", AlarmRules.meters(6.4, Locale.ENGLISH));
        assertEquals("0.1", AlarmRules.meters(0.014, Locale.ENGLISH));
        assertEquals("2", AlarmRules.meters(2.0, Locale.ENGLISH));
        assertEquals("13", AlarmRules.meters(12.6, Locale.GERMAN));
    }

    @Test
    public void linksToThePlaceWithAPointInAnyLanguage() {
        Locale before = Locale.getDefault();
        try {
            Locale.setDefault(Locale.GERMANY);
            assertEquals("https://www.google.com/maps/search/?api=1&query=52.520000,13.405000", AlarmRules.mapsLink(52.52, 13.405));
        } finally {
            Locale.setDefault(before);
        }
    }
}
