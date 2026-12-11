import {RPC} from './openmower';
import {callRpc} from './rpc';
import {gpsQuality} from './status';

// The theft alarm of MowBite OS (alarm.*, api 94): moved once the mower, at rest in the dock for a minute, is lifted or
// taken off its contacts; taken once it then turns up far from the dock or outside its areas. It stays until cleared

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
}

export const loadAlarm = () => callRpc<Alarm>(RPC.alarmGet);
export const clearAlarm = () => callRpc<{cleared: boolean}>(RPC.alarmClear, {client: 'app'}).then((r) => r.cleared);

// the position worth showing, none without a fix
export const knownPosition = (a: Alarm) => (a.position && gpsQuality(a.position.accuracy) !== 'none' ? a.position : null);
export const mapsLink = (p: AlarmPosition) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
// at least 0.1 m, so a fix doesn't read 0.0 m
export const accuracyText = (m: number) => Math.max(0.1, m).toFixed(1);
