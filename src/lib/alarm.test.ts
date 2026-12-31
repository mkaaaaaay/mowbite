import {describe, expect, it} from 'vitest';
import {alarmStands, alarmSummary, pausedUntil, withOwn, type Alarm, type AlarmSettings} from './alarm';
import api from './os-api.schema.json';

const SET: AlarmSettings = {
  ...{enabled: true, dock: true, dock_lift: true, garden: true, garden_minutes: 5, distance: 2, pause_minutes: 60, siren: false, siren_seconds: 60},
  hours: {mode: 'always', from: '22:00', to: '07:00'},
};
const QUIET: Alarm = {state: 'none', since: null, position: null, watch: 'dock', paused_until: null};

describe('the settings of the alarm', () => {
  it('has every one the mower has', () => {
    const {properties} = (api as unknown as {$defs: Record<string, {properties: Record<string, unknown>}>}).$defs['alarm.settings.set.params'];
    expect(Object.keys(SET).sort()).toEqual(Object.keys(properties).filter((k) => k !== 'client').sort());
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
    expect(alarmSummary(SET, true)).toBe('5 min · 2 m · always · no siren');
    expect(alarmSummary({...SET, garden: false, siren: true}, true)).toBe('2 m · always · siren 1 min');
    expect(alarmSummary({...SET, garden_minutes: 0, siren: true, hours: {mode: 'time', from: '21:00', to: '06:00'}}, false)).toBe('at once · 2 m · 21:00 to 06:00');
  });
});
