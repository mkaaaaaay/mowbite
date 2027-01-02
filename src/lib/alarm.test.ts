import {describe, expect, it} from 'vitest';
import {alarmStands, alarmSummary, awayText, codeFits, duringSummary, pausedUntil, reportSummary, shareText, wholeMeters, withOwn, type Alarm, type AlarmSettings, type CodeButton} from './alarm';
import api from './os-api.schema.json';

const SET: AlarmSettings = {
  ...{enabled: true, dock: true, dock_lift: true, garden: true, garden_minutes: 5, distance: 2, pause_minutes: 60, siren: false, siren_seconds: 60},
  hours: {mode: 'always', from: '22:00', to: '07:00'},
  ...{siren_from: 'taken', light: true, light_from: 'taken', light_seconds: 600, photos: false, photos_from: 'moved', photos_seconds: 5},
  ...{report_position: true, report_photos: false, report_minutes: 5, mobile: true},
};
const QUIET: Alarm = {state: 'none', since: null, position: null, watch: 'dock', paused_until: null};

describe('the settings of the alarm', () => {
  it('has every one the mower has', () => {
    const {properties} = (api as unknown as {$defs: Record<string, {properties: Record<string, unknown>}>}).$defs['alarm.settings.set.params'];
    expect(Object.keys(SET).sort()).toEqual(Object.keys(properties).filter((k) => k !== 'client').sort());
  });

  it('takes a code as the mower does: 4 to 10 buttons, power at most three times', () => {
    const code = (s: string) => [...s].map((c): CodeButton => (c === 'h' ? 'home' : c === 's' ? 'start' : 'power'));
    expect(['hshs', 'phpsps', 'hhhhhhhhhh'].map((s) => codeFits(code(s)))).toEqual([true, true, true]);
    expect(['', 'hsh', 'hhhhhhhhhhh', 'pppph'].map((s) => codeFits(code(s)))).toEqual([false, false, false, false]);
  });

  it('says how it stands, an alarm before a pause, off before both', () => {
    const now = 1000_000;
    expect(alarmStands(SET, QUIET, now)).toBe('dock');
    expect(alarmStands(SET, {...QUIET, watch: 'garden'}, now)).toBe('garden');
    expect(alarmStands(SET, {...QUIET, watch: 'none'}, now)).toBe('none');
    expect(alarmStands(SET, {...QUIET, watch: 'none', paused_until: 1001}, now)).toBe('paused');
    expect(alarmStands(SET, {...QUIET, paused_until: 999}, now)).toBe('dock');
    expect(alarmStands(SET, {...QUIET, state: 'taken', paused_until: 1001}, now)).toBe('taken');
    expect(alarmStands({...SET, enabled: false}, QUIET, now)).toBe('off');
    expect(alarmStands(SET, null, now)).toBe('unknown');
    expect(pausedUntil(null, now)).toBeNull();
  });

  it('keeps a value set elsewhere in its place', () => {
    expect(withOwn([1, 2, 5], 3)).toEqual([1, 2, 3, 5]);
    expect(withOwn([1, 2, 5], 5)).toEqual([1, 2, 5]);
  });

  it('sums up what is set', () => {
    expect(alarmSummary(SET, true)).toBe('5 min · 2 m · always');
    const before156 = {...SET, light: undefined};
    expect(alarmSummary(before156, true)).toBe('5 min · 2 m · always · no siren');
    expect(alarmSummary({...before156, garden: false, siren: true}, true)).toBe('2 m · always · siren 1 min');
    expect(alarmSummary({...SET, garden_minutes: 0, siren: true, hours: {mode: 'time', from: '21:00', to: '06:00'}}, false)).toBe('at once · 2 m · 21:00 to 06:00');
  });

  it('sums up what happens in an alarm, only what the mower has', () => {
    const all = {...SET, siren: true, photos: true};
    expect(duringSummary(all, true, true)).toBe('siren 1 min · lights 10 min · photo every 5 s');
    expect(duringSummary(all, false, false)).toBe('lights 10 min');
  });

  it('sums up what is sent, a photo only while it takes some', () => {
    expect(reportSummary(SET)).toBe('every 5 min');
    expect(reportSummary({...SET, photos: true, report_photos: true, report_minutes: 15})).toBe('every 15 min · with a photo');
    expect(reportSummary({...SET, report_photos: true})).toBe('every 5 min');
    expect(reportSummary({...SET, report_position: false, report_photos: true})).toBe('off');
  });
});

describe('where the mower is', () => {
  it('says how exact and how far without tenths where they say nothing', () => {
    expect([0.014, 6.42, 9.96, 12.6].map(wholeMeters)).toEqual(['0.1', '6.4', '10', '13']);
    expect([156.4, 999, 1240].map(awayText)).toEqual(['156 m', '999 m', '1.2 km']);
  });

  it('hands on the place with a link, its name and how old it is', () => {
    expect(shareText('Tron', {lat: 52.52, lon: 13.405, accuracy: 6.4, t: 0}, '10:52')).toBe(
      'Tron, as of 10:52, accurate to 6.4 m\nhttps://www.google.com/maps/search/?api=1&query=52.520000,13.405000',
    );
  });
});
