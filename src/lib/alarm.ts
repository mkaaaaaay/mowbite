import {dec, tr} from './i18n';
import {RPC} from './openmower';
import {QUIET_HOURS, type Hours} from './quiet';
import {callCommand, callRpc} from './rpc';
import {forgetImages, rpcImage} from './rpcImage';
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
// from when on a signal of the alarm runs: moved (lifted in the dock) or only once taken
export type AlarmFrom = 'moved' | 'taken';
export type CodeButton = 'home' | 'start' | 'power';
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
  // api 156
  siren_from?: AlarmFrom;
  light?: boolean;
  light_from?: AlarmFrom;
  light_seconds?: number;
  // api 157
  photos?: boolean;
  photos_from?: AlarmFrom;
  photos_seconds?: number;
  // what goes to the phones with a key and to Telegram, and the modem on at once (api 158)
  report_position?: boolean;
  report_photos?: boolean;
  report_minutes?: number;
  mobile?: boolean;
  // the buttons a code can have, none: no code on this mower; whether there is one. only told, set by alarm.code.set
  readonly code_buttons?: CodeButton[];
  readonly code_set?: boolean;
}

export const loadAlarm = () => callRpc<Alarm>(RPC.alarmGet);
export const clearAlarm = () => callRpc<{cleared: boolean}>(RPC.alarmClear, {client: 'app'}).then((r) => r.cleared);

// the position worth showing, none without a fix
export const knownPosition = (a: Alarm) => (a.position && gpsQuality(a.position.accuracy) !== 'none' ? a.position : null);
export const mapsLink = (p: AlarmPosition) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
// how exact it is, a circle to look in: no tenths from 10 m on, and at least 0.1 m, so a fix doesn't read 0
export const wholeMeters = (m: number) => (m < 10 ? dec(Number(Math.max(0.1, m).toFixed(1))) : String(Math.round(m)));
export const awayText = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${dec(Number((m / 1000).toFixed(1)))} km`);
// what goes to another app: where it is, how exact, as of when
export const shareText = (name: string, p: AlarmPosition, time: string) =>
  `${tr('{name}, as of {time}, accurate to {accuracy} m', {name, time, accuracy: wholeMeters(p.accuracy)})}\n${mapsLink(p)}`;

export const loadAlarmSettings = () => callRpc<AlarmSettings>(RPC.alarmSettingsGet);
// only what changes, answered with all of them
export const saveAlarmSettings = (change: Partial<AlarmSettings>) => callRpc<AlarmSettings>(RPC.alarmSettingsSet, {...change, client: 'app'});
// off for as long as pause_minutes says, or watching again at once. never sent again by itself
export const pauseAlarm = (off: boolean) => callCommand<{seconds: number; paused_until: number | null}>(RPC.alarmPause, {...(!off && {seconds: 0}), client: 'app'}, 10000);

// on by hand, whatever the mower does and the settings say; quiet: without the siren and the light. never sent again by
// itself. false: one that was taken already
export const raiseAlarm = (quiet: boolean) =>
  callCommand<{raised: boolean}>(RPC.alarmRaise, {...(quiet && {siren: false, light: false}), client: 'app'}, 10000).then((r) => r.raised);

export const CODE_MIN = 4;
export const CODE_MAX = 10;
export const CODE_POWER_MAX = 3;
export const codeFits = (code: CodeButton[]) =>
  code.length >= CODE_MIN && code.length <= CODE_MAX && code.filter((b) => b === 'power').length <= CODE_POWER_MAX;
// the code at the mower, [] removes it. kept nowhere here, the mower never tells it
export const saveCode = (code: CodeButton[]) => callCommand<{code_set: boolean}>(RPC.alarmCodeSet, {code, client: 'app'}, 10000).then((r) => r.code_set);

export interface AlarmPhoto {
  name: string;
  camera_id: string;
  t: number;
  bytes: number;
}
export interface AlarmPhotos {
  // newest first
  alarms: {alarm: number; photos: number; bytes: number; first_t: number; last_t: number}[];
  // of one of them
  photos: AlarmPhoto[];
  more: boolean;
  limit: {bytes: number; days: number};
}
// of the newest alarm, of one of them, or those before a photo
export const loadPhotos = (which: {alarm?: number; before?: string; limit: number}) => callRpc<AlarmPhotos>(RPC.alarmPhotosList, which);
const PHOTO_PIECE = 65536;
const PHOTO_BYTES = 4 << 20;
// only to look at and to hand on by hand, never for a support package, a backup or an export
export const alarmPhoto = ({name, bytes}: AlarmPhoto) => rpcImage(RPC.alarmPhotosImage, {name, bytes}, 'image/jpeg', PHOTO_PIECE, PHOTO_BYTES);
// those of one alarm
export const deletePhotos = (alarm: number) => callRpc(RPC.alarmPhotosDelete, {alarm, client: 'app'}).then(() => forgetImages(RPC.alarmPhotosImage));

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
export const LIGHT_SECONDS = [60, 600, 3600];
export const PHOTO_SECONDS = [3, 5, 15, 60];
export const REPORT_MINUTES = [1, 5, 15, 30];

export const minutesText = (min: number) => (min ? `${min} min` : tr('at once'));
export const metersText = (m: number) => `${dec(m)} m`;
export const pauseText = (min: number) => (min % 60 ? `${min} min` : `${min / 60} h`);
export const sirenText = (s: number) => (s % 60 ? `${s} s` : `${s / 60} min`);
export const hoursOf = ({hours}: AlarmSettings): Hours => ({from: hours.from ?? QUIET_HOURS.from, to: hours.to ?? QUIET_HOURS.to});

export const photosText = (n: number) => (n === 1 ? tr('1 photo') : tr('{n} photos', {n}));

// what is set, in a line. speaker: it has one for the siren, told here before api 156, from then on by duringSummary
export function alarmSummary(s: AlarmSettings, speaker: boolean): string {
  const {mode} = s.hours;
  return [
    s.garden && minutesText(s.garden_minutes),
    metersText(s.distance),
    mode === 'always' ? tr('always') : mode === 'dark' ? tr('after dark') : tr('{from} to {to}', {...hoursOf(s)}),
    speaker && s.light === undefined && (s.siren ? tr('siren {time}', {time: sirenText(s.siren_seconds)}) : tr('no siren')),
  ]
    .filter(Boolean)
    .join(' · ');
}

// what the mower does in an alarm, in a line. speaker: it has one for the siren, cameras: it can take photos
export const duringSummary = (s: AlarmSettings, speaker: boolean, cameras: boolean) =>
  [
    speaker && s.siren && tr('siren {time}', {time: sirenText(s.siren_seconds)}),
    s.light && tr('lights {time}', {time: sirenText(s.light_seconds ?? 0)}),
    cameras && s.photos && tr('photo every {n} s', {n: s.photos_seconds ?? 0}),
  ]
    .filter(Boolean)
    .join(' · ');

// what goes to the phones and the chat in an alarm, in a line
export function reportSummary(s: AlarmSettings): string {
  const picture = s.report_photos && s.photos;
  if (!s.report_position && !picture) return tr('off');
  const every = tr('every {n} min', {n: s.report_minutes ?? 0});
  return picture ? `${every} · ${tr('with a photo')}` : every;
}
