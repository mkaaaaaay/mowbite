import {clock, dayClock, nearClock, numericDay} from './dates';
import {fresh} from './fresh';
import {fmt, tr} from './i18n';
import {apiBase, mowerFetch} from './mowers';
import type {Platform} from './setup';
import {bareUrl} from './text';
import {bareVersion, compareVersions, containerFetch} from './updates';

// the MowBite Updater on the mower (github.com/mkaaaaaay/mowbite-updater), through the container's cgi-bin/update: the
// channel of each part and whether it updates by itself, what runs and whether there's something new, updating a part
// now, and what it did. without the updater the container answers {}

// a part it looks after, by its id: openmower, mowbite, planner, xtechapp, openmowerapp or c_<container> for a labelled app
export type Part = string;
export const PART_NAMES: Record<string, string> = {
  mowbite: 'MowBite',
  openmower: 'OpenMower',
  planner: 'MowBite Planner',
  updater: 'MowBite Updater',
};

// each part's channel (<id>: beta or stable, OpenMower's tag: edge, latest or what its .env has) and whether it updates
// by itself (<id>_auto: 1 or 0), and when
export interface UpdateConf {
  at: string; // HH:MM, the mower's time
  days: string; // daily, or the weekdays 1-7 (monday 1) with commas
  [key: string]: string | number;
}

// what can go to make room: images nothing uses (with the room each frees for real) and the build cache
export type RoomKind = 'rollback' | 'planner' | 'old' | 'dangling' | 'unused';
export interface RoomItem {
  id: string;
  bytes: number;
  refs: string; // its tags, comma separated, or - for an image without one
  kind: RoomKind;
}

// what it looks after: MowBite, OpenMower, the planner and any app labelled mowbite.update=on
export interface UpdatePart {
  id: string;
  name: string;
  kind: string;
  container: string;
  gate: string;
}

export interface UpdateState {
  conf: UpdateConf;
  parts?: UpdatePart[];
  requested: boolean;
  status: Record<string, string>;
  room?: {items: RoomItem[]; cache: number};
  log: string[];
  // seconds the container's clock (the mower's) is ahead of this device's, 0 from one that doesn't say
  skew?: number;
}

// now by the mower's clock, the updater's times count by it (s)
export const mowerNow = (s: UpdateState | null | undefined) => Date.now() / 1000 + (s?.skew ?? 0);

const endpoint = () => apiBase() + '/cgi-bin/update';

