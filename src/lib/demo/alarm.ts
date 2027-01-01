import type {AlarmPhotos, AlarmSettings, CodeButton} from '../alarm';
import {FAR_FROM_DOCK_M, RPC, TOPIC} from '../openmower';
import {demoFlags, demoOn} from './flags';
import {PHOTOS, piece} from './obstacles';
import {osApi} from './system';

// the theft alarm of MowBite OS (alarm.*), on as window.mowbiteDemoAlarm says (moved or taken), else none
// window.mowbiteDemoAlarmSettings: what is set at first. watch: where it stands, null while it works

const invalid = (field: string, reason: string) => Object.assign(new Error(`${field}: ${reason}`), {code: -32602, data: {field, reason}});
const nowS = () => Math.floor(Date.now() / 1000);
const BUTTONS: CodeButton[] = ['home', 'start', 'power'];

export function demoAlarm(deliver: (topic: string, text: string) => void, watch: () => 'dock' | 'garden' | null): Record<string, (params: unknown) => unknown> {
  const api = osApi();
  let set: AlarmSettings = {
    ...{enabled: true, dock: true, dock_lift: true, garden: true, garden_minutes: 5, distance: 2, pause_minutes: 60, siren: false, siren_seconds: 60},
    hours: {mode: 'always', from: '22:00', to: '07:00'},
    ...(api >= 156 && {siren_from: 'taken', light: true, light_from: 'taken', light_seconds: 600, code_buttons: BUTTONS, code_set: false}),
    ...(api >= 157 && {photos: false, photos_from: 'moved', photos_seconds: 5}),
    ...(api >= 158 && {report_position: true, report_photos: false, report_minutes: 5, mobile: true}),
    ...(demoFlags().mowbiteDemoAlarmSettings as Partial<AlarmSettings> | undefined),
  };
  let pausedTo = 0;
  const flag = demoFlags().mowbiteDemoAlarm;
  let state = flag === 'moved' || flag === 'taken' ? flag : 'none';
  let reason = 'FAR_FROM_DOCK';
  let since = nowS() - 300;
  return {
    // taken as from api 95 with its reason and limit, moved as from api 94 without
    [RPC.alarmGet]: () => ({
      state,
      since: state === 'none' ? null : since,
      position: state === 'none' ? null : api >= 156 ? {lat: 52.47452, lon: 13.40512, accuracy: 6.4, t: since + 240} : {lat: 52.52, lon: 13.405, accuracy: 0.02, t: since + 60},
      ...(state === 'taken' && {reason, ...(reason === 'FAR_FROM_DOCK' && {distance: 31.5, limit: FAR_FROM_DOCK_M})}),
      watch: set.enabled && pausedTo * 1000 < Date.now() && set[watch() ?? 'dock'] ? (watch() ?? 'none') : 'none',
      paused_until: pausedTo * 1000 > Date.now() ? pausedTo : null,
    }),
    [RPC.alarmPause]: (params) => {
      const seconds = (params as {seconds?: number}).seconds ?? set.pause_minutes * 60;
      pausedTo = seconds ? nowS() + seconds : 0;
      if (seconds) state = 'none';
      return {seconds, paused_until: pausedTo || null};
    },
    [RPC.alarmSettingsGet]: () => set,
    [RPC.alarmSettingsSet]: (params) => {
      const change = {...(params as Partial<AlarmSettings> & {client?: string})};
      delete change.client;
      if (change.distance !== undefined && !(change.distance >= 1 && change.distance <= 30)) throw invalid('distance', 'range');
      if (demoFlags().mowbiteDemoAlarmHeld) throw Object.assign(new Error('an update holds the mower'), {code: -32004, data: {reason: 'HOLD', until: nowS() + 600}});
      set = {...set, ...change};
      if (!set.enabled) pausedTo = 0;
      return set;
    },
    [RPC.alarmClear]: () => {
      const cleared = state !== 'none';
      state = 'none';
      return {cleared};
    },
    ...(api >= 156 && {
      [RPC.alarmRaise]: () => {
        const raised = state !== 'taken';
        if (raised) {
          if (state === 'none') since = nowS();
          [state, reason] = ['taken', 'RAISED'];
        }
        return {raised};
      },
      [RPC.alarmCodeSet]: (params: unknown) => {
        const {code} = params as {code?: unknown};
        if (!Array.isArray(code)) throw invalid('code', 'type');
        if (code.length && (code.length < 4 || code.length > 10 || !code.every((b) => BUTTONS.includes(b)) || code.filter((b) => b === 'power').length > 3))
          throw invalid('code', 'range');
        set = {...set, code_set: code.length > 0};
        return {code_set: set.code_set};
      },
    }),
    ...(api >= 157 && demoOn('Cameras') && alarmPhotos(since, deliver)),
  };
}

// the photos of two alarms, each the hedgehog's or the ball's picture
function alarmPhotos(newest: number, deliver: (topic: string, text: string) => void): Record<string, (params: unknown) => unknown> {
  const cameras = ['stereo', 'oa_left', 'oa_right', 'rear'];
  const pictures = Object.values(PHOTOS);
  const of = (name: string) => pictures[Number(name.split('-')[1]) % pictures.length];
  const taken = (alarm: number, n: number) => ({
    alarm,
    photos: Array.from({length: n}, (_, i) => {
      const name = `${alarm}-${n - 1 - i}`;
      return {name, camera_id: cameras[(n - 1 - i) % 4], t: alarm + 5 + Math.floor((n - 1 - i) / 4) * 5, bytes: of(name).length};
    }),
  });
  let kept = [taken(newest, 24), taken(newest - 9 * 86400, 8)];
  return {
    [RPC.alarmPhotosList]: (params): AlarmPhotos => {
      const {alarm, before, limit = 200} = (params ?? {}) as {alarm?: number; before?: string; limit?: number};
      const one = before ? kept.find((a) => a.photos.some((p) => p.name === before)) : kept.find((a) => a.alarm === (alarm ?? kept[0]?.alarm));
      const from = before && one ? one.photos.findIndex((p) => p.name === before) + 1 : 0;
      return {
        alarms: kept.map((a) => ({
          alarm: a.alarm,
          photos: a.photos.length,
          bytes: a.photos.reduce((sum, p) => sum + p.bytes, 0),
          first_t: a.photos.at(-1)!.t,
          last_t: a.photos[0].t,
        })),
        photos: one?.photos.slice(from, from + limit) ?? [],
        more: !!one && from + limit < one.photos.length,
        limit: {bytes: 100_000_000, days: 30},
      };
    },
    [RPC.alarmPhotosImage]: (params) => {
      const name = String((params as {name?: string})?.name);
      if (!kept.some((a) => a.photos.some((p) => p.name === name)))
        throw Object.assign(new Error('photo gone'), {code: -32600, data: {event: 'ALARM_PHOTO_REFUSED', reason: 'PHOTO_GONE', severity: 'info', resume: 'user'}});
      return piece(of(name), params);
    },
    [RPC.alarmPhotosDelete]: (params) => {
      const {alarm} = (params ?? {}) as {alarm?: number};
      const gone = kept.filter((a) => alarm === undefined || a.alarm === alarm);
      kept = kept.filter((a) => !gone.includes(a));
      deliver(TOPIC.events, JSON.stringify({id: `photos${Date.now()}`, t: nowS(), type: 'ALARM_PHOTOS', what: 'deleted', alarm: alarm ?? null, severity: 'info', resume: 'auto'}));
      return {removed: gone.reduce((sum, a) => sum + a.photos.length, 0)};
    },
  };
}
