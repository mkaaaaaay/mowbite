import {useSyncExternalStore} from 'react';
import {numericDay, shortDay} from './dates';
import {tr, type Lang} from './i18n';
import {knownSystemInfo, isMowbiteOs} from './mowerOs';
import {onTopic} from './mqttClient';
import {RPC, TOPIC, UPDATE_GATED} from './openmower';
import {callCommand, callRpc, RpcError} from './rpc';
import {keptRestart, tellRestart} from './systemRestart';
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
  // update.news has something to tell of it (api 120 on)
  news?: boolean;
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
// how long a restart of the mower takes, in s: it's back, from when it takes longer than usual, and from when only the
// battery helps
export interface RebootTimes {
  expected_s: number;
  guide_after_s: number;
  battery_after_s: number;
}
// into another system: also how long the new one has to come up
export interface RestartTimes extends RebootTimes {
  check_s: number;
}
// the kernel of a Tron (api 115): a row like a part's, its revision the release (uname -r). Only installed from the
// app, after its question
export interface Kernel extends Component {
  // boot: the fixed one the installer wrote, recovery: one the app installed
  slot: 'boot' | 'recovery';
  // the maker's kernel is still there to start from, an update takes its place
  vendor_exit: boolean;
  // what the mower goes without after the way back, with why: {feature: reason} (api 145), missing from an older host
  previous_features_off?: Record<string, string>;
  // the last one that didn't stay (its release empty when it was lost), until the next that does
  fallback: {reason: string; release: string; t: number} | null;
  times: RestartTimes;
  // right before a restart (lib/systemRestart)
  restart: {at: number; slot: 'boot' | 'recovery'} | null;
}
// the base system of a Tron, what MowBite OS runs on (api 126): a row like the kernel's, its revision the id of a package
// or INSTALLER for the one the installer wrote
export interface Base extends Omit<Component, 'crashes_since_install'> {
  // the last one that didn't stay, until the next that does
  fallback: {reason: string; revision: string; t: number} | null;
  times: RestartTimes;
  restart: {at: number; system: 'new' | 'before'} | null;
}
export const INSTALLER = 'installer';
// both of them as the app shows them
export type SystemId = 'base' | 'kernel';
// why one the mower left by itself is held back
export const FELL_BACK: Record<SystemId, string> = {base: 'BASE_FELL_BACK', kernel: 'KERNEL_FELL_BACK'};
export interface System extends Component {
  id: SystemId;
  // the one of the installer runs, there is none before it
  fixed: boolean;
  vendorExit: boolean;
  // what the mower goes without after the way back
  previousOff: string[];
  fallback: Base['fallback'];
  times: RestartTimes;
  // fresh: into the new one, else back into the one before
  restart: {at: number; fresh: boolean} | null;
}
export type Phase = 'idle' | 'verifying' | 'unpacking' | 'waiting_gate' | 'switching' | 'checking';
export type Step = Exclude<Phase, 'idle'>;
export interface Last {
  result: 'installed' | 'rolled_back' | 'refused' | 'aborted' | 'failed';
  reason: string | null;
  message: string;
  revision: string | null;
  component: string;
  // the part's name (api 115 on)
  name?: string;
  t: number;
  // with reason BATTERY_LOW
  battery_percentage?: number;
  limit?: number;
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
  // true for the whole look, the index and every bundle
  downloading: boolean;
  // the bundle on its way, null without one
  download?: {component: string; revision: string; version: string | null; bytes: number; size: number; percent: number; resumed: boolean} | null;
  result?: OriginResult;
  // for the log, english
  message?: string | null;
  checked_at?: number;
  index_serial?: number;
  index_date?: number | null;
}
// everything there is, installed one after the other by the mower itself (update.start_all, api 153). Between two parts the
// phase is idle, more may come as it goes on
export interface ChainPart {
  id: string;
  revision: string | null;
  state: 'waiting' | 'running' | 'installed' | 'rolled_back' | 'refused' | 'aborted' | 'failed';
  // why it wasn't installed
  reason: string | null;
}
export interface Chain {
  running: boolean;
  t: number;
  // why it ended before its last part
  reason: string | null;
  parts: ChainPart[];
}
export interface UpdateStatus {
  phase: Phase;
  component: string | null;
  revision: string | null;
  // why the gate waits
  reason: string | null;
  // with reason SCHEDULED_START: when the plan starts (unix s, api 55 on)
  at?: number | null;
  // in verifying and unpacking: how far, 0 to 100, and the bytes so far (api 55 on). in checking how much of its time is
  // over (api 138 on), null before the first good answer; how it ended says last alone
  percent?: number | null;
  bytes?: number | null;
  // with reason BATTERY_LOW: the charge and what the update of a kernel or a base system asks for, in %
  battery_percentage?: number;
  limit?: number;
  components: Component[];
  // null or absent on a mower that takes no kernel from the app
  kernel?: Kernel | null;
  // a Tron held still for a kernel that isn't confirmed, also with phase idle or kernel null (api 116 on)
  kernel_trial_hold?: boolean;
  // the same two for its base system (api 126 on)
  base?: Base | null;
  base_trial_hold?: boolean;
  // the last one, null before the first, absent on an older host
  chain?: Chain | null;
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
// how often the mower told it by itself
let told = 0;
let listening = false;
const listeners = new Set<() => void>();

// one row for both, held back too when the mower left the new one by itself after its update was over
function system(row: Kernel | Base, own: Pick<System, 'id' | 'fixed' | 'vendorExit' | 'previousOff' | 'fallback' | 'restart'>): System {
  const {available: a} = row;
  const f = own.fallback;
  const left = !!a && !a.blocked && f?.revision === a.revision;
  const available = left ? {...a, blocked: {reason: FELL_BACK[own.id], result: 'rolled_back' as const, t: f!.t}} : a;
  return {crashes_since_install: 0, ...row, ...own, available};
}
const baseRow = (b: Base): System =>
  system(b, {
    id: 'base',
    fixed: b.running?.revision === INSTALLER,
    vendorExit: false,
    previousOff: [],
    fallback: b.fallback,
    restart: b.restart && {at: b.restart.at, fresh: b.restart.system === 'new'},
  });
// (a kernel has no number, its release is what it's called by)
const named = <V extends Version | null>(v: V): V => v && {...v, version: v.version ?? v.revision};
const kernelRow = (k: Kernel): System =>
  system(
    {...k, running: named(k.running), previous: named(k.previous), available: named(k.available)},
    {
      id: 'kernel',
      fixed: k.slot === 'boot',
      vendorExit: k.vendor_exit,
      previousOff: Object.keys(k.previous_features_off ?? {}),
      fallback: k.fallback && {reason: k.fallback.reason, revision: k.fallback.release, t: k.fallback.t},
      restart: k.restart && {at: k.restart.at, fresh: k.restart.slot === 'recovery'},
    },
  );
// the systems under MowBite OS that this mower takes from the app
export const systemsOf = (s: UpdateStatus): System[] => [...(s.base ? [baseRow(s.base)] : []), ...(s.kernel ? [kernelRow(s.kernel)] : [])];
export const asSystem = (c: Component | undefined): System | undefined => (c && 'times' in c ? (c as System) : undefined);

// keeps a status, false for anything else
function take(status: unknown): boolean {
  const s = status as UpdateStatus | null;
  if (!s || typeof s.phase !== 'string' || !Array.isArray(s.components) || !s.auto) return false;
  seen = {status: s, at: Date.now() / 1000};
  tellRestart(systemsOf(s));
  watchLook();
  listeners.forEach((l) => l());
  return true;
}

function subscribe(l: () => void) {
  if (!listening) {
    listening = true;
    onTopic(TOPIC.updateStatus, (payload) => {
      try {
        if (take(JSON.parse(payload.toString()))) told++;
      } catch {}
    });
  }
  listeners.add(l);
  return () => void listeners.delete(l);
}

// one held back isn't counted, it's only installed when asked
export const installable = (c: Component) => !!c.available && !c.available.blocked;

export const useUpdateStatus = (): Seen | null => useSyncExternalStore(subscribe, () => seen, () => null);
export const useSystemRestart = () => useSyncExternalStore(subscribe, keptRestart, () => null);

// every call names the app's version: the automatic update leaves out what needs a newer app than the one seen last.
// command: sent only while connected, never later after a reconnect (a start or rollback). What the mower told by itself
// while the answer was on its way is as new or newer, the answer isn't shown then
const call = (method: string, params: object = {}, command = false) => {
  const p = {...params, app_version: APP_VERSION};
  const before = told;
  return (command ? callCommand<UpdateStatus>(method, p, 10000) : callRpc<UpdateStatus>(method, p)).then((s) => {
    if (told === before) take(s);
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

// what a release brings, plain text with one thing a line
export interface News extends Version {
  notes: Record<Lang, string>;
}
export const newsLines = (n: News, lang: Lang): string[] =>
  n.notes[lang]
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
// the releases after the one running up to the one there is for a part (revision), the newest first. null: the mower has another one by
// now, its status comes
export async function loadNews(component: string, revision: string): Promise<News[] | null> {
  const r = await callRpc<{revision: string | null; news: News[]}>(RPC.updateNews, {component, app_version: APP_VERSION});
  return r.revision === revision ? r.news : null;
}

export const askUpdateStatus = () => call(RPC.updateStatus);

// a look for updates asked for here, until the mower says how it ended: the answer of update.check comes right away and still
// has the state before. Kept here, the page may be left or drawn anew meanwhile
interface Look {
  // when the one before was, by the mower's clock like the end waited for
  last: number | null;
  late: boolean;
}
let asked: Look | null = null;
let lateTimer: ReturnType<typeof setTimeout> | undefined;
// without a release index on the net the mower only looks at its inbox, done with its answer (s)
let inboxAt: number | null = null;
// how long it may take to begin or to say how it ended, not counting the download itself (ms)
const LOOK_MS = 20000;
const pendingLook = (o: Origin | undefined) => !!asked && (o?.checked_at ?? null) === asked.last;
const waitsForLook = (o: Origin | undefined) => pendingLook(o) && !asked!.late && !o?.downloading;
function setLook(l: Look | null) {
  asked = l;
  watchLook();
  listeners.forEach((f) => f());
}
function watchLook() {
  if (!waitsForLook(seen?.status.origin)) {
    clearTimeout(lateTimer);
    lateTimer = undefined;
  } else lateTimer ??= setTimeout(() => setLook({...asked!, late: true}), LOOK_MS);
}
export async function checkUpdates() {
  const o = seen?.status.origin;
  if (o?.url) setLook({last: o.checked_at ?? null, late: false});
  try {
    await call(RPC.updateCheck);
    inboxAt = Date.now() / 1000;
  } catch (e) {
    setLook(null);
    throw e;
  }
}
// how the look goes. said: why the last one can't tell that everything is up to date, at: when the last good one was (s)
export function useUpdateSearch(): {running: boolean; said: {text: string; bad: boolean} | null; at: number | undefined} {
  const o = useUpdateStatus()?.status.origin;
  useSyncExternalStore(subscribe, () => asked, () => null);
  if (!o?.url) return {running: false, said: null, at: inboxAt ?? undefined};
  if (o.downloading || waitsForLook(o)) return {running: true, said: null, at: undefined};
  if (pendingLook(o)) return {running: false, said: {text: tr(ORIGIN_TEXT.failed), bad: true}, at: undefined};
  return o.result === 'ok' ? {running: false, said: null, at: o.checked_at} : {running: false, said: o.result ? netLook(o) : null, at: undefined};
}
// reset_jobs (planner only): not waiting for an open mowing job. confirm (kernel and base system only, they refuse without):
// their question was answered here
export interface UpdateOpts {
  reset_jobs?: true;
  confirm?: true;
}
// the newest version of a part, or the one named
export const startUpdate = (component: string, opts: UpdateOpts & {revision?: string} = {}) =>
  call(RPC.updateStart, {component, ...opts}, true).then(started);
// everything that isn't held back, confirm: its question was answered here
export const startAllUpdates = () => call(RPC.updateStartAll, {confirm: true}, true).then(started);
export const abortUpdate = () => call(RPC.updateAbort);
export const rollBack = (component: string, opts: UpdateOpts = {}) => call(RPC.updateRollback, {component, ...opts}, true).then(started);
export const setAutoUpdate = (auto: Partial<Auto>) => call(RPC.updateSetAuto, auto);
// stable releases only or previews too, the mower then looks on the net again
export const setChannel = (channel: Channel) => call(RPC.updateSetChannel, {channel});

// the last look on the net in words, when it was (not while it looks or before the first) and whether it went wrong
export function netLook(o: Origin): {text: string; at?: number; bad: boolean} {
  if (o.downloading) return {text: tr('Checking online now…'), bad: false};
  if (!o.result || o.checked_at === undefined) return {text: tr('Not checked online yet.'), bad: false};
  return {text: tr(ORIGIN_TEXT[o.result] ?? ORIGIN_TEXT.failed), at: o.checked_at, bad: !ORIGIN_FINE.has(o.result)};
}

// the parts and the systems under them, whose rows the status keeps apart
export const partsOf = (s: UpdateStatus): Component[] => [...s.components, ...systemsOf(s)];
const partOf = (s: UpdateStatus, id: string | null) => partsOf(s).find((c) => c.id === id);

// the part the update going on is for
export const updating = (s: UpdateStatus) => (s.phase === 'idle' ? undefined : partOf(s, s.component));

// the installer's kernel or base system runs and has this revision: once the mower went back to it, it names none before it
const onFixed = (c: Component | undefined, revision: string | null) => !!asSystem(c)?.fixed && c!.running?.revision === revision;
// the base system of an earlier package runs again: it has another one before it, but it isn't on trial
const onBaseBefore = (s: UpdateStatus) => s.component === 'base' && !s.base_trial_hold && s.base?.running?.revision === s.revision;

// the update going on leads back to the version before, not on to a new one. without a revision to the one MowBite OS
// brings along
export const goingBack = (s: UpdateStatus) =>
  s.phase !== 'idle' && (!s.revision || updating(s)?.previous?.revision === s.revision || onFixed(updating(s), s.revision) || onBaseBefore(s));

// the version the update going on leads to
export function runTarget(s: UpdateStatus): Version | undefined {
  const c = updating(s);
  return [c?.available, c?.previous, c?.running].find((v) => v?.revision === s.revision) ?? undefined;
}

// the last one went back by hand: that ends as installed too, the version left is then the one held back
export function wentBackByHand(s: UpdateStatus): boolean {
  if (s.last?.result !== 'installed') return false;
  const c = partOf(s, s.last.component);
  if (onFixed(c, s.last.revision)) return true;
  // (a kernel only goes back to the fixed one)
  return c?.id !== 'kernel' && c?.available?.blocked?.reason === 'ROLLED_BACK_BY_HAND';
}

// what a Tron is held still for until it is confirmed, one at a time
export const onTrial = (s: UpdateStatus): SystemId | null => (s.base_trial_hold ? 'base' : s.kernel_trial_hold ? 'kernel' : null);
// held still after the update of it failed: the mower still has to restart into the one before
export const systemReturns = (s: UpdateStatus) => {
  const id = onTrial(s);
  return !!id && s.phase === 'idle' && s.last?.component === id && s.last.result === 'failed';
};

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
  await (back ? rollBack(c.id, {reset_jobs: true}) : startUpdate(c.id, {revision: s.revision, reset_jobs: true}));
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
export const runsByItself = (s: UpdateStatus, now = new Date()) => !startedHere(s) && !s.chain?.running && s.auto.enabled && inWindow(s.auto, now);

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

// a kernel of the maker's, by its name: MowBite's end on it
export const makersKernel = (id: string, v: Version): boolean => id === 'kernel' && !v.revision.endsWith('-mowbite');

// what the mower goes without after the way back, in words and in this order; one the app doesn't know is left out. The
// watchdog (watchdog_reboot) has a sentence of its own
const LOST: Record<string, string> = {
  remote: 'Remote access',
  repeater: 'Wi-Fi extender',
  cellular_vpn: 'VPN over mobile data',
  cellular: 'Mobile data and SMS',
};
export const lostText = (off: string[]): string =>
  Object.keys(LOST)
    .filter((k) => off.includes(k) && !(k === 'cellular_vpn' && off.includes('cellular')))
    .map((k) => tr(LOST[k]))
    .join(', ');

// a version within a sentence: its number, MowBite OS's as "the version of 03/11/2026"
export const versionInText = (v: Version): string =>
  !v.version && v.date ? tr('the version from {day}', {day: numericDay(v.date)}) : versionName(v);