// where the browser finds the updater's page: as MowBite's container says (UPDATER_URL, the mower it talks mqtt to),
// else on the same host as MowBite (it runs on the mower)
export async function updaterWhere(): Promise<string | null> {
  try {
    const res = await mowerFetch(`${endpoint()}?where`, {cache: 'no-store'});
    if (!res.ok) return null;
    const url = bareUrl(await res.text());
    return /^https?:\/\/[^\s"'<>]+$/.test(url) ? url : null;
  } catch {
    return null;
  }
}

async function askUpdate(signal?: AbortSignal): Promise<UpdateState | null> {
  const res = await containerFetch(endpoint(), {cache: 'no-store', signal});
  if (!res?.ok) return null;
  const s = (await res.json()) as UpdateState;
  const at = Number(res.headers.get('X-Now'));
  return s?.conf ? {...s, skew: at > 0 ? at - Date.now() / 1000 : 0} : null;
}
// maxAge: how old an answer to somebody else on the page may be (ms)
export const loadUpdate = (signal?: AbortSignal, maxAge = 0) => fresh('update', () => askUpdate(signal), maxAge);

async function post(query: string, body = ''): Promise<void> {
  const res = await mowerFetch(`${endpoint()}?${query}`, {method: 'POST', body});
  if (!res.ok || (await res.text()).trim() !== 'ok') throw new Error(tr('failed'));
}

// only what changed: a value shown but never set (OpenMower's channel from its .env) stays unset
export const saveUpdateConf = (patch: Record<string, string | number>) =>
  post(
    'conf',
    Object.entries(patch)
      .map(([k, v]) => `${k} ${k.endsWith('_auto') ? (v ? 1 : 0) : v}`)
      .join('\n') + '\n',
  );

// one part, or all of them
export const requestUpdate = (part?: Part) => post(part ? `now=${part}` : 'now');
// an app back to the version that ran before its last update
export const requestBack = (part: Part = 'mowbite') => post(`back=${part}`);
export const requestCheck = () => post('check');
// the updater itself, to its newest version
export const requestSelf = () => post('self');
export const requestRoom = () => post('room');
// OpenMower without a copy of the version that runs, only when its status offers it (openmower_nokeep yes)
export const requestNoKeep = (part: Part) => post(`nokeep=${part}`);
// MowBite OS in OpenMower's place (os) or back to OpenMower (openmower), only when its status offers it (os_switch)
export const requestSwitch = (to: 'os' | 'openmower') => post(`switch=${to}`);
// a calibration's values into OpenMower's mower_params.yaml, lines "<path> <value>" from its list (calib_paths), or the
// file before the last one back
export const requestCalib = (lines: string) => post('calib', lines);
export const requestCalibBack = () => post('calib=back');
// OpenMower's sounds into its mower_params.yaml, lines "enabled|volume|language <value>" while it offers them (sound_values)
export const requestSound = (lines: string) => post('sound', lines);
// OpenMower's mode for its next start into its mower_params.yaml, nothing restarted, while it says what the file has
// (mode_value)
export const requestMode = (mode: number) => post('mode', `automatic_mode ${mode}`);
// what the updater did with the last request to write into mower_params.yaml (calib, sound, mode), with why. same: the
// file had the mode already
export interface RequestState {
  what: 'written' | 'same' | 'back' | 'refused' | 'waiting' | 'error';
  at: number;
  why: string | null;
}
export function readState(s: string | undefined): RequestState | null {
  const [what, at, why] = (s ?? '').split(' ');
  if (!['written', 'same', 'back', 'refused', 'waiting', 'error'].includes(what) || !Number.isFinite(+at)) return null;
  return {what: what as RequestState['what'], at: +at, why: why || null};
}
// the answer to a request: the state once it differs from the one before it (null without a request), not by its time
export const answerTo = (s: string | undefined, before: string | null) => (before === null || (s ?? '') !== before ? readState(s) : null);

const SINCE_TAPPED =
  'not restarted: since you tapped, OpenMower was paused or its mode was changed. After a restart, the mower could have started moving on its own. Tap again if you want to restart anyway.';

// left alone because OpenMower could set off by itself after the restart. change: one for mower_params.yaml, sent again it's
// done anyway. update: one it was to install by itself, with "Update" it's installed anyway
// ask: before a restart by hand (lookHeld), asked: it came up between that and the restart
const HELD: Record<string, {change: string; update: string; ask: string; asked: string}> = {
  paused: {
    change:
      'Not written: OpenMower is in automatic mode and paused or may be waiting because of rain. A restart would clear that, and the mower could start moving on its own. Send the change again to apply it anyway.',
    update:
      'not started automatically: OpenMower is in automatic mode and paused or may be waiting because of rain. A restart would clear that, and the mower would start moving on its own. Tap "Update" to install anyway.',
    ask: 'OpenMower is in automatic mode and paused, or may be waiting because of rain. The restart will end that, and the mower can then start moving on its own.',
    asked: SINCE_TAPPED,
  },
  params: {
    change: "Not written: couldn't read whether OpenMower is paused. A restart would end a pause, and the mower could start moving on its own. Send the change again to apply it anyway.",
    update:
      'not started automatically: couldn\'t read whether OpenMower is paused. A restart would end a pause, and the mower could start moving on its own. Tap "Update" to install anyway.',
    ask: "Couldn't check whether OpenMower is paused. The restart will end any pause, and the mower can then start moving on its own.",
    asked: "not restarted: right before the restart, couldn't check whether OpenMower is paused. Tap again if you want to restart anyway.",
  },
  automatic: {
    change:
      "Not written: OpenMower's configuration is set to automatic mode, but the mower is currently in a different mode. After a restart, the mower could start moving on its own. Send the change again to apply it anyway.",
    update:
      'not started automatically: OpenMower\'s configuration is set to automatic mode, but the mower is currently in a different mode. After a restart, the mower could start moving on its own. Tap "Update" to install anyway.',
    ask: "OpenMower's configuration is set to automatic mode, but the mower is currently in a different mode. After the restart, the mower can start moving on its own.",
    asked: SINCE_TAPPED,
  },
};

// what "update all" updates: the parts with something new, OpenMower not without firmware on the board
export const partsWithNews = (s: UpdateState): UpdatePart[] =>
  partsOf(s).filter((p) => !(p.kind === 'openmower' && noFirmware(s)) && p.kind !== 'local' && p.kind !== 'os' && isNew(partInfo(s, p.id).available));

// whether a request ("now:<part>", "now:all", ...) restarts OpenMower: one of its own, or all of them with something new
// for it. not while it's missing, there's no pause to end then
export function restartsOpenMower(s: UpdateState, word: string): boolean {
  const om = partsOf(s).find((p) => p.kind === 'openmower');
  if (!om || missingOf(s)) return false;
  if (word === 'now:all') return partsWithNews(s).includes(om);
  return [`now:${om.id}`, `back:${om.id}`, `nokeep:${om.id}`].includes(word);
}

// what a restart of OpenMower by hand would end: the updater looks when asked and says so with the time
// (openmower_held "<why> <unix s>"). none: nothing, params: it can't tell, or no word from it in time (an older updater,
// without held in its status, or an older container doesn't know the question)
export type Held = 'none' | 'paused' | 'automatic' | 'params';
export const HELD_WAIT = 40_000;
export const heldText = (why: Held) => tr(HELD[why]?.ask ?? HELD.params.ask);
export async function lookHeld(signal: AbortSignal): Promise<Held> {
  let over = false;
  const status = () =>
    loadUpdate(signal).then(
      (s) => s?.status,
      () => undefined,
    );
  const look = async (): Promise<Held> => {
    // (its last word right before the question: a page left open for long shows an old one)
    const first = await status();
    if (!first?.held) return 'params';
    await post('held');
    while (!over && !signal.aborted) {
      await new Promise((r) => setTimeout(r, 1500));
      const now = (await status())?.openmower_held;
      if (!now || now === first.openmower_held) continue;
      const why = now.split(' ')[0];
      return why === 'none' || why in HELD ? (why as Held) : 'params';
    }
    return 'params';
  };
  const late = new Promise<Held>((r) => setTimeout(() => r('params'), HELD_WAIT));
  return Promise.race([look().catch((): Held => 'params'), late]).finally(() => (over = true));
}

// for a change it turned down with a why nobody has words for, and one it didn't take at all
export const wroteNothing = (why: string | null) => tr('The updater wrote nothing: {why}', {why: (why ?? '').replace(/_/g, ' ')});
export const notTaken = () =>
  tr("Not saved: the updater didn't accept the change. If MowBite or the updater on the mower is older than this app, update it first.");

// that state in a line; refused: the words for a why of its own, else the why as it came
interface StateLine {
  what: 'asked' | RequestState['what'];
  why: string | null;
  chip: string;
  text: string;
  tone: 'fair' | 'good' | 'poor';
}
export function stateLine(said: string | undefined, asked: string | null, docked: boolean, refused: (why: string) => string | null): StateLine | null {
  const fresh = answerTo(said, asked);
  const time = fresh ? clock(fresh.at) : '';
  // OpenMower takes the gyro's zero from its first seconds, moved then the mower turns by itself afterwards
  const still = tr("Don't touch the mower in the dock until OpenMower has restarted: in its first seconds OpenMower calibrates the gyro.");
  if (!fresh)
    return asked !== null
      ? {
          what: 'asked',
          why: null,
          chip: tr('requested'),
          text: `${docked ? tr('The updater applies it within the next minute.') : tr('The updater writes them to mower_params.yaml once the mower is idle in the dock.')} ${still}`,
          tone: 'fair',
        }
      : null;
  switch (fresh.what) {
    case 'waiting':
      return {
        what: fresh.what,
        why: fresh.why,
        chip: tr('waiting'),
        text: `${tr('Takes effect after OpenMower restarts. The updater does that by itself once the mower is idle in the dock.')} ${still}`,
        tone: 'fair',
      };
    case 'written':
      return {what: fresh.what, why: fresh.why, chip: tr('in effect'), text: tr('Restarted, in effect since {time}.', {time}), tone: 'good'};
    case 'back':
      return {what: fresh.what, why: fresh.why, chip: tr('in effect'), text: tr('Reverted, OpenMower restarted at {time}.', {time}), tone: 'good'};
    case 'refused':
      return {
        what: fresh.what,
        why: fresh.why,
        chip: tr('not written'),
        text: (fresh.why && refused(fresh.why)) || wroteNothing(fresh.why),
        tone: 'poor',
      };
    default: {
      const held = HELD[fresh.why ?? ''];
      return {
        what: fresh.what,
        why: fresh.why,
        chip: tr('not written'),
        text: held
          ? tr(held.change)
          : fresh.why === 'not_docked'
            ? tr("The mower wasn't idle in the dock within 30 minutes, nothing was written. Try again once it's in the dock.")
            : fresh.why === 'not_running'
              ? tr("OpenMower didn't start with the new values, the old ones apply again.")
              : fresh.why === 'hold'
                ? tr('The updater could not pause the schedule, nothing was written.')
                : wroteNothing(fresh.why),
        tone: held ? 'fair' : 'poor',
      };
    }
  }
}

// one image from the list, all of them, or the build cache
export const freeRoom = (what: {id: string} | 'all' | 'cache') => post(typeof what === 'string' ? `free=${what}` : `free=img:${what.id}`);

// what an image in the list is, in words
export const roomLabel = (item: RoomItem) => (item.refs === '-' ? tr('an image without a name') : item.refs.split(',').join(', '));
export function roomNote(item: RoomItem): string {
  switch (item.kind) {
    case 'rollback':
      return tr('the state before an update, kept to go back to');
    case 'planner':
      return tr('an older version of the planner, kept to go back to');
    case 'old':
      return tr('an older version kept to go back to');
    case 'dangling':
      return tr('left over, nothing uses it');
    default:
      return tr('not used by any container');
  }
}
// kept to go back to (the updater's rb-, previous, keep-, the planner's before-): deleted one at a time, never with the rest
const WAY_BACK = ['rollback', 'planner'];
// what "delete all" takes: the rest
export const roomLoose = (s: UpdateState) => (s.room?.items ?? []).filter((i) => !WAY_BACK.includes(i.kind));
export const roomTotal = (items: RoomItem[]) => items.reduce((n, i) => n + i.bytes, 0);
export const size = (bytes: number) => (bytes >= 1e9 ? `${fmt(bytes / 1e9, 1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(0, Math.round(bytes / 1e3))} kB`);

// a time it noted (looking, taken: since when) within the last hour, null when there's none
const notedAt = (s: UpdateState, key: string, now: number) => {
  const t = Number((s.status[key] ?? '').split(' ')[0]);
  return t > 0 && now - t < 3600 ? t : null;
};
// since when it looks for updates, null when it doesn't
export const lookingSince = (s: UpdateState, now = mowerNow(s)) => notedAt(s, 'looking', now);
// the requests it took and works on, as it notes them (taken: "<since> now:<part> back:<part> self free:img check ..."),
// until its run shows or it's done
export function taken(s: UpdateState, now = mowerNow(s)): {since: number; what: string[]} | null {
  const since = notedAt(s, 'taken', now);
  const what = (s.status.taken ?? '').split(' ').slice(1);
  return since !== null && what.length ? {since, what} : null;
}
// it's on something: a request waiting or taken, a run, its restart on a new version or a look for updates
export const working = (s: UpdateState, now = mowerNow(s)) =>
  s.requested || s.status.result === 'running' || !!taken(s, now) || !!selfInfo(s, now)?.restarting || lookingSince(s, now) !== null;
// it writes "alive" every minute and with each step of an update, a big download or a build can take a while longer,
// so can a look for updates or a request it took
export function updaterAlive(s: UpdateState | null, now = mowerNow(s)): boolean {
  if (!s) return false;
  const since = now - Number(s.status.alive ?? 0);
  return since < 300 || ((s.status.result === 'running' || notedAt(s, 'looking', now) !== null || notedAt(s, 'taken', now) !== null) && since < 3600);
}
// since when it hasn't given a sign of life, null when it never did
export const silentSince = (s: UpdateState) => (/^\d+$/.test(s.status.alive ?? '') ? when(s.status.alive) : null);

// what it does right now, for the bar: the part, the step, its percent (null: no telling, the bar moves without one),
// since when, and of unpacking and building how many of how many. only while a run goes on
const STEPS = ['prepare', 'download', 'extract', 'build', 'firmware', 'restart', 'wait', 'back', 'data', 'stop', 'drop', 'start', 'export'] as const;
export type Step = (typeof STEPS)[number];
export interface Progress {
  part: Part;
  step: Step;
  pct: number | null;
  since: number;
  done?: number;
  of?: number;
  // the board's firmware: the one before goes on again
  old?: boolean;
}

// firmware going onto the mower's board with OpenMower: the new one, or the one before again on the way back
// (openmower_fw_put "new|old <the new firmware> <the one before>", until one of them is seen running)
const firmwarePut = (s: UpdateState) => (s.status.openmower_fw_put ?? '').split(' ')[0];
// neither of them runs there: the mower can't drive until one does, updates of OpenMower wait
export const noFirmware = (s: UpdateState) => !!firmwarePut(s) && !s.status.pending_openmower && s.status.result !== 'running';

export function progressOf(s: UpdateState): Progress | null {
  if (s.status.result !== 'running') return null;
  const [part, step, pct, since, done, of] = (s.status.progress ?? '').split(' ');
  if (!/^[a-z][a-z0-9_]*$/.test(part ?? '') || !STEPS.includes(step as Step)) return null;
  const n = (x: string | undefined) => (x && /^\d+$/.test(x) ? Number(x) : undefined);
  const p = n(pct);
  return {part: part as Part, step: step as Step, pct: p === undefined ? null : Math.min(100, p), since: n(since) ?? 0, done: n(done), of: n(of), old: firmwarePut(s) === 'old'};
}

// the parts of the run going on now, in their order
export const runParts = (s: UpdateState): Part[] => (s.status.result === 'running' ? (s.status.run_parts ?? '').split(' ').filter(Boolean) : []);

export function stepLabel(p: Progress): string {
  switch (p.step) {
    case 'prepare':
      return tr('Getting ready');
    case 'download':
      return tr('Downloading');
    case 'extract':
      return tr('Unpacking');
    case 'build':
      return tr('Building');
    case 'firmware':
      return p.old ? tr('Installing the previous firmware') : tr('Installing the firmware');
    case 'restart':
      return tr('Restarting');
    case 'wait':
      if (p.part === 'os') return tr('Waiting until MowBite OS answers');
      return p.part === 'openmower' ? tr('Waiting until OpenMower is idle again') : tr('Waiting for an answer');
    case 'back':
      return tr('Going back to the previous version');
    case 'data':
      return tr('Restoring its data');
    // (MowBite OS in OpenMower's place)
    case 'stop':
      return tr('Stopping OpenMower');
    case 'drop':
      return tr("Deleting OpenMower's version");
    case 'start':
      return tr('Starting MowBite OS');
    case 'export':
      return tr('Getting the map from MowBite OS');
  }
}

// a step once it's done
export function stepTitle(step: Step): string {
  switch (step) {
    case 'prepare':
      return tr('Prepared');
    case 'download':
      return tr('Downloaded');
    case 'extract':
      return tr('Unpacked');
    case 'build':
      return tr('Built');
    case 'firmware':
      return tr('Firmware installed');
    case 'restart':
      return tr('Restarted');
    case 'wait':
      return tr('Waited');
    case 'back':
      return tr('Back on the previous version');
    case 'data':
      return tr('Data restored');
    case 'stop':
      return tr('OpenMower stopped');
    case 'drop':
      return tr("OpenMower's version deleted");
    case 'start':
      return tr('MowBite OS started');
    case 'export':
      return tr('Map fetched');
  }
}

// the steps a run of a part goes through, the one it's on and whether it goes back: a pull downloads and unpacks, a
// build builds, the updater itself restarts on its new version, one taken back as asked (asked) goes back. a new
// version that doesn't come up goes back after the wait
export function runSteps(s: UpdateState, p: Progress, asked = false): {steps: Step[]; now: number; back: boolean} {
  // (all of them asked for, before the updater says which comes first)
  if (!p.part) return {steps: [p.step], now: 0, back: false};
  const steps: Step[] = asked ? ['back', 'restart', 'wait'] : stepsOf(s, p.part);
  if (p.step === 'data' && !steps.includes('back')) steps.push('back');
  if (!steps.includes(p.step)) steps.push(p.step);
  return {steps, now: steps.indexOf(p.step), back: steps.includes('back')};
}

function stepsOf(s: UpdateState, part: Part): Step[] {
  if (part === 'updater') return ['prepare', 'download', 'restart'];
  const kind = kindOf(s, part);
  if (kind === 'build' || kind === 'local') return ['prepare', 'build', 'restart', 'wait'];
  // (the board's firmware after OpenMower's download, and again on the way back)
  const put = part === 'openmower' ? firmwarePut(s) : '';
  if (put === 'old') return [s.status.pending_openmower ? 'back' : 'prepare', 'firmware', 'restart', 'wait'];
  return put ? ['prepare', 'download', 'extract', 'firmware', 'restart', 'wait'] : ['prepare', 'download', 'extract', 'restart', 'wait'];
}

// how far the step is: the percent or how many of how many
function far(p: Progress): string {
  if (p.step === 'extract' && p.of) return tr('{n} of {of} layers', {n: p.done ?? 0, of: p.of});
  if (p.step === 'build' && p.of) return tr('step {n} of {of}', {n: Math.min(p.of, (p.done ?? 0) + 1), of: p.of});
  if (p.pct !== null && p.step === 'download') return `${p.pct} %`;
  return '';
}
// how long since then as m:ss, empty when it isn't known (0)
export function elapsed(since: number, now = Date.now() / 1000): string {
  if (since <= 0) return '';
  const secs = Math.max(0, Math.round(now - since));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}
// under the bar: how far and how long the step has taken
export const stepDetail = (p: Progress, now = Date.now() / 1000) => [far(p), elapsed(p.since, now)].filter(Boolean).join(' · ');

const date = (d: string | undefined) => (d && /^\d{4}-\d\d-\d\d$/.test(d) ? numericDay(new Date(`${d}T12:00:00`).getTime() / 1000) : null);
const when = (t: string | undefined) => (t ? dayClock(Number(t)) : '?');
// a time it noted along (<part>_at), null when it didn't
const stamp = (t: string | undefined) => (t && /^\d+$/.test(t) ? when(t) : null);

// firmware: a new version of OpenMower that isn't compatible with the firmware on the mower's board
export type Availability = 'yes' | 'no' | 'switch' | 'failed' | 'unknown' | 'local' | 'firmware';
// something new to install: a newer version, or another channel picked
export const isNew = (a: Availability | null | undefined) => a === 'yes' || a === 'switch';

// what runs, with the day it was built when it's known
// the tags of OpenMower's channels and the updater's, by their names
const TAG_NAMES: Record<string, string> = {edge: 'Edge', latest: 'Release'};
export const tagName = (tag: string) => TAG_NAMES[tag] ?? tag;
const ofDay = (what: string, day: string | null) => (day ? tr('{v} of {day}', {v: what, day}) : what);

// a part's name in words
export const nameOf = (s: UpdateState, part: Part) => tr(partsOf(s).find((p) => p.id === part)?.name ?? PART_NAMES[part] ?? part);

// what it looks after, in its order, as the updater lists them
export const partsOf = (s: UpdateState): UpdatePart[] => s.parts ?? [];
// openmower, image (from a registry), build (from github), local (built from a copy here) or os (comes with the os)
export const kindOf = (s: UpdateState, part: Part): string => s.parts?.find((x) => x.id === part)?.kind ?? 'image';

export interface PartInfo {
  // what runs on the mower, in words, or null when the part isn't there
  running: string | null;
  // the same in short: the version alone, without one its day
  short: string | null;
  available: Availability | null;
  // the planner: built from github, from a local copy, or not there
  source?: 'github' | 'local' | 'none';
}

// a commit says nothing on its own, its day does
const commitShort = (commit: string | null, built: string | null) => (built ? tr('Version from {day}', {day: built}) : (commit ?? tr('state unknown')));

function availabilityOf(s: UpdateState, part: Part): Availability | null {
  const said = (s.status[`${part}_available`] ?? '').split(' ')[0];
  if (part === 'openmower' && ['yes', 'switch', 'failed'].includes(said) && s.status.openmower_needs?.endsWith(' yes')) return 'firmware';
  return ['yes', 'no', 'switch', 'failed', 'unknown', 'local'].includes(said) ? (said as Availability) : null;
}

// OpenMower's new version with the firmware it needs, both in one go on the updater's page (openmower_both "<the new
// firmware> <the one put on when it goes back>", openmower_line "<its version line> <the new one>")
export function bothOffer(s: UpdateState): {v: string; fw: string; old: string} | null {
  if (availabilityOf(s, 'openmower') !== 'firmware' || noFirmware(s)) return null;
  const [fw, old] = (s.status.openmower_both ?? '').split(' ').map(bareVersion);
  const channel = String(s.conf.openmower ?? '');
  return old ? {v: (s.status.openmower_line ?? '').split(' ')[1] || tagName(channel), fw, old} : null;
}

// firmware went onto the board in the last 3 days, with an update or on its way back
export function firmwareFresh(s: UpdateState, now = mowerNow(s)): boolean {
  const [state, why, , fw] = (s.status.openmower ?? '').split(' ');
  return (state === 'updated' ? !!fw : state === 'rolled_back' && why === 'both') && now - Number(s.status.openmower_at ?? 0) < 3 * 86400;
}

export function partInfo(s: UpdateState, part: Part): PartInfo {
  const [what, day] = (s.status[`${part}_running`] ?? '').split(' ');
  const built = date(day);
  const available = availabilityOf(s, part);
  const kind = kindOf(s, part);
  const same = (running: string | null) => ({running, short: running});
  if (kind === 'os') return {...same(tr('comes with OpenMowerOS itself (openmower update-os)')), available: null};
  if (kind === 'build' || kind === 'local') {
    const source = (kind === 'local' ? 'local' : s.status[`${part}_source`] || 'github') as PartInfo['source'];
    const commit = what && what !== '?' ? what.slice(0, 7) : null;
    const running = commit ? ofDay(tr('commit {c}', {c: commit}), built) : [tr('state unknown'), built && tr('built {d}', {d: built})].filter(Boolean).join(' · ');
    return {running, short: !commit && built ? tr('built {d}', {d: built}) : commitShort(commit && tr('commit {c}', {c: commit}), built), available, source};
  }
  if (!what || what === 'none') return {...same(null), available: null};
  // (OpenMower's update without a copy deleted the one that ran, the new one isn't there yet)
  if (what === 'missing') return {...same(tr("none, OpenMower isn't on the mower right now")), available};
  const running = ofDay(kind === 'openmower' ? tagName(what) : what, built);
  return {running, short: /\d\.\d/.test(what) ? what : running, available};
}

// what it did last with a part: in passing (ok), something to know (warn) or something that went wrong (error)
export type ResultLevel = 'ok' | 'warn' | 'error';
export interface PartResult {
  text: string;
  level: ResultLevel;
  // when, for a result whose words don't say it: from <part>_at, which an older updater doesn't write
  at: string | null;
}

// what it did last with a part, in words: "<state> <values>" as updater.sh writes them. up to date isn't said again,
// the badge says it
export function partResult(s: UpdateState, part: Part): PartResult | null {
  const [state, ...rest] = (s.status[part] ?? '').split(' ');
  const at = stamp(s.status[`${part}_at`]);
  const say = (text: string | null, level: ResultLevel, time = at): PartResult | null => (text ? {text, level, at: time} : null);
  const version = rest[1] ? ` (${rest[1]})` : '';
  // (the note on the firmware or on the version left out says it already)
  const said = availabilityOf(s, part);
  if (s.status[part] === 'skipped_failed' && (said === 'firmware' || said === 'failed')) return null;
  if (s.status[part] === 'error firmware' && said === 'firmware') return null;
  // (the note on the missing firmware too)
  if (part === 'openmower' && noFirmware(s)) return null;
  switch (state) {
    case 'updated':
      if (rest[2]) return say(tr('updated to {v} with firmware {fw}', {v: tagName(rest[1]), fw: bareVersion(rest[2])}), 'ok', at ?? when(rest[0]));
      return say(tr('updated {when}', {when: when(rest[0])}) + version, 'ok', null);
    case 'back':
      return say(tr('back to the previous version {when}', {when: when(rest[0])}) + version, 'ok', null);
    case 'data_back':
      // (put back by hand on the updater's page: what it had before is kept there too)
      return say(tr('its data from {when} restored, the state before it is backed up', {when: when(rest[1])}), 'ok', null);
    case 'local':
      return say(kindOf(s, part) === 'local' ? null : tr('runs an image built here, updated only when asked'), 'ok');
    case 'nospace': {
      const values = {need: rest[0] ?? '?', free: rest[1] ?? '?'};
      // (OpenMower keeps 1 GB to spare, an app a little, a build counts it in)
      const kind = kindOf(s, part);
      if (kind === 'openmower') return say(tr('not enough room on the mower: needs about {need} MB and 1 GB to spare, {free} MB free', values), 'warn');
      if (kind === 'build') return say(tr('not enough room on the mower: needs about {need} MB, {free} MB free', values), 'warn');
      return say(tr('not enough room on the mower: needs about {need} MB and some to spare, {free} MB free', values), 'warn');
    }
    case 'skipped_failed':
      return say(tr("this version failed to start before, waiting for the next one"), 'warn');
    case 'stable_older':
      return say(tr('stable {v} is older than the running version, which stays until a newer stable one is out', {v: rest[0] ?? '?'}), 'warn');
    case 'stopped':
      // (a build made anew on OpenMower's new version while stopped stays so, there's nothing newer then. one stopped
      // when its own update came was left as it is)
      return kindOf(s, part) === 'build' && (s.status[`${part}_available`] ?? '').split(' ')[0] === 'no'
        ? say(tr('stopped, it stays stopped as it was'), 'ok')
        : say(tr('not updated: the app is stopped right now'), 'warn');
    case 'replacing':
      return say(tr("OpenMower is being replaced: the previous version is deleted, the new one isn't running yet. The mower can't mow until then."), 'warn');
    case 'rolled_back':
      // (the updater itself writes its time along, OpenMower without a copy why it took the one before)
      return say(
        tr(ROLLED_BACK[rest[0]] ?? "The new version didn't start, the previous one is running again by itself. The new one is skipped, only the next version will be tried again.") +
          (rest.includes('data') ? ' ' + tr('The new version had changed its data format: the data is back to how it was before the update, the newer data is backed up.') : ''),
        'warn',
        at ?? (/^\d+$/.test(rest[0] ?? '') ? when(rest[0]) : null),
      );
    case 'unconfirmed':
      return say(tr("not confirmed yet: the new version didn't answer as expected. The mower wasn't idle, so nothing was restarted. The next run checks again"), 'warn');
    case 'error':
      return failure(s, part, rest, at);
    default:
      return null;
  }
}

// OpenMower's version before back on the mower after its update without a copy, and why
const ROLLED_BACK: Record<string, string> = {
  both: "Updating OpenMower and the firmware didn't work. The previous version is running again with matching firmware.",
  nospace: "The new version couldn't be downloaded, there isn't enough room even now. The previous version was downloaded again from its registry.",
  hand: "The previous version is running again, started by hand. The new one isn't on the mower.",
  unknown: "The new version couldn't be downloaded, its registry doesn't have it. The previous version was downloaded again from its registry.",
  firmware:
    "The new version isn't compatible with the firmware on the mower's board, so the updater went back to the previous one. Both have to be updated together. The updater's page explains what to do next.",
};

function failure(s: UpdateState, part: Part, [why, ...more]: string[], at: string | null): PartResult {
  const warn = (text: string) => ({text, level: 'warn' as const, at});
  const error = (text: string) => ({text, level: 'error' as const, at});
  if (HELD[why]) return warn(tr(more[0] === 'asked' ? HELD[why].asked : HELD[why].update));
  switch (why) {
    case 'not_docked':
      // (after "update all" each part says so, the run's line below says it once)
      return {text: tr("not done: the mower wasn't idle in the dock"), level: s.status.result === 'waiting' ? 'ok' : 'warn', at};
    case 'schedule':
      // (OpenMower only: not in the 30 minutes before the schedule may start the mower)
      return {text: tr('not done: the schedule starts the mower at {when}, OpenMower stays as it is until then', {when: when(more[0])}), level: 'ok', at};
    case 'no_back':
      return warn(tr("there's no previous version to go back to"));
    case 'back':
      return warn(tr("The last update didn't start, the previous version is running again."));
    case 'rollback':
      return error(tr('going back failed, the app may not be running'));
    case 'base_missing':
      return error(tr("not built: the OpenMower image it's built on isn't on the mower"));
    case 'pull':
    case 'registry':
      return error(tr('Download not possible. Does the mower have internet?'));
    case 'github':
      return error(tr("GitHub can't be reached. Does the mower have internet?"));
    case 'build':
      return error(tr('build failed, see the log'));
    // (OpenMower with OM_PLANNER=external: the planner is built on the new version before it, OpenMower stays without it)
    case 'planner':
      return error(tr("nothing changed: the planner couldn't be built on the new version first"));
    case 'compose':
      if (part === 'updater') return error(tr("The updater doesn't run from a compose file and can't update itself."));
      // (a build changes no compose file: the stopped one couldn't be made anew on it)
      if (kindOf(s, part) === 'build') return error(tr("rebuilt, but the new build couldn't be started, the previous one stays"));
      return error(tr("the compose file couldn't be changed, nothing changed"));
    case 'keep':
      return error(tr("nothing changed: the previous version couldn't be backed up"));
    case 'env':
      return error(tr("OpenMower's .env couldn't be read or changed, nothing changed"));
    case 'helper':
      return error(tr("the self-update didn't start, the updater stays as it is"));
    case 'no_stable':
      return error(tr('no stable release found'));
    case 'hold':
      return error(tr("nothing restarted: MowBite's schedule couldn't be paused (MQTT)"));
    case 'data':
      return error(tr("nothing changed: its data couldn't be backed up first"));
    case 'data_put':
      return error(tr("its data couldn't be restored, see the log. The backups stay on the mower."));
    case 'no_data':
      return warn(tr('this backup no longer exists'));
    // (OpenMower's update without a copy, and what was deleted with its version before)
    case 'missing':
      return error(tr("its update without a copy isn't finished"));
    case 'nokeep':
      return error(tr("its update without a copy isn't done yet, that continues first"));
    case 'remove':
      return error(tr("a container couldn't be removed: nothing deleted, everything runs as before"));
    case 'firmware':
      return warn(
        more[0] === 'back'
          ? tr("nothing changed: the previous version isn't compatible with the firmware on the mower's board")
          : tr("nothing changed: the new version isn't compatible with the firmware on the mower's board"),
      );
    case 'fw_none':
      return warn(tr('nothing changed: no matching firmware found'));
    case 'fw_load':
      return warn(tr("nothing changed: the firmware couldn't be downloaded"));
    case 'undo':
      return error(tr("a container couldn't be removed and one already removed couldn't be created again, see the log"));
    case 'gone_dock':
      return warn(tr("{name} isn't on the mower right now: it will be rebuilt once the mower is idle in the dock.", {name: nameOf(s, part)}));
    case 'os':
      return warn(tr('not done: MowBite OS runs in place of OpenMower, this step waits until OpenMower is back'));
    case 'gone':
      return error(tr("{name} isn't on the mower right now: it was deleted with the previous OpenMower version and rebuilding it failed. Update rebuilds it.", {name: nameOf(s, part)}));
    default:
      return error(tr('failed ({why}), see the log', {why: [why, ...more].filter(Boolean).join(' ') || '?'}));
  }
}

// the whole run
export function runResult(s: UpdateState): string | null {
  if (s.status.result === 'waiting' && s.status.openmower?.startsWith('error schedule') && !Object.values(s.status).includes('error not_docked'))
    return tr('The last run waited: the schedule starts the mower soon.');
  if (s.status.result === 'waiting') return tr("The last run waited: the mower wasn't idle in the dock.");
  if (s.status.result === 'interrupted') return tr('The last run was stopped halfway (the mower or the updater restarted), what had not started yet was put back.');
  if (s.status.result === 'running') {
    const parts = runParts(s);
    const p = progressOf(s);
    const now = p?.part;
    if (parts[0] === 'os') return osHead(osWayOf(s, p));
    if (!now || !parts.includes(now)) return tr('Updating right now…');
    const name = nameOf(s, now);
    return parts.length > 1 ? tr('Updating {name} ({n} of {of})…', {name, n: parts.indexOf(now) + 1, of: parts.length}) : tr('Updating {name}…', {name});
  }
  return null;
}

// the updater itself (one that knows how to update itself says what it runs): the commit and its day, whether its
// registry has a newer one, what it did last and since when it restarts on a new version (for a few minutes at most)
export interface SelfInfo {
  running: string;
  short: string;
  available: Availability | null;
  tag: string;
  result: PartResult | null;
  restarting: number | null;
}
export function selfInfo(s: UpdateState, now = mowerNow(s)): SelfInfo | null {
  const run = s.status.updater_running;
  if (!run) return null;
  const [what, day] = run.split(' ');
  const built = date(day);
  const commit = what && what !== '?' ? tr('commit {c}', {c: what.slice(0, 7)}) : null;
  const [avail, ref] = (s.status.updater_available ?? '').split(' ');
  const available = ['yes', 'no', 'failed', 'unknown', 'local'].includes(avail) ? (avail as Availability) : null;
  const [state, t] = (s.status.updater ?? '').split(' ');
  const restarting = state === 'restarting' && /^\d+$/.test(t ?? '') && now - Number(t) < 300 ? Number(t) : null;
  return {
    running: commit ? ofDay(commit, built) : [tr('state unknown'), built].filter(Boolean).join(' · '),
    short: commitShort(commit, built),
    available,
    tag: ref?.split(':').pop() || '–',
    // (asked to update itself and nothing new: said once, the badge doesn't change)
    result: restarting ? null : state === 'current' ? {text: tr('nothing new, it was already up to date'), level: 'ok', at: stamp(s.status.updater_at)} : partResult(s, 'updater'),
    restarting,
  };
}

// what the updater can't reach: containers it would look after whose stack is in a folder it doesn't have (dir: where
// that stack is, '-' for one not started from a compose file), its own compose file out of its reach, and the folders
// it has (by default /opt/stacks)
export interface OutOfReach {
  far: {name: string; dir: string}[];
  self: string | null;
  reach: string;
}
export function outOfReach(s: UpdateState): OutOfReach | null {
  const far = (s.status.unreachable ?? '')
    .split(' ')
    .filter((x) => x.includes('@'))
    .map((x) => ({name: x.slice(0, x.lastIndexOf('@')), dir: x.slice(x.lastIndexOf('@') + 1)}));
  const self = s.status.updater_away && s.status.updater_away !== '-' ? s.status.updater_away : null;
  if (!far.length && !self) return null;
  return {far, self, reach: (s.status.reach ?? '').trim().split(' ').filter(Boolean).join(', ') || '/opt/stacks'};
}
// the line that gives the updater a folder, under "volumes:" of its service
export const reachLine = (dir: string) => `      - ${dir}:${dir}`;

// OpenMower without room for its new version next to the one that runs: deleting that one first, as offered
// (openmower_nokeep "yes <MiB> <parts built again> <tags back> <tags for good>", or "no <why> ...")
export type NoKeep =
  | {ok: true; size: string; parts: string[]; back: string[]; gone: string[]}
  | {ok: false; why: string};
const NOKEEP_NOT: Record<string, string> = {
  prev: "the running version can't be downloaded again from its registry (built here, or no answer)",
  env: "OpenMower's .env names a different version than the running one",
  registry: "the size of the new version isn't known",
  holders: "it's unclear which images contain the running version",
};
const commas = (x: string | undefined) => (x && x !== '-' ? x.split(',') : []);
// (the updater counts in MiB)
const mib = (x: string | undefined) => (/^\d+$/.test(x ?? '') ? size(Number(x) * 1048576) : '?');
export function noKeep(s: UpdateState, part: Part): NoKeep | null {
  const [ok, a, b, c, d] = (s.status[`${part}_nokeep`] ?? '').split(' ');
  if (ok === 'yes') return {ok: true, size: mib(a), parts: commas(b).map((p) => nameOf(s, p)), back: commas(c), gone: commas(d)};
  return ok === 'no' ? {ok: false, why: noKeepWhy(s, a, b, c)} : null;
}
function noKeepWhy(s: UpdateState, a: string | undefined, b: string | undefined, c: string | undefined): string {
  if (a && NOKEEP_NOT[a]) return tr(NOKEEP_NOT[a]);
  switch (a) {
    case 'room':
      return tr("even then there isn't enough room (needs about {need}, {has} available)", {need: mib(b), has: mib(c)});
    case 'box':
      return tr('the container "{name}" uses the running version and the updater can\'t rebuild it', {name: b || '?'});
    case 'base':
      return tr('{name} is built on OpenMower and the chosen version comes under another name', {name: nameOf(s, b ?? '?')});
    case 'github':
      return tr("it's unclear what to build for {name} (GitHub isn't answering)", {name: nameOf(s, b ?? '?')});
    default:
      return a || '?';
  }
}

// OpenMower not on the mower after its update without a copy: its next try by itself (null: none, by a tap), and the
// commands for a terminal on the mower, the new version (not when it went back) and the one before
// (openmower_missing "<tries> <next> <new|back> <new version> <the one before by its digest> <its tag> <folder>")
export interface Missing {
  next: string | null;
  fresh: string | null;
  before: string;
}
export const NO_OPENMOWER = "OpenMower isn't on the mower right now, the mower can't mow.";
export function missingOf(s: UpdateState): Missing | null {
  const [, next, way, target, prev, ref, dir] = (s.status.openmower_missing ?? '').split(' ');
  if (!ref) return null;
  // (its .env names the tag of what it tries)
  const env = way === 'back' ? ref : target;
  const start = (tag: string) =>
    dir && dir !== '-' ? ` && cd ${dir}${tag === env ? '' : ` && sed -i 's/^VERSION=.*/VERSION=${tag.split(':').pop()}/' .env`} && docker compose up -d` : '';
  return {
    next: /^\d+$/.test(next ?? '') ? when(next) : null,
    fresh: way === 'new' ? `docker pull ${target}${start(target)}` : null,
    before: `docker pull ${prev} && docker tag ${prev} ${ref}${start(ref)}`,
  };
}

// --- MowBite OS in OpenMower's place, and back ---

// the texts by the reasons of updater.sh, its form lines of os_switch and os: os_switch no <why>, os rolled_back <why>
// and os error <why>

// why it isn't offered ({need} and {has} of room)
const OS_NO: Record<string, string> = {
  image: "its image isn't in its registry",
  registry: "its registry isn't answering, the download size is unknown",
  data: "OpenMower's folders for the map and mower_params.yaml can't be found",
  datum: 'mower_params.yaml has no datum (ll/services/gps/datum_*)',
  import: "this image of MowBite OS can't take over OpenMower's data as intended",
  files: 'the files of its stack are missing from its image',
  openmower: "OpenMower isn't running from its compose file right now",
  nokeep: "OpenMower's update without a copy isn't finished",
  pending: "another update or data restore isn't finished",
  stack: "there's a MowBite OS stack on the mower that the updater didn't create",
  prev: "there's no room for both, and OpenMower's version can't be downloaded again from its registry (built here, or no answer)",
  room: "there isn't enough room even without OpenMower's version (needs about {need}, {has} free)",
  model: "this mower's model isn't chosen yet",
  firmware: "the firmware on the mower's board isn't compatible with this version of MowBite OS, or it couldn't be checked",
};
// (no model of the release fits this mower)
const OS_NO_FIT = 'none of its models fits this mower yet';
// MowBite OS came up and didn't run as it should, OpenMower is back
const OS_ROLLED_BACK: Record<string, string> = {
  pull: "its image couldn't be downloaded",
  files: 'the files of its stack are missing from its image',
  import: "its image can't take over OpenMower's map",
  start: "its stack couldn't be started",
  health: "its health check failed",
  halt: 'it stopped itself',
  info: "it didn't report as MowBite OS on the NX60i",
  state: 'it sent no state of the mower',
  emergency: 'an emergency stop stayed on after it started',
};
// not done, or done only in part ({when}: the schedule's start, or until when it's paused; {need} and {has} of room)
const OS_ERROR: Record<string, string> = {
  offer: "Not done: the switch isn't offered right now.",
  schedule: 'Not done: the schedule starts the mower at {when}.',
  not_docked: "Not done: the mower wasn't idle in the dock.",
  battery: 'Not done: the battery was below {min} %. OpenMower runs as before, try again once it has charged.',
  firmware: "Not done: the firmware on the mower's board isn't compatible with this version of MowBite OS, or it couldn't be checked. OpenMower runs as before.",
  hold: "Not done: MowBite's schedule couldn't be paused (MQTT). OpenMower runs as before.",
  keep: "Nothing changed: OpenMower's data couldn't be backed up first.",
  pull: "Nothing changed: MowBite OS couldn't be downloaded. Does the mower have internet?",
  files: 'Nothing changed: the files of its stack are missing from its image.',
  import: "Nothing changed: this image of MowBite OS can't take over OpenMower's map.",
  stop: "A container couldn't be stopped, see the log.",
  broker: "Another broker still answered at the address of OpenMower's broker. OpenMower runs as before.",
  registry: "Nothing deleted: OpenMower's version can't be downloaded from its registry right now. OpenMower runs as before.",
  room: 'Not done: not enough space to download the OpenMower version again (needs about {need}, {has} available).',
  busy: "Not done: MowBite OS isn't idle, it stays.",
  alarm: 'Not done: the alarm in MowBite OS is on. The mower was moved or taken. Clear it first.',
  held: 'Not done: MowBite OS is paused for an update until {when}. Tap again after that.',
  emergency: 'Not done: emergency stop in MowBite OS. Reset it first.',
  silent: "Not done: MowBite OS isn't responding. To switch back anyway, use the MowBite Updater's own page.",
  back: "OpenMower didn't come back. Tap Back to OpenMower to try again. The log has more.",
  interrupted: 'Stopped before anything changed (the updater restarted), OpenMower stays.',
};
// what MowBite OS couldn't take over on the way there (os switched <when> import <what>)
const OS_TOOK: Record<string, string> = {
  nomap: "OpenMower's map couldn't be imported. OpenMower keeps its map for switching back.",
  part: "OpenMower's map was imported, but not all settings. Check the settings.",
  unknown: "What was imported from OpenMower couldn't be read. Check the map and settings.",
};
// why OpenMower kept its own map on the way back (os back <when> old <why>)
const OS_KEPT: Record<string, string> = {
  datum:
    "The MowBite OS map has a different reference point or it couldn't be checked. The areas would have ended up in the wrong place. Changes made to the map in MowBite OS aren't included.",
  empty: 'The MowBite OS map has no areas.',
};
export const OS_TEXTS = {no: OS_NO, rolled_back: OS_ROLLED_BACK, error: OS_ERROR, took: OS_TOOK, kept: OS_KEPT};

// what it offers: MowBite OS in OpenMower's place (yes: its download, keep or drop OpenMower's version, import or keep
// the data), why not (no), or MowBite OS runs (on). null where the updater doesn't offer it
export type OsSwitch =
  | {state: 'yes'; size: string | null; drop: boolean; kept: boolean}
  | {state: 'no'; code: string; why: string}
  | {state: 'on'; since: string};
export function osSwitchOf(s: UpdateState): OsSwitch | null {
  const [state, a, b, c] = (s.status.os_switch ?? '').split(' ');
  if (state === 'yes') return {state, size: a === '0' ? null : mib(a), drop: b === 'drop', kept: c === 'kept'};
  if (state === 'no') {
    const text = a === 'model' && osModelsOf(s)?.length === 0 ? OS_NO_FIT : OS_NO[a ?? ''];
    return {state, code: a ?? '', why: text ? tr(text, {need: mib(b), has: mib(c)}) : a || '?'};
  }
  if (state === 'on') return {state, since: when(a)};
  return null;
}

// the models of MowBite OS's release that fit this mower (os_models: keys with commas, - for none), null where the
// updater doesn't list them
const MODEL_KEY = /^[a-z0-9-]{1,32}$/;
export function osModelsOf(s: UpdateState): string[] | null {
  const v = s.status.os_models;
  if (!v) return null;
  return v === '-' ? [] : v.split(',').filter((k) => MODEL_KEY.test(k));
}
// the model the owner chose (conf os_model), null while it isn't one of those that fit
export function osModelOf(s: UpdateState): string | null {
  const k = String(s.conf.os_model ?? '');
  return osModelsOf(s)?.includes(k) ? k : null;
}
// the switch waits for the owner's choice: the updater lists the models and none of them is chosen
export const osModelMissing = (s: UpdateState) => osModelsOf(s) !== null && !osModelOf(s);

// a model as the release describes it (GET ?models: {"release", "models": {<key>: its entry of models.json}}): by
// language its name, what it is, its board and a warning the owner confirms before it's chosen (texts.<lang>), and
// whether it has a picture (GET ?models=<key>)
export interface OsModel {
  key: string;
  texts: Platform['texts'];
  picture: boolean;
  warning: Record<string, string>;
}
const record = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const strings = (x: unknown) => Object.fromEntries(Object.entries(record(x)).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
// the models listed of those the updater describes, in its order
export async function loadOsModels(keys: string[]): Promise<OsModel[]> {
  const res = await mowerFetch(`${endpoint()}?models`, {cache: 'no-store'});
  if (!res.ok) throw new Error(tr('failed'));
  const all = record(record(await res.json()).models);
  return keys
    .filter((k) => MODEL_KEY.test(k) && k in all)
    .map((key) => {
      const m = record(all[key]);
      const words = Object.entries(record(m.texts)).map(([lang, t]) => [lang, strings(t)] as const);
      return {
        key,
        texts: Object.fromEntries(words.map(([lang, t]) => [lang, Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'warning'))])),
        picture: /^image\/(png|svg\+xml)$/.test(String(record(m.image).type)),
        warning: Object.fromEntries(words.filter(([, t]) => t.warning).map(([lang, t]) => [lang, t.warning])),
      };
    });
}
// a model's picture as an address for an img, null without one
export async function osModelPicture(key: string): Promise<string | null> {
  const res = await mowerFetch(`${endpoint()}?models=${key}`, {cache: 'no-store'});
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !/^image\/(png|svg\+xml)$/.test(type)) return null;
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], {type}));
}

