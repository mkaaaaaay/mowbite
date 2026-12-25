import {cameraReason, POSITIONS} from './camera';
import {fmt, tr} from './i18n';
import {obstacleName} from './obstacles';

// What the cameras of MowBite OS report as sensors, once a second: their state ("name" or "name: detail"), how many
// pictures a second they go through, and in words what was on the last one. Those words are no contract of the mower:
// what doesn't have exactly the known form isn't shown

interface CameraSensors {
  label: string;
  // the ids of its sensors
  state: string;
  seen: string;
  rate: string;
  // rate is the live picture's alone, what it evaluates is in seen
  live?: true;
}
export const CAMERAS: CameraSensors[] = [
  {label: POSITIONS.front, state: 'stereo_state', seen: 'stereo_obstacles', rate: 'stereo_fps', live: true},
  {label: POSITIONS.left, state: 'vision_state', seen: 'vision_last', rate: 'vision_rate'},
  {label: POSITIONS.right, state: 'vision_right_state', seen: 'vision_right_last', rate: 'vision_right_rate'},
];

// looks: it goes through its pictures. reason: why it doesn't, as camera.list names it for that state
type State = {text: string; reason?: string; looks?: true};
const SELF_TEST: State = {text: 'Self-test', reason: 'SELF_TEST'};
const NO_PICTURE: State = {text: 'No picture', reason: 'NO_SIGNAL'};
const NOT_SET_UP: State = {text: 'Not set up', reason: 'NOT_SET_UP'};
const NO_LIVE: State = {text: 'Live view not working'};
const STATES: Record<string, State> = {
  streaming: {text: 'Running', looks: true},
  running: {text: 'Running', looks: true},
  ready: {text: 'Ready', looks: true},
  starting: {text: 'Starting'},
  off: {text: 'Off'},
  selftest: SELF_TEST,
  waiting_idle: SELF_TEST,
  paused_blade: {text: 'Paused', reason: 'BLADE_RUNNING'},
  paused_driver: {text: 'Paused', reason: 'DRIVER_MISSING'},
  paused_hot: {text: 'Too hot', reason: 'TOO_HOT'},
  no_frames: NO_PICTURE,
  stalled: NO_PICTURE,
  camera_error: NO_PICTURE,
  locked: {text: 'Locked', reason: 'LOCKED_AFTER_CRASH'},
  waiting_setup: NOT_SET_UP,
  not_configured: NOT_SET_UP,
  model_missing: NOT_SET_UP,
  model_mismatch: NOT_SET_UP,
  model_error: {text: 'Fault', reason: 'NOT_SET_UP'},
  failed: {text: 'Fault', reason: 'NO_SIGNAL'},
  // only the live picture fails: the front camera goes on looking where the obstacle detection is on (cameraRow)
  encoder_missing: NO_LIVE,
  encoder_error: NO_LIVE,
};

// name: '' for a thing without one (a class by its number, a shape). m: how far away, none where the mower isn't sure
interface Thing {
  name: string;
  m?: number;
}
interface Seen {
  things: Thing[];
  // those the mower only counts
  more: number;
}
interface Look {
  seen?: Seen;
  rate?: number;
  ms?: number;
  // why it sees nothing
  reason?: string;
}

const THING = /^(\w[\w -]*) \d\.\d\d(?: at (\d+\.\d) m( or nearer)?| without a place)?$/;
// "none", or up to a few things with their score and how many more: "person 0.87 at 2.3 m, cat 0.61 at 0.8 m (+2)"
export function readSeen(text: string | undefined): Seen | undefined {
  if (text === 'none') return {things: [], more: 0};
  const [, list, more = '0'] = text?.match(/^(.+?)(?: \(\+(\d+)\))?$/) ?? [];
  const things = list?.split(', ').map((one) => one.match(THING));
  if (!things?.every((m) => m !== null)) return undefined;
  return {
    things: things.map(([, name, m, nearer]) => ({name: /^\d+$/.test(name) ? '' : name, ...(m && !nearer && {m: Number(m)})})),
    more: Number(more),
  };
}

