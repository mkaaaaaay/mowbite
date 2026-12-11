import {useSyncExternalStore} from 'react';
import {numericDay, shortDay} from './dates';
import {tr} from './i18n';
import {knownSystemInfo, isMowbiteOs} from './mowerOs';
import {onTopic} from './mqttClient';
import {RPC, TOPIC, UPDATE_GATED} from './openmower';
import {callCommand, callRpc, RpcError} from './rpc';
import {APP_VERSION, isNewer, OS_API} from './updates';

// MowBite OS's own updater (its host, masterplan 3.5): each part with what runs, what's new and where the way back goes,
// the update going on and how the last one ended. The same as the answer of every update.* and retained on its topic.
// Only on a mower that lists update.status

export interface Version {
  revision: string;
  // when it was built, unix s
  date: number | null;
  // null for MowBite OS, it has no number
  version: string | null;
}
// not installed by itself: why, and how the try that ended so went (none: it doesn't fit this mower)
export interface Blocked {
  reason: string;
  result?: 'rolled_back' | 'failed';
  t: number | null;
}
export interface Available extends Version {
  // the oldest app it works with
  min_app: string | null;
  // os: the api it speaks and its break, null for a bundle that doesn't say
  api?: number | null;
  api_break?: number | null;
  blocked: Blocked | null;
  // where it was found: the inbox on the mower or the release index on the net
  from?: 'inbox' | 'net';
}
export interface Component {
  // os, planner, app, host, or one a newer MowBite OS adds
  id: string;
  name: string;
  running: Version | null;
  available: Available | null;
  // where going back leads, null without one
  previous: Version | null;
  installed_at: number | null;
  crashes_since_install: number;
  auto: boolean;
  // planner and app: their own installation, or the one MowBite OS brings along
  source?: 'own' | 'bundled';
  own_skipped?: {revision: string; reason: string} | null;
}
export type Phase = 'idle' | 'verifying' | 'unpacking' | 'waiting_gate' | 'switching' | 'checking';
export type Step = Exclude<Phase, 'idle'>;
export interface Last {
  result: 'installed' | 'rolled_back' | 'refused' | 'aborted' | 'failed';
  reason: string | null;
  message: string;
  revision: string | null;
  component: string;
  t: number;
}
export interface Auto {
  enabled: boolean;
  // the night's window, HH:MM in the mower's time
  from: string;
  to: string;
}
export type Channel = 'stable' | 'preview';
// how the last look at the release index on the net ended, in words
export const ORIGIN_TEXT = {
  ok: 'Checked online for updates.',
  unreachable: "Couldn't reach the release list online.",
  bad_index: "The release list online is faulty.",
  too_large: 'An update online is too large for the mower.',
  no_space: 'Too little room on the mower to download an update.',
  bad_bundle: "An update downloaded from the internet didn't pass the check.",
  failed: 'Checking online failed.',
  // the index came, a bundle waits for Wi-Fi as host.cellular_set wants (api 98)
  wifi_wait: "An update is there. It downloads once the mower is on Wi-Fi again.",
} as const;
export type OriginResult = keyof typeof ORIGIN_TEXT;
// the ways it ends that are no fault
const ORIGIN_FINE: ReadonlySet<string> = new Set<OriginResult>(['ok', 'wifi_wait']);
// the release index on the net: the versions taken and the last look at it (result and checked_at before the first)
export interface Origin {
  channel: Channel;
  // null without an index to look at
  url: string | null;
  downloading: boolean;
  result?: OriginResult;
  // for the log, english
  message?: string | null;
  checked_at?: number;
  index_serial?: number;
  index_date?: number | null;
}
export interface UpdateStatus {
  phase: Phase;
  component: string | null;
  revision: string | null;
  // why the gate waits
  reason: string | null;
  // with reason SCHEDULED_START: when the plan starts (unix s, api 55 on)
  at?: number | null;
  // in verifying and unpacking: how far, 0 to 100, and the bytes so far (api 55 on)
  percent?: number | null;
  bytes?: number | null;
  components: Component[];
  auto: Auto;
  last: Last | null;
  // absent on a host that doesn't look on the net
  origin?: Origin;
}

// the mower lists update.status. Kept once seen: the host's methods leave the list while it restarts for its own update
let offered = false;
export const osUpdatesOffered = (methods: Set<string> | null | undefined) => (offered ||= !!methods?.has(RPC.updateStatus));