// the way back left halfway (OpenMower didn't come back): a tap goes on
export const osBackLeft = (s: UpdateState) => (s.status.switch_os ?? '').startsWith('openmower ') && s.status.result !== 'running';

// the way of a switch: to MowBite OS, back to OpenMower, or back after MowBite OS didn't run as it should (undo).
// before the updater notes it (switch_os) the tap says it. going back from the way there: switch_os os back <outcome>
export type OsWay = 'there' | 'back' | 'undo';
export function osWayOf(s: UpdateState, p: Progress | null, asked?: string): OsWay {
  const [way, at] = (s.status.switch_os ?? '').split(' ');
  if (way === 'openmower') return 'back';
  if (way === 'os') return at === 'back' ? 'undo' : 'there';
  if (p?.step === 'export' || asked === 'switch:openmower') return 'back';
  if (asked === 'switch:os') return 'there';
  return osSwitchOf(s)?.state === 'on' ? 'back' : 'there';
}
export function osHead(way: OsWay): string {
  if (way === 'there') return tr('Switching to MowBite OS…');
  return way === 'back' ? tr('Back to OpenMower…') : tr("MowBite OS didn't run as it should, going back to OpenMower…");
}

// its steps and the one it's on (-1: one not in the list): with drop OpenMower stops and its version goes before the
// download. going back after the way there has one step
export function osSteps(s: UpdateState, p: Progress, way: OsWay): {steps: Step[]; now: number} {
  if (way === 'undo') return {steps: ['back'], now: 0};
  const o = osSwitchOf(s);
  const drop = !!s.status.os_drop || (o?.state === 'yes' && o.drop);
  const steps: Step[] =
    way === 'back'
      ? ['export', 'stop', 'back']
      : drop
        ? ['prepare', 'stop', 'drop', 'download', 'extract', 'start', 'wait']
        : ['prepare', 'download', 'extract', 'stop', 'start', 'wait'];
  return {steps, now: steps.indexOf(p.step)};
}
// from OpenMower's stop on the way there, and on the way back after it failed, MowBite's container is stopped: the
// switch goes on on the updater's own page
export const osOnItsPage = (s: UpdateState, p: Progress, way: OsWay) => {
  if (way === 'back') return false;
  const {steps, now} = osSteps(s, p, way);
  return way === 'undo' || now < 0 || now >= steps.indexOf('stop');
};
// MowBite OS on the platform where the updater can run next to it, the one it switches from OpenMower
export const UPDATER_PLATFORM = 'yardforce_nx60i';