const LOOK = /^(.+) \((\d+\.\d)\/s, (\d+) ms\)(?:; shapes (.+))?$/;
const SHAPES = /^(?:(?:none|(\d+), the nearest at (\d+\.\d) m), ground to \d+\.\d m, \d+ ms|late \(\d+ so far\)|off: .+)$/;
// stereo_obstacles: what readSeen reads with the rate and the time a picture takes, "none (4.9/s, 86 ms)", then the
// shapes without a name where the mower looks for them; without sight "REASON: detail"
export function readLook(text: string | undefined): Look {
  const reason = text?.match(/^([A-Z]+(?:_[A-Z]+)*): /)?.[1];
  if (reason) return {reason};
  const [, list, rate, ms, shapes] = text?.match(LOOK) ?? [];
  const seen = readSeen(list);
  const shape = shapes === undefined ? [] : shapes.match(SHAPES);
  if (!seen || !shape) return {};
  const [, count, nearest] = shape;
  if (count) {
    seen.things.push({name: '', m: Number(nearest)});
    seen.more += Number(count) - 1;
  }
  return {seen, rate: Number(rate), ms: Number(ms)};
}

const number = (text: string | undefined) => (text && Number.isFinite(Number(text)) ? Number(text) : undefined);
// (in one piece with its number)
const perSecond = (n: number) => tr('{n} images/s', {n: fmt(n, 1)}).replace(' ', '\u00a0');

function seenText({things, more}: Seen): string {
  if (!things.length) return tr('Nothing detected');
  const all = things.length + more;
  const named = things
    .slice(0, all > 3 ? 2 : 3)
    .map(({name, m}) => obstacleName({kind: 'OBJECT', class: name}) + (m === undefined ? '' : ` (${fmt(m, 1)}\u00a0m)`));
  const rest = all - named.length;
  return tr('Detected: {list}', {list: named.join(', ') + (rest ? ` ${tr('and {n} more', {n: rest})}` : '')});
}

interface CameraRow {
  state: string;
  // why it doesn't see, or what it sees and how many pictures a second
  note?: string;
  // what it reports besides, each with its name
  facts: [string, string][];
}

// (no fault yet)
const LIVE_STARTING = 'stream not prepared yet';

// a camera in words, by what its sensors say now (undefined: no value or an old one). an unknown state shows as it came
export function cameraRow(camera: CameraSensors, value: (id: string) => string | undefined): CameraRow {
  const raw = value(camera.state);
  if (!raw) return {state: '–', facts: []};
  const [, name, detail] = raw.match(/^(\w+): ([\s\S]*)$/) ?? ['', raw];
  const look: Look = camera.live ? readLook(value(camera.seen)) : {seen: readSeen(value(camera.seen)), rate: number(value(camera.rate))};
  if (!Object.hasOwn(STATES, name)) return {state: name, note: detail || undefined, facts: []};
  const noLive = STATES[name] === NO_LIVE;
  const starting = detail === LIVE_STARTING;
  const {text, reason, looks} = STATES[!noLive ? name : look.seen || look.reason ? 'running' : starting ? 'starting' : name];
  const state = tr(text);
  if (!looks) return {state, note: reason && cameraReason(reason), facts: []};

  const {seen, rate, ms, reason: blind} = look;
  const facts: CameraRow['facts'] = [];
  if (rate !== undefined) facts.push([tr('Images analyzed'), tr('{n}/s', {n: fmt(rate, 1)})]);
  if (ms !== undefined) facts.push([tr('Processing time per image'), `${ms} ms`]);
  const live = number(value(camera.rate));
  if (camera.live && name === 'streaming' && live !== undefined) facts.push([tr('Live view'), perSecond(live)]);
  if (noLive && !starting) facts.push([tr('Live view'), tr('not working')]);
  // (ready with a detail: its video has a problem, whether somebody watches isn't known)
  if (camera.live && name === 'ready' && !detail) facts.push([tr('Live view'), tr('off, nobody watching')]);
  // at 0 pictures a second it hasn't looked at one yet
  const says = blind ? [cameraReason(blind)] : [seen && rate !== 0 && seenText(seen), rate !== undefined && perSecond(rate)];
  return {state, note: says.filter(Boolean).join(' · ') || undefined, facts};
}
