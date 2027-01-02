import type {PluginListenerHandle} from '@capacitor/core';
import type {AlarmPosition, AlarmState} from './alarm';
import {boxNeeded, confirmedUntil} from './auth/login';
import {apiBase, isDemo, mowerBase, mowerList} from './mowers';
import {isApp, nativePlugin} from './native';
import {addPush, notifyOnOs, removePush, reportsOnOs} from './notify';
import {RPC} from './openmower';
import {mowerAtHas} from './updates';

// MowBite's own push messages in the Android app (android/.../PushPlugin.java). The app signs up with a UnifiedPush
// distributor, e.g. the ntfy app running unseen in the background, and gets an address. Each mower's container
// (notify.sh) or MowBite OS sends its messages there, the app shows them with its own icon, in channels whose sound
// and importance are set in Android. Only in the app, the page in a browser has no way to it

export interface PushDistributor {
  // the package, e.g. io.heckel.ntfy
  id: string;
  name: string;
}

export interface PushStatus {
  distributors: PushDistributor[];
  // the one signed up with
  distributor: string | null;
  // the address it gave, null before or after signing off
  endpoint: string | null;
  // why signing up didn't work: NETWORK, ACTION_REQUIRED, ...
  failed: string | null;
  permission: 'granted' | 'prompt' | 'denied';
}

export type PushChannel = 'problems' | 'reminders' | 'info';

// what a report of an alarm said (android/.../AlarmReports.java): times in unix s, the picture a jpeg in base64
export interface AlarmReport {
  // since when, null without a safe clock on the mower
  alarm: number | null;
  state: AlarmState;
  position: AlarmPosition | null;
  picture: {t: number; data: string} | null;
}

export interface PushNative {
  status(): Promise<PushStatus>;
  register(o: {distributor?: string}): Promise<void>;
  unregister(): Promise<void>;
  requestNotifications(): Promise<{permission: PushStatus['permission']}>;
  openSettings(o: {channel?: PushChannel}): Promise<void>;
  openStore(o: {id?: string}): Promise<void>;
  // a new key for the reports of an alarm (32 random bytes in base64), in Android's keystore already and never given again:
  // kept beside the ones before for this mower until alarmKeyTaken says the mower has it
  newAlarmKey(o: {mower: string}): Promise<{id: string; key: string}>;
  alarmKeyTaken(o: {mower: string; id: string}): Promise<void>;
  // the last report goes with them
  forgetAlarmKeys(o: {mower: string}): Promise<void>;
  hasAlarmKey(o: {mower: string}): Promise<{any: boolean}>;
  // the last report of an alarm this phone got from the mower, until alarmOver (it answers and has none) or its message
  // that the alarm is cleared
  alarmReport(o: {mower: string}): Promise<{report: AlarmReport | null}>;
  alarmOver(o: {mower: string}): Promise<void>;
  addListener(event: 'endpoint', fn: (d: {url: string | null}) => void): Promise<PluginListenerHandle>;
  addListener(event: 'failed', fn: (d: {reason: string}) => void): Promise<PluginListenerHandle>;
  addListener(event: 'opened', fn: (d: {path: string; api?: string}) => void): Promise<PluginListenerHandle>;
}

// the ntfy app: the distributor to get when there's none
export const NTFY = 'io.heckel.ntfy';

// wrapped (nativePlugin), null outside the app
export function pushPlugin(): Promise<{native: PushNative}> | null {
  return isApp() ? nativePlugin<PushNative>('MowbitePush') : null;
}

// fn with the plugin, null outside the app
export function withPush<T>(fn: (p: PushNative) => Promise<T> | T): Promise<T> | null {
  return pushPlugin()?.then(({native}) => fn(native)) ?? null;
}

// the address after signing up, it comes a moment later (or never: then why, from failed)
export function waitForEndpoint(p: PushNative, ms = 20000): Promise<string> {
  return new Promise((resolve, reject) => {
    const handles: Promise<PluginListenerHandle>[] = [];
    const done = (fn: () => void) => {
      clearTimeout(timer);
      clearInterval(poll);
      handles.forEach((h) => void h.then((x) => x.remove()));
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error('timeout'))), ms);
    handles.push(p.addListener('endpoint', (d) => d.url && done(() => resolve(d.url!))));
    handles.push(p.addListener('failed', (d) => done(() => reject(new Error(d.reason)))));
    // an address there already (signed up before) doesn't come as an event again
    const poll = setInterval(() => void p.status().then((s) => s.endpoint && done(() => resolve(s.endpoint!))), 1500);
  });
}

// what the phones signed up for this mower were last told, to send the new address when the distributor gives another
const SENT_KEY = 'pushEndpoint';
export function sentEndpoint(api: string): string | null {
  try {
    return (JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, string>)[api] ?? null;
  } catch {
    return null;
  }
}
export function rememberEndpoint(api: string, endpoint: string | null) {
  try {
    const all = JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, string>;
    if (endpoint) all[api] = endpoint;
    else delete all[api];
    localStorage.setItem(SENT_KEY, JSON.stringify(all));
  } catch {}
}

// this phone signed up with the mower at base: with a key of its own for the reports of an alarm where the mower has them.
// a keystore that can't keep one leaves the messages without them
export async function signUp(p: PushNative, endpoint: string, base = apiBase()) {
  const sealed = (await reportsOnOs(base)) ? await p.newAlarmKey({mower: base}).catch(() => null) : null;
  await addPush(endpoint, base, sealed?.key);
  rememberEndpoint(base, endpoint);
  if (sealed) await p.alarmKeyTaken({mower: base, id: sealed.id}).catch(() => {});
}
export async function signOff(p: PushNative, endpoint: string, base = apiBase()) {
  await removePush(endpoint, base);
  rememberEndpoint(base, null);
  await p.forgetAlarmKeys({mower: base}).catch(() => {});
}

// the distributor's address to every mower in the list that was told an older one, all at once so one out of reach
// doesn't hold up the others. not from the demo, everything there goes to the demo mower (leaving it reloads the app)
export async function renewEndpoint(p: PushNative, endpoint: string) {
  if (isDemo()) return;
  await Promise.all(
    mowerList()
      .map(mowerBase)
      .map(async (api) => {
        const sent = sentEndpoint(api);
        // (an older container would take the address for its settings). MowBite OS only for the mower looked at
        if (!sent || endpoint === sent || !((await notifyOnOs(api)) || (await mowerAtHas(api, 'phones')))) return;
        // MowBite OS with the login set takes the new one only with a confirmation: without one the old one stays for now
        if ((await notifyOnOs(api)) && boxNeeded(RPC.notifyPushAdd) && !confirmedUntil()) return;
        await removePush(sent, api).catch(() => {});
        await signUp(p, endpoint, api).catch(() => {});
      }),
  );
}