// what the updater said last and when it came in
export type Seen = {status: UpdateStatus; at: number};
let seen: Seen | null = null;
let listening = false;
const listeners = new Set<() => void>();

function take(status: unknown) {
  const s = status as UpdateStatus | null;
  if (!s || typeof s.phase !== 'string' || !Array.isArray(s.components) || !s.auto) return;
  seen = {status: s, at: Date.now() / 1000};
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  if (!listening) {
    listening = true;
    onTopic(TOPIC.updateStatus, (payload) => {
      try {
        take(JSON.parse(payload.toString()));
      } catch {}
    });
  }
  listeners.add(l);
  return () => void listeners.delete(l);
}

export const useUpdateStatus = (): Seen | null => useSyncExternalStore(subscribe, () => seen, () => null);

// every call names the app's version: the automatic update leaves out what needs a newer app than the one seen last.
// command: sent only while connected, never later after a reconnect (a start or rollback)
const call = (method: string, params: object = {}, command = false) => {
  const p = {...params, app_version: APP_VERSION};
  return (command ? callCommand<UpdateStatus>(method, p, 10000) : callRpc<UpdateStatus>(method, p)).then((s) => {
    take(s);
    return s;
  });
};

// when the last result came as an update was started from here (null: none yet), undefined before the first
let startedAfter: number | null | undefined;
const started = (s: UpdateStatus) => {
  startedAfter = s.last?.t ?? null;
  return s;
};
// the update going on was started from this app, not by the automatic one: no newer result has come since
const startedHere = (s: UpdateStatus) => startedAfter !== undefined && (s.last?.t ?? null) === startedAfter;

export const askUpdateStatus = () => call(RPC.updateStatus);
export const checkUpdates = () => call(RPC.updateCheck);
// the newest version of a part, or the one named. reset_jobs (planner only): not waiting for an open mowing job
export const startUpdate = (component: string, opts: {revision?: string; reset_jobs?: boolean} = {}) =>
  call(RPC.updateStart, {component, ...opts}, true).then(started);
export const abortUpdate = () => call(RPC.updateAbort);
export const rollBack = (component: string, resetJobs = false) =>
  call(RPC.updateRollback, {component, ...(resetJobs && {reset_jobs: true})}, true).then(started);
export const setAutoUpdate = (auto: Partial<Auto>) => call(RPC.updateSetAuto, auto);
// stable releases only or previews too, the mower then looks on the net again
export const setChannel = (channel: Channel) => call(RPC.updateSetChannel, {channel});

// the last look on the net in words, when it was (not while it looks or before the first) and whether it went wrong
export function netLook(o: Origin): {text: string; at?: number; bad: boolean} {
  if (o.downloading) return {text: tr('Checking online now…'), bad: false};
  if (!o.result || o.checked_at === undefined) return {text: tr('Not checked online yet.'), bad: false};
  return {text: tr(ORIGIN_TEXT[o.result] ?? ORIGIN_TEXT.failed), at: o.checked_at, bad: !ORIGIN_FINE.has(o.result)};
}

// the part the update going on is for
export const updating = (s: UpdateStatus) => (s.phase === 'idle' ? undefined : s.components.find((c) => c.id === s.component));

// the update going on leads back to the version before, not on to a new one
export const goingBack = (s: UpdateStatus) => !!s.revision && updating(s)?.previous?.revision === s.revision;

// the version the update going on leads to
export function runTarget(s: UpdateStatus): Version | undefined {
  const c = updating(s);
  return [c?.available, c?.previous].find((v) => v?.revision === s.revision) ?? undefined;
}

// the last one went back by hand: that ends as installed too, the version left is then the one held back
export const wentBackByHand = (s: UpdateStatus) =>
  s.last?.result === 'installed' && s.components.find((c) => c.id === s.last!.component)?.available?.blocked?.reason === 'ROLLED_BACK_BY_HAND';

const IDLE_MS = 10000;
// the updater is done with what it was at (an accepted abort ends a moment after its answer)
const idle = () =>
  new Promise<void>((resolve, reject) => {
    const look = () => {
      if (seen?.status.phase !== 'idle') return;
      clearTimeout(timer);
      listeners.delete(look);
      resolve();
    };
    const timer = setTimeout(() => {
      listeners.delete(look);
      reject(new RpcError(RPC.updateAbort, 'timeout', 'still updating'));
    }, IDLE_MS);
    listeners.add(look);
    look();
  });

