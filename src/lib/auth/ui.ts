import {useEffect, useState, useSyncExternalStore} from 'react';
import {tr} from '../i18n';
import {brokerKey} from '../mqttClient';
import {demoOn} from '../demo/flags';
import {isDemo} from '../mowers';
import {deviceOs, isApp} from '../native';
import {accessStore, refusedBy} from './access';
import {RpcError} from '../rpc';
import {authStatus, authView, boxMissing, BROKER_OPEN, mowerNow, NotTheMower, reason, startAuthStatus, statusUnclear, type AuthStatus, type AuthView, type Device} from './login';
import type {FlowKind} from './steps';

const subscribeStatus = (l: () => void) => {
  startAuthStatus();
  return authStatus.subscribe(l);
};
// the login as the pages see it: the mower's status, where this device is with it and whether that mower turned its
// key down (signed out on the mower or a new password), kept until it logs in again
export function useAuth(): {status: AuthStatus | null; view: AuthView; refused: boolean} {
  const status = useSyncExternalStore(subscribeStatus, authStatus.get, () => null);
  useSyncExternalStore(subscribeStatus, statusUnclear, () => false);
  useSyncExternalStore(accessStore.subscribe, accessStore.version, () => 0);
  return {status, view: authView(status), refused: !!status && refusedBy(brokerKey(), status.mower_id)};
}
// whether a call with a secret is held back, the mower's MowBite Host doesn't take it under the password yet
export const useBoxMissing = (method: string) => useSyncExternalStore(subscribeStatus, () => boxMissing(method), () => false);

// the mower's clock, ticking each second while a page shows a time left
export function useMowerNow(): number {
  const [now, setNow] = useState(mowerNow);
  useEffect(() => {
    const t = setInterval(() => setNow(mowerNow()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}
export const left = (until: number | null | undefined, now: number) => (until ? Math.max(0, Math.ceil(until - now)) : 0);
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// how long ago the mower last saw a device, both by its clock
export function agoText(t: number, now: number): string {
  const m = Math.floor(Math.max(0, now - t) / 60);
  if (m < 2) return tr('just now');
  if (m < 60) return tr('{n} min ago', {n: m});
  const h = Math.floor(m / 60);
  if (h < 24) return tr('{n} h ago', {n: h});
  const d = Math.floor(h / 24);
  if (d === 1) return tr('1 day ago');
  if (d < 14) return tr('{n} days ago', {n: d});
  if (d < 60) return tr('{n} weeks ago', {n: Math.floor(d / 7)});
  return tr('{n} months ago', {n: Math.floor(d / 30)});
}

// last_seen starts over with the mower: null until the device's next call, not a device out of use
const seen = (d: Device): d is Device & {last_seen: number} => typeof d.last_seen === 'number';
// when the mower last saw a device of its list
export function seenLine(d: Device, now: number): string {
  if (d.self) return tr('this device, active now');
  if (!seen(d)) return tr('not seen since the restart');
  return tr('last active {ago}', {ago: agoText(d.last_seen, now)});
}

// the user of a Home Assistant access as the mower names it and Home Assistant asks for it
export const haUser = (d: Device) => `ha-${d.id}`;

// the devices to replace one of when the mower is full: longest not seen first, those not seen since the restart last
export const toReplace = (devices: Device[]) =>
  devices.filter((d) => d.kind === 'device').sort((a, b) => Number(seen(b)) - Number(seen(a)) || (a.last_seen ?? 0) - (b.last_seen ?? 0));
// the one suggested of that list: none the mower hasn't seen since its restart, it may be in use all the same
export const suggested = (list: Device[]) => (list[0] && seen(list[0]) ? list[0].id : null);
export const anyUnseen = (list: Device[]) => list.some((d) => !seen(d));

// a name for this device in the mower's list, from what the browser says it is
export function suggestedName(): string {
  const ua = navigator.userAgent;
  const os = deviceOs();
  if (isApp()) return os ? tr('MowBite on {os}', {os}) : 'MowBite';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  if (browser && os) return tr('{browser} on {os}', {browser, os});
  return browser || os || tr('This device');
}

// the demo has the login only with its part switched on (click tests, lib/demo/auth)
export const loginShown = () => !isDemo() || demoOn('Login');

// what went wrong with a call of the login, in the words of the steps
export function authText(e: unknown): string {
  if (e instanceof NotTheMower) return tr('That didn’t work. Try again.');
  switch (reason(e)) {
    case 'AUTH_FAILED':
      return tr('The password isn’t right.');
    case 'AUTH_NOT_SET':
      return tr('No password yet. You set it at the mower.');
    case 'AUTH_NOT_ARMED':
      return tr('The login is off.');
    case 'AUTH_ARMED':
      return tr('The login is already on.');
    case 'AUTH_NOT_YOURS':
      return tr('Another device asked at the mower, only that one can set the password.');
    case 'AUTH_REQUEST_CONFLICT':
      return tr('Two devices asked at the same time. Don’t press On/OK now, ask again.');
    case BROKER_OPEN:
      return tr('Password not sent: the mower’s login isn’t protecting right now.');
    case 'AUTH_NO_WINDOW':
      return tr('The confirmation at the mower no longer applies. Confirm at the mower again.');
    case 'AUTH_EXPIRED':
      return tr('That took too long. Try again.');
    case 'AUTH_THROTTLED':
      return tr('Too many tries');
    case 'BUSY':
      return tr('The mower is already doing that.');
    case 'LOGIN_NEEDS_NEWER':
      return tr('Not possible: that version doesn’t know the login yet. All devices would be locked out.');
    case 'AUTH_CONFIRM_NEEDED':
      return tr('Canceled');
    case 'NEWER_LOGIN':
      return tr('This mower has a newer login. Update the app to sign in.');
  }
  if (e instanceof RpcError && e.code === 'timeout') return tr('No answer from the mower. Check that it’s on and on your Wi-Fi, then try again.');
  return tr('That didn’t work. Try again.');
}

// the steps running over the whole screen (LoginLayer), started from the settings or the note before the login is on
let flow: FlowKind | null = null;
const flowListeners = new Set<() => void>();
export const flowStore = {
  subscribe(l: () => void) {
    flowListeners.add(l);
    return () => void flowListeners.delete(l);
  },
  get: () => flow,
};
export function startFlow(kind: FlowKind | null) {
  flow = kind;
  flowListeners.forEach((l) => l());
}
