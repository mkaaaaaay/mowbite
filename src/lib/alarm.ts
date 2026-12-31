import {dec, tr} from './i18n';
import {RPC} from './openmower';
import {QUIET_HOURS, type Hours} from './quiet';
import {callCommand, callRpc} from './rpc';
import {gpsQuality} from './status';

// The theft alarm of MowBite OS (alarm.*, api 94): moved once the mower is lifted in the dock or taken off its contacts,
// taken once it turns up far from the dock or outside its areas, from the garden too (api 150). It stays until cleared

export type AlarmState = 'none' | 'moved' | 'taken';
export interface AlarmPosition {
  lat: number;
  lon: number;
  // in meters, 999 and more: none known
  accuracy: number;
  t: number;
}
export interface Alarm {
  state: AlarmState;
  // unix s, null while the mower's clock wasn't set reliably
  since: number | null;
  position: AlarmPosition | null;
  // why, as at ALARM, and its limit in meters (api 95), null without an alarm
  reason?: string | null;
  limit?: number | null;
  // what would raise it now, and until when it's paused (api 150)
  watch?: 'none' | 'dock' | 'garden';
  paused_until?: number | null;
}
// what the user chose for it (alarm.settings, api 151)
export interface AlarmSettings {
  enabled: boolean;
  dock: boolean;
  // on the dock already once lifted, else once carried away
  dock_lift: boolean;
  garden: boolean;
  garden_minutes: number;
  distance: number; // m outside the areas
  pause_minutes: number;
  siren: boolean;
  siren_seconds: number;
  hours: {mode: 'always' | 'time' | 'dark'; from?: string; to?: string};
}

export const loadAlarm = () => callRpc<Alarm>(RPC.alarmGet);
export const clearAlarm = () => callRpc<{cleared: boolean}>(RPC.alarmClear, {client: 'app'}).then((r) => r.cleared);

// the position worth showing, none without a fix
export const knownPosition = (a: Alarm) => (a.position && gpsQuality(a.position.accuracy) !== 'none' ? a.position : null);
export const mapsLink = (p: AlarmPosition) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
// at least 0.1 m, so a fix doesn't read 0.0 m
export const accuracyText = (m: number) => Math.max(0.1, m).toFixed(1);

export const loadAlarmSettings = () => callRpc<AlarmSettings>(RPC.alarmSettingsGet);
// only what changes, answered with all of them
export const saveAlarmSettings = (change: Partial<AlarmSettings>) => callRpc<AlarmSettings>(RPC.alarmSettingsSet, {...change, client: 'app'});
// off for as long as pause_minutes says, or watching again at once. never sent again by itself
export const pauseAlarm = (off: boolean) => callCommand<{seconds: number; paused_until: number | null}>(RPC.alarmPause, {...(!off && {seconds: 0}), client: 'app'}, 10000);

export const pausedUntil = (a: Alarm | null | undefined, now: number) => (a?.paused_until && a.paused_until * 1000 > now ? a.paused_until : null);

// how it stands now, for the settings; unknown without an answer
export type AlarmStands = 'moved' | 'taken' | 'off' | 'paused' | 'dock' | 'garden' | 'none' | 'unknown';
export function alarmStands(s: AlarmSettings, a: Alarm | null, now: number): AlarmStands {
  if (!s.enabled) return 'off';
  if (!a) return 'unknown';
  if (a.state !== 'none') return a.state;
  if (pausedUntil(a, now)) return 'paused';
  return a.watch ?? 'none';
}

// a value the choices don't have (set by another app) as one of them, in its place
export const withOwn = (choices: number[], value: number) => (choices.includes(value) ? choices : [...choices, value].sort((a, b) => a - b));

export const GARDEN_MINUTES = [0, 5, 15, 60];
export const DISTANCES = [1, 2, 5, 10, 30];
export const PAUSE_MINUTES = [10, 60, 240, 720];
export const SIREN_SECONDS = [30, 60, 300];

export const minutesText = (min: number) => (min ? `${min} min` : tr('at once'));
export const metersText = (m: number) => `${dec(m)} m`;
export const pauseText = (min: number) => (min % 60 ? `${min} min` : `${min / 60} h`);
export const sirenText = (s: number) => (s % 60 ? `${s} s` : `${s / 60} min`);
export const hoursOf = ({hours}: AlarmSettings): Hours => ({from: hours.from ?? QUIET_HOURS.from, to: hours.to ?? QUIET_HOURS.to});

// what is set, in a line. speaker: it has one for the siren
export function alarmSummary(s: AlarmSettings, speaker: boolean): string {
  const {mode} = s.hours;
  return [
    s.garden && minutesText(s.garden_minutes),
    metersText(s.distance),
    mode === 'always' ? tr('always') : mode === 'dark' ? tr('after dark') : tr('{from} to {to}', {...hoursOf(s)}),
    speaker && (s.siren ? tr('siren {time}', {time: sirenText(s.siren_seconds)}) : tr('no siren')),
  ]
    .filter(Boolean)
    .join(' · ');
}