// a step's words while it goes on and once it's done, where the way changes them
export function osStepWords(p: Progress, way: OsWay): [string, string] {
  if (p.step === 'stop' && way !== 'there') return [tr('Stopping MowBite OS'), tr('MowBite OS stopped')];
  if (p.step === 'back') return way === 'undo' ? [tr('Starting OpenMower again'), tr('OpenMower is running again')] : [tr('Starting OpenMower'), tr('OpenMower is running')];
  return [stepLabel(p), stepTitle(p.step)];
}

// what came of the last switch (os: "<outcome> ...", os_at): ok, something to know or what went wrong
export function osResult(s: UpdateState): PartResult | null {
  const [state, ...rest] = (s.status.os ?? '').split(' ');
  const at = stamp(s.status.os_at);
  switch (state) {
    case 'switched': {
      const missing = OS_TOOK[rest[2] ?? ''];
      const data = missing ? tr(missing) : rest[1] === 'kept' ? tr("It kept its own data from before, OpenMower's changes since then are not in it.") : tr("It took over OpenMower's map and mower_params.yaml.");
      return {text: `${tr('MowBite OS has been running in place of OpenMower since {when}.', {when: when(rest[0])})} ${data}`, level: missing ? 'warn' : 'ok', at: null};
    }
    case 'back': {
      const lost = rest.includes('lost') ? ' ' + tr("OpenMower can't take over all of it, part of the map is missing.") : '';
      // the board's own sounds that MowBite OS couldn't hand back (os_sounds quiet, updater 1.6.0)
      const quiet = s.status.os_sounds === 'quiet' ? ' ' + tr("The board's own sounds stay off: MowBite OS couldn't hand them back. For them, switch to MowBite OS once more, choose no speaker in its app with the mower standing still, then come back.") : '';
      const map = rest[1] === 'map';
      const kept = map ? undefined : OS_KEPT[rest[2] ?? ''];
      const text = map
        ? tr('Back on OpenMower since {when}, with the map from MowBite OS.', {when: when(rest[0])})
        : rest.includes('unsafe')
          ? tr("Back on OpenMower since {when}, with its map from before the switch: MowBite OS's map would have made an area mowed that isn't. Changes to the map on MowBite OS aren't in it.", {when: when(rest[0])})
          : kept
            ? `${tr('Back on OpenMower since {when}, with its map from before the switch.', {when: when(rest[0])})} ${tr(kept)}`
            : tr('Back on OpenMower since {when}, with its map from before the switch: what was changed in MowBite OS is lost.', {when: when(rest[0])});
      return {text: text + lost + quiet, level: map && !lost && !quiet ? 'ok' : 'warn', at: null};
    }
    case 'rolled_back': {
      const why = OS_ROLLED_BACK[rest[0] ?? ''];
      return {text: tr("MowBite OS didn't run as it should ({why}), OpenMower is running again as before.", {why: why ? tr(why) : rest[0] || '?'}), level: 'warn', at};
    }
    case 'error': {
      const why = OS_ERROR[rest[0] ?? ''];
      if (!why) return {text: tr('failed ({why}), see the log', {why: rest.join(' ') || '?'}), level: 'error', at};
      // (left as it was, or nothing done for now: something to know)
      const level = ['stop', 'back'].includes(rest[0]) ? 'error' : 'warn';
      return {text: tr(why, {when: when(rest[1]), min: rest[1] ?? '?', need: mib(rest[1]), has: mib(rest[2])}), level, at};
    }
    default:
      return null;
  }
}

export const lastChecked = (s: UpdateState) => (/^\d+$/.test(s.status.checked ?? '') ? nearClock(Number(s.status.checked)) : null);

export const freeMb = (s: UpdateState) => (s.status.disk_free && /^\d+$/.test(s.status.disk_free) ? Number(s.status.disk_free) : null);

// the first OpenMower release with what the MowBite Planner needs (OM_PLANNER=external, the planner's area settings kept)
export const OM_PLANNER_RELEASE = '1.5.0';
// an OpenMower tag to pick that's older than that: edge and latest have it, one that isn't a version can't be told
export const lacksPlanner = (tag: string) =>
  tag !== 'edge' && tag !== 'latest' && !(/^v?\d+\.\d+(\.\d+)?$/.test(tag) && compareVersions(tag, OM_PLANNER_RELEASE) >= 0);

// OpenMower's tags to pick: edge, its release, and what its .env has when that's another one
export function openMowerChoices(s: UpdateState): string[] {
  const own = [String(s.conf.openmower ?? ''), s.status.openmower_env].filter((t): t is string => !!t && t !== 'edge' && t !== 'latest');
  return ['edge', 'latest', ...new Set(own)];
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