// a planner update waiting for an open mowing job, started again without that wait: aborted first (nothing has changed
// before the switch), then the same once more with reset_jobs
export async function withoutJobWait(s: UpdateStatus) {
  const c = updating(s);
  if (!c || !s.revision) return;
  const back = goingBack(s);
  await abortUpdate();
  await idle();
  await (back ? rollBack(c.id, true) : startUpdate(c.id, {revision: s.revision, reset_jobs: true}));
}

// the steps of the update going on and the one it's at. Going back has nothing to check or unpack
export function runSteps(s: UpdateStatus): {steps: Step[]; now: number} {
  // (a part this app doesn't know counts as gated once it waits with a reason)
  const gated = UPDATE_GATED.includes(s.component ?? '') || (s.phase === 'waiting_gate' && !!s.reason);
  const steps: Step[] = [...(goingBack(s) ? [] : (['verifying', 'unpacking'] as const)), ...(gated ? (['waiting_gate'] as const) : []), 'switching', 'checking'];
  // (the others pass the gate without a wait)
  const at = s.phase === 'waiting_gate' && !gated ? 'switching' : s.phase;
  return {steps, now: Math.max(0, steps.indexOf(at as Step))};
}

// this app is older than the version needs
export const appTooOld = (a: Available | null) => !!a?.min_app && isNewer(a.min_app, APP_VERSION);

// os: why this app doesn't speak the api it names, null when it does or it doesn't say: another break (without one
// above max) or below min. only a note, the OS brings an app along that fits and the mower serves that one meanwhile
export function apiMisfit(a: Pick<Available, 'api' | 'api_break'> | null, own = OS_API): 'APP_API_BREAK' | 'OS_TOO_OLD' | null {
  if (!own || typeof a?.api !== 'number') return null;
  if (a.api < own.min) return 'OS_TOO_OLD';
  return (typeof a.api_break === 'number' ? a.api_break !== own.break : a.api > own.max) ? 'APP_API_BREAK' : null;
}

// the MowBite OS that runs and this app: why they don't fit, null where they do or it isn't known yet
export function runningMisfit(own = OS_API): 'APP_API_BREAK' | 'OS_TOO_OLD' | null {
  const i = knownSystemInfo();
  return isMowbiteOs(i) ? apiMisfit({api: i!.api ?? null, api_break: i!.api_break ?? null}, own) : null;
}

// the order the automatic update takes the parts in (masterplan 3.5)
const AUTO_ORDER = ['host', 'app', 'planner', 'os'];
// what the automatic update installs next, undefined when nothing is left for it
export const nextByItself = (s: UpdateStatus): Component | undefined =>
  AUTO_ORDER.flatMap((id) => s.components.filter((c) => c.id === id)).find((c) => c.available && !c.available.blocked && !appTooOld(c.available));

// within the night's window, by this device's clock (one that ends before it starts goes over midnight)
export function inWindow(auto: Auto, now = new Date()): boolean {
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const [from, to, at] = [minutes(auto.from), minutes(auto.to), now.getHours() * 60 + now.getMinutes()];
  return from <= to ? at >= from && at < to : at >= from || at < to;
}

// the automatic update started the one going on: on, within its window, and not started from here
export const runsByItself = (s: UpdateStatus, now = new Date()) => !startedHere(s) && s.auto.enabled && inWindow(s.auto, now);

// the short form of a revision (a commit)
export const shortRevision = (revision: string) => revision.slice(0, 7);

// a version in words: its number and the day it was built, MowBite OS only has the day, one without either its revision
export function versionLabel(v: Version): string {
  if (v.version && v.date) return tr('{v} of {day}', {v: v.version, day: numericDay(v.date)});
  if (v.version) return v.version;
  return v.date ? tr('Version from {day}', {day: numericDay(v.date)}) : shortRevision(v.revision);
}
// the same in short, for a button: MowBite OS's day without the year
export const versionName = (v: Version): string => v.version ?? (v.date ? shortDay(v.date) : shortRevision(v.revision));

// a part and its version for a heading, "MowBite Planner 1.3.2" or "MowBite OS of 03/11/2026"
export const partVersion = (name: string, v: Version): string =>
  !v.version && v.date ? tr('{name} from {day}', {name, day: numericDay(v.date)}) : `${name} ${versionName(v)}`;

// a version within a sentence: its number, MowBite OS's as "the version of 03/11/2026"
export const versionInText = (v: Version): string =>
  !v.version && v.date ? tr('the version from {day}', {day: numericDay(v.date)}) : versionName(v);
