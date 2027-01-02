import {clock, numericDayClock} from './dates';
import {fmt, tr} from './i18n';
import type {StopRelease} from './mowerOs';
import {LOGIC_SOURCE} from './openmower';
import {
  DOCK_CAUSES,
  DOCK_TEST_CAUSES,
  DOCK_DETAILS,
  EMERGENCY_BITS,
  EMERGENCY_HIDE,
  EMERGENCY_HIDE_WITH,
  EMERGENCY_TEXT,
  EVENTS,
  FALLBACK,
  GUIDED,
  LEFT_OUT,
  NOT_DRIVEN,
  REASONS,
  SET_OFF_AT,
  SETTING_CHANGES,
  UNATTENDED,
  WRAPPERS,
  fill,
  fits,
  pick,
  type Severity,
} from './reasonTexts';
import {upperFirst} from './text';

// events from the mower's event history (events.history rpc), grouped into runs for the activity page

export interface MowerEvent {
  id: string;
  type: string;
  t: number; // unix seconds
  job_id?: string;
  session_id?: string;
  x?: number;
  y?: number;
  state?: string;
  available?: boolean;
  camera_id?: string;
  // EMERGENCY_PHOTO (api 103): the EMERGENCY it belongs to and the photo for emergency.image ({name, sha256, bytes,
  // type}); OBSTACLE_SEEN: whether it has a photo
  emergency_id?: string;
  image?: unknown;
  // OBSTACLE_SEEN, OBSTACLES_CLEARED: the entry of vision.obstacles.list, null for all of them
  obstacle_id?: number | null;
  // CAMERA_CHANGED: what it streams with now and at which size
  protocols?: string[];
  width?: number;
  height?: number;
  enabled?: boolean;
  area_id?: string;
  area_name?: string;
  // AREA_SKIPPED PLAN_TIMEOUT: sent home while it planned
  called_home?: boolean;
  // AREA_SKIPPED OBSTACLES_COVER_REST: the paths of the area left unmowed, in m
  left_out?: number;
  // JOB_COMPLETE, JOB_RESET (api 105): how many pieces of the plan stayed unmowed, their length is left_out
  left_out_pieces?: number;
  // PIECE_LEFT_OUT, PIECE_MOWED: the piece of the path (poses first to last); retry: it's mowed again once the area is done
  first?: number;
  last?: number;
  retry?: boolean;
  reason?: string;
  attempts?: number;
  emergency?: boolean;
  battery_voltage?: number;
  // recording an area, MowBite OS only (OpenMower doesn't send these): the step refused, what was saved
  action?: string;
  area_type?: string;
  obstacles?: number;
  // false: not driven forward in one go, driven_reason says why (the area is mowed without the exact edge)
  driven?: boolean;
  driven_reason?: string;
  points?: number;
  area_m2?: number;
  dock_id?: string;
  heading?: number;
  // MowBite OS: a reason with a fixed name carries an english text, how bad it is and whether it goes on by itself
  // (masterplan 3.1a), and the numbers it's about. limit is in the unit of the value it goes with
  message?: string;
  severity?: string;
  resume?: string;
  limit?: number;
  accuracy?: number | null;
  distance?: number;
  area?: number;
  path?: number;
  code?: string;
  datum_state?: string;
  phase?: string;
  // CALIBRATION: the round its phase belongs to; at its start the rounds and seconds of the drive, where the OS tells
  index?: number;
  rounds?: number;
  expected_s?: number;
  arrived?: boolean;
  // GEOMETRY_CHANGED: the sizes set, those set smaller than from the factory
  changed?: string[];
  below_default?: string[];
  // HOLD: until when the MowBite Updater holds it (unix s)
  until?: number;
  // DOCKING with UNATTENDED and HOME_START: how long it stood (min) and why; CONTINUE_START: what sent it home before
  minutes?: number;
  paused_reason?: string;
  after?: string;
  // SCHEDULED_START: when the plan of the schedule starts (unix s)
  at?: number;
  // EMERGENCY_RESET_REFUSED: the tilt and the limit for letting go in degrees, how old the IMU's last data is, the
  // emergency bits that still hold (STILL_ACTIVE, UNKNOWN for one without a name)
  angle?: number;
  seconds?: number;
  bits?: string[];
  // EMERGENCY and EMERGENCY_RESET_REFUSED on MowBite OS: rpc (the app, an action) or button (STOP at the mower);
  // SCHEDULE_START_CANCELED: what canceled it; schedule on any event during a run of MowBite OS's schedule
  source?: string;
  // MowBite OS: who sent the command of the step (app, ha, button for a key at the mower)
  client?: string;
  // MowBite OS: the charge current seen (A), the battery's temperature or the mow motor's (°C), the sun's height (°)
  current?: number;
  temperature?: number;
  sun_elevation?: number;
  battery_percentage?: number;
  // DOCKING_DIRECT, DOCKING_RETRY, DOCKING_FAILED and DOCKING_WITHOUT_MARKER on MowBite OS: why the planner gave no way
  // home (PLANNER_TIMEOUT, PLANNER_MISSING) and whether the straight way wasn't free, or why the dock camera didn't lead
  // it in (DOCK_CAUSES, detail then from DOCK_DETAILS); guide at those and DOCKED: marker (the dock camera) or position
  cause?: string;
  direct_blocked?: boolean;
  guide?: string;
  // DOCKING_TEST_RUN: the run of the series, how many it has and whether it docked
  run?: number;
  of?: number;
  ok?: boolean;
  // UNEXPECTED_RESTART: whether it waits for a reset, the state then, the kernel's line or what the OS found (english)
  hold?: boolean;
  state_before?: string;
  // when the kernel crashed (unix s), null when it isn't known
  crashed_at?: number | null;
  // UNEXPECTED_RESTART with NODE_STALLED: the part the watch ended MowBite OS for
  stalled?: {node?: string; seconds?: number; limit?: number} | null;
  // also MowBite OS's schedule: why its run ends (SCHEDULE: end or pause)
  detail?: string;
  // INCIDENT (MowBite OS): its id, and whether the trigger is about safety
  incident?: string;
  safety?: boolean;
  // MOWING_REFUSED with CLOCK_UNSAFE: why the clock isn't safe (never_synced, clock_jump, gnss_mismatch)
  clock_reason?: string;
  // DATA_ROLLBACK (restored or confirmed), SETTING_CHANGED (changed or confirmed) with the setting
  what?: string;
  setting?: string;
  // DATA_ROLLBACK and MOWING_REFUSED with it: when the backup that came back was made, and
  // whether the map waits to be confirmed
  backup_of?: number;
  confirm?: boolean;
  // worked out here, not from OpenMower: a navigation error that only came because it was sent home (see markSentHome)
  sentHome?: boolean;
}

export type {Severity};

export const readable = (r: string) => r.replace(/_/g, ' ').toLowerCase();

// why it heads home, from the reason mower_logic gives (mower_logic.cpp): "Manual pause", "Battery voltage critical:
// 23.1 V", "Battery average voltage low: 24.2 V", "Mow motor over temp: 71 °C", "Rain detected". MowBite OS gives a
// name (masterplan 3.1a)
export type HomeReason = 'paused' | 'battery' | 'hot' | 'battery_hot' | 'rain' | 'dark';
const HOME_CODES: Record<string, HomeReason> = {
  MANUAL: 'paused',
  BATTERY_CRITICAL: 'battery',
  BATTERY_LOW: 'battery',
  MOTOR_HOT: 'hot',
  BATTERY_HOT: 'battery_hot',
  RAIN: 'rain',
  DARK: 'dark',
};
export function homeReason(r?: string): HomeReason | null {
  if (!r) return null;
  if (isReasonCode(r)) return HOME_CODES[r] ?? null;
  if (r === 'Manual pause') return 'paused';
  if (r.startsWith('Battery')) return 'battery';
  if (r.startsWith('Mow motor over temp')) return 'hot';
  if (r.startsWith('Rain')) return 'rain';
  return null;
}
const number = (r: string) => r.match(/-?\d+(\.\d+)?/)?.[0];
function homeText(r?: string): string {
  const n = r ? number(r) : undefined;
  switch (homeReason(r)) {
    // "Manual pause" is what OpenMower says to home while mowing, from the app or the schedule's stop alike
    case 'paused':
      return tr('Sent home');
    case 'battery':
      return n ? tr('Heading home to charge: battery low ({v} V)', {v: fmt(Number(n), 1)}) : tr('Heading home to charge: battery low');
    case 'hot':
      return n ? tr('Heading home: mow motor too hot ({t} °C)', {t: Math.round(Number(n))}) : tr('Heading home: mow motor too hot');
    case 'rain':
      return tr('Heading home: rain');
    default:
      return r ? tr('Heading home: {reason}', {reason: readable(r)}) : tr('Heading home');
  }
}

// worth showing in a run's summary and the day's list though it isn't a problem: why it went home (not a pause), how
// each run of a docking test ended
export function noteworthy(e: MowerEvent, state?: string, os = false): boolean {
  if (describe(e, state, os).severity !== 'info' || e.type === 'DOCKING_TEST_RUN' || (e.type === 'DOCKING' && e.reason === 'UNATTENDED')) return true;
  const why = e.type === 'DOCKING' ? homeReason(e.reason) : null;
  return why !== null && why !== 'paused';
}

// in the activity's lists also what happened to the login: a sign-in or a press taken back is no problem, but it says
// who was at the mower
export const listed = (e: MowerEvent, state?: string, os = false) => noteworthy(e, state, os) || e.type.startsWith('AUTH_');

// the reasons in an EMERGENCY event, mower_logic sends them as the number of bits (32 on MowBite OS). a bit without a
// name comes as BIT_<n>, none is left out
export function emergencyFlags(code: unknown): string[] {
  const n = Number(code);
  if (!Number.isInteger(n) || n <= 0) return [];
  const flags: string[] = [];
  for (let i = 0; 2 ** i <= n; i++) if (Math.floor(n / 2 ** i) % 2) flags.push(EMERGENCY_BITS[i] ?? `BIT_${i}`);
  return flags;
}
const BIT = /^BIT_(\d+)$/;

// MowBite OS without a way home: when continuing works after a pause for these (before, it's turned down)
export const CONTINUE_WHEN: Record<string, string> = {
  RAIN: 'Continuing works once the rain has stopped.',
  MOTOR_HOT: 'Continuing works once the mow motor has cooled down.',
  BATTERY_HOT: 'Continuing only works once the battery has cooled down.',
  DARK: 'If you continue it, it mows on in the dark.',
};
// MowBite OS's pauses that go on once the position is good again
const POSITION_PAUSE = ['NO_POSITION', 'POSE_LOST', 'POSITION_ACCURACY', 'HEADING', 'NO_HEADING'];

// the reasons in words, the more telling one where two say the same (reasonTexts.ts), a bit without a name as "bit N"
export function emergencyText(flags: readonly string[]): string {
  const has = new Set(flags);
  return flags
    .filter((f) => !EMERGENCY_HIDE.includes(f) && !(EMERGENCY_HIDE_WITH[f] && has.has(EMERGENCY_HIDE_WITH[f])))
    .map((f) => {
      const bit = f.match(BIT);
      if (bit) return fill(tr(FALLBACK.emergency_bit), {n: Number(bit[1])});
      return EMERGENCY_TEXT[f] ? tr(EMERGENCY_TEXT[f]) : readable(f);
    })
    .join(', ');
}

// the reasons MowBite OS gave as text before E6 (area_recorder.cpp, logic_core.cpp), their numbers are metres with two
// decimals
const REFUSALS: [RegExp, string, string[]][] = [
  [/^a ring needs at least (\d+) points, it has (\d+)$/, 'a line needs at least {min} points, it has {n}', ['min', 'n']],
  [/^the line crosses itself$/, 'the line crosses itself', []],
  [/^it encloses only ([\d.]+) m², at least ([\d.]+) needed$/, 'it encloses only {a} m², at least {min} m² needed', ['a', 'min']],
  [/^Position accuracy ([\d.]+|nan) m, points need ([\d.]+) m or better$/i, 'position accurate to {acc} m, points need {max} m or better', ['acc', 'max']],
  [
    /^Position accuracy ([\d.]+|nan) m, the docking station needs ([\d.]+) m or better$/i,
    'position accurate to {acc} m, the dock needs {max} m or better',
    ['acc', 'max'],
  ],
  [/^Only ([\d.]+) m from the first point, at least ([\d.]+) m needed for the heading$/, 'only {d} m from the first point, the heading needs at least {min} m', ['d', 'min']],
  [/^Only ([\d.]+) m from the last point, more than ([\d.]+) m needed$/, 'only {d} m from the last point, more than {min} m needed', ['d', 'min']],
  [/^The recording has reached (\d+) points, close the ring$/, 'the line has {n} points, no more allowed: close it', ['n']],
  [/^The last change of the map is still being saved$/, 'the last change of the map is still being saved', []],
  [/^No position$/, 'no position', []],
  [/^No outline recorded$/, 'no outline recorded yet', []],
  [/^The map does not fit the datum in use$/, "the map doesn't fit the reference point in use", []],
];
const RING = 'Cannot close the ring: ';

// the reason as a fixed name, MowBite OS from E6 on (masterplan 3.1a). OpenMower's own are lower case or free text
export const isReasonCode = (r?: string): boolean => !!r && /^[A-Z][A-Z0-9_]*$/.test(r);

// a reason in words (reasonTexts.ts): one in the list with the event's numbers, a fixed name it doesn't know by the
// mower's english text, else the name itself readable. free text (OpenMower, MowBite OS before E6) stays as it came
// the event with the fields a reader puts in itself (reasonTexts.ts)
const withOwn = (e: MowerEvent): MowerEvent => ({
  ...e,
  ...(typeof e.until === 'number' && e.until > 0 ? {until_clock: clock(e.until)} : {}),
  ...(typeof e.at === 'number' && e.at > 0 ? {at_clock: clock(e.at)} : {}),
  ...(typeof e.accuracy === 'number' && e.accuracy >= 999 ? {no_fix: true} : {}),
});

export function reasonText(e: MowerEvent): string {
  const r = e.reason;
  if (!r) return '';
  const f = withOwn(e);
  const v = pick(REASONS[r], f);
  let text: string;
  if (v) text = fill(tr(v.en), f);
  else if (isReasonCode(r) || e.message) text = e.message || readable(r);
  else if (/^[a-z][a-z0-9_]*$/.test(r)) text = readable(r);
  else return r;
  const wrap = Object.keys(WRAPPERS)
    .filter((k) => r.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return wrap && fits(WRAPPERS[wrap], e) ? fill(tr(WRAPPERS[wrap].en), {text}) : text;
}

// words as a sentence, with its full stop
export const sentence = (text: string) => `${upperFirst(text)}${/[.!?]$/.test(text) ? '' : '.'}`;

// a reason of an answer (no event) in words, as a sentence
export const reasonSentence = (reason: string, type: string, fields: object = {}): string =>
  sentence(reasonText({...fields, id: '', t: 0, type, reason}));

// the reason in words of the app's language, one it doesn't know as it came
export function refusalReason(r?: string, action?: string, e?: MowerEvent): string {
  if (!r) return '';
  if (isReasonCode(r)) return reasonText({...(e ?? {id: '', t: 0, type: 'RECORDING_REFUSED'}), reason: r, action});
  const rest = r.startsWith(RING) ? r.slice(RING.length) : r;
  let text = rest;
  for (const [re, key, names] of REFUSALS) {
    const m = rest.match(re);
    if (!m) continue;
    const vars: Record<string, string> = {};
    names.forEach((name, i) => {
      const v = m[i + 1];
      vars[name] = /^nan$/i.test(v) ? '?' : v.includes('.') ? fmt(Number(v), 2) : v;
    });
    text = tr(key, vars);
    break;
  }
  return text;
}

export const refusalText = (e: MowerEvent): string => worded(e)?.text ?? '';

// an area or the docking station saved from recording mode (AREA_RECORDED, DOCK_RECORDED, MowBite OS only)
function recordedText(e: MowerEvent): string {
  const what = worded(e)?.text ?? '';
  const parts: string[] = [];
  if (typeof e.area_m2 === 'number') parts.push(`${fmt(e.area_m2, e.area_m2 < 10 ? 1 : 0)} m²`);
  if (e.obstacles === 1) parts.push(tr('1 obstacle'));
  else if (typeof e.obstacles === 'number' && e.obstacles > 1) parts.push(tr('{n} obstacles', {n: e.obstacles}));
  const text = parts.length ? `${what} (${parts.join(', ')})` : what;
  if (e.driven !== false) return text;
  const why = NOT_DRIVEN[e.driven_reason ?? ''];
  return `${text}, ${why ? tr('without the exact edge: {why}', {why: tr(why)}) : tr('without the exact edge')}`;
}

const SEVERITIES = new Set<string>(['error', 'warning', 'info']);

// the event's words from its list in reasonTexts.ts: the head of the first variant that fits, the reason after it
function worded(e: MowerEvent): {text: string; severity: Severity} | null {
  const ev = EVENTS[e.type];
  const own = withOwn(e);
  const v = pick(ev?.variants, own);
  if (!ev || !v) return null;
  const head = fill(tr(v.en), own);
  let why = '';
  if (v.with_reason !== false && e.reason !== undefined && e.reason !== '') {
    if (v.reason_is === 'emergency_bits') {
      why = emergencyText(emergencyFlags(e.reason));
      const code = Number(e.reason);
      if (!why && code > 0) return {text: fill(tr(FALLBACK.emergency_code), {n: code}), severity: v.severity ?? ev.severity};
    } else why = e.type === 'RECORDING_REFUSED' ? refusalReason(e.reason, e.action, e) : reasonText(e);
  }
  return {text: why ? fill(tr(ev.join ?? FALLBACK.join), {head, reason: why}) : head, severity: v.severity ?? ev.severity};
}

// state is what the mower was doing when the event happened, gps is switched off on purpose outside
// of mowing, so losing it only counts as a problem while mowing. os: the mower runs MowBite OS, how bad it is comes
// with the event there, from OpenMower (and MowBite OS before E6) it's worked out here
export function describe(e: MowerEvent, state?: string, os = false): {text: string; severity: Severity} {
  const own = describeOwn(e, state);
  return os && SEVERITIES.has(e.severity ?? '') ? {text: own.text, severity: e.severity as Severity} : own;
}

function describeOwn(e: MowerEvent, state?: string): {text: string; severity: Severity} {
  switch (e.type) {
    case 'GPS':
      if (e.available) return {text: tr('GPS fix'), severity: 'info'};
      return state === 'MOWING' ? {text: tr('GPS lost'), severity: 'warning'} : {text: tr('GPS off'), severity: 'info'};
    case 'DOCKING':
      // (MowBite OS's names from the list)
      if (!isReasonCode(e.reason)) return {text: homeText(e.reason), severity: 'info'};
      break;
    case 'AREA_RECORDED':
      return {text: recordedText(e), severity: 'info'};
  }
  const said = worded(e);
  if (said) return said;
  const what = readable(e.type);
  const why = reasonText(e);
  return {text: why ? fill(FALLBACK.join, {head: what, reason: why}) : what, severity: 'info'};
}

// the sizes as the sizes card calls them
const SIZE_NAMES: Record<string, string> = {
  robot_width: 'Width',
  robot_front: 'Rear axle to the front',
  robot_rear: 'Rear axle to the back',
  robot_outline: 'Outline of the body',
};

const spinupFailed = (os: boolean) =>
  os
    ? tr(
        "The mow motor didn't reach its speed in time, so the mower triggered an emergency stop. Often grass is wound around the blade or the blade is blocked, or the motor or its controller is faulty.",
      )
    : tr(
        "The mow motor didn't reach its speed in time (mower_logic/mower_spinup_timeout), so the mower triggered an emergency stop. Often grass is wound around the blade or the blade is blocked, or the motor or its controller is faulty.",
      );

// MowBite OS started on an older backup of its data (backupOf: when that was made, unix s). confirm: the map changed
// since the update, nothing mows by itself until it's confirmed in the app
export const rollbackWent = (backupOf: number | undefined) =>
  backupOf
    ? tr('MowBite OS reset its data to the backup from {when}.', {when: numericDayClock(backupOf)})
    : tr('MowBite OS reset its data to an older backup.');
export const rollbackMap = (confirm: boolean) =>
  confirm
    ? tr('The map is the one from back then, changes since the update are missing.')
    : tr("Map and planner settings haven't changed since the update, the mower mows as usual.");
export const rollbackHeld = () => tr("Until it's confirmed, the mower won't mow by itself.");
export const rollbackText = (backupOf: number | undefined, confirm: boolean) =>
  [rollbackWent(backupOf), rollbackMap(confirm), ...(confirm ? [rollbackHeld()] : [])].join(' ');
const rollbackHelp = (e: MowerEvent, confirm: boolean) =>
  [rollbackText(e.backup_of, confirm), ...(confirm ? [tr('Check the map and the areas, then confirm it on the dashboard.')] : [])].join(' ');

// what a reason is about and what to do, a sentence or two each. stop button, lift and bumper go by SET_OFF_AT instead
export const EMERGENCY_HELP: Record<string, string> = {
  TIMEOUT_INPUTS:
    "The board's inputs (STOP buttons, lift sensors and bumpers) didn't report in time, so it can't tell whether one was set off. Check the cables to them, then reset the emergency stop.",
  TIMEOUT_HIGH_LEVEL:
    "The board heard nothing from the mower's software for too long: it was still starting, restarting or had crashed, or the connection to the board dropped. Once the software runs again, reset the emergency stop.",
  SERVICE_NOT_READY: "A part of the board's firmware wasn't ready yet, usually right after turning on. Wait a moment, then reset the emergency stop.",
  FIRMWARE_INCOMPATIBLE:
    "The board's firmware doesn't fit the mower's software, so the motors stay off. Update the firmware or the software so they fit, a reset doesn't help before that.",
  MOWER_RPM_LIMIT:
    'The mow motor turned outside its allowed speed. Check the blade (grass wound around it, blocked or loose) and the mow motor, then reset the emergency stop.',
  TILT: 'It stood tilted further than allowed, on a slope or lifted on one side, so the wheels and the blade went off. Stand it level: a reset only goes through below its release angle.',
  FENCE:
    "While driving on its own it got too far out of the area it may drive in, or into an obstacle, and the path follower hadn't stopped it. Check the map and the GPS at that spot. The reset always goes through.",
  STUCK:
    "The wheels turned, but by the GPS the mower didn't move along with them: stuck, slipping on wet grass or caught on something. Free it and have a look at the spot, then reset the emergency stop.",
  IMU_TIMEOUT: "The IMU's data stopped coming, without it the tilt can't be watched. Once can be a hiccup, if it happens again check the IMU and its connection.",
  MOWER_NOT_STOPPED: 'The blade was turned off but kept turning faster than allowed. Let it run down, then check that the mow motor stops when told to.',
  WHEEL_RUNAWAY:
    "A wheel turned against the drive command: still turning after a stop, faster than told or the wrong way. Usual causes: pushed, rolling down a slope, or a faulty motor controller on a wheel. Which wheel and how fast is in the log from that moment.",
  FOREIGN_HOST:
    "Another computer or program is talking to the mower's board, for example another mower software still running. End the program or disconnect the computer: a reset only goes through once only MowBite OS talks to the board.",
  DRIVER_STALL: 'The hardware driver hung for too long, so the mower stopped to be safe. Once can be a load peak, if it happens again the log from that moment says more.',
  INPUTS_LEARNING:
    'The mower is watching its inputs to assign them. Meanwhile no sensor triggers a stop, so it does not drive or mow. Finish or cancel the assignment in the setup, MowBite OS restarts after it.',
  BOARD_NOT_HEARD:
    "No matching board reports at the chosen mower's port, so MowBite OS sends nothing there. Check that the right mower is chosen and the board has power, otherwise choose another mower in the setup. This ends by itself once the board answers.",
  REMOTE_STOP: 'A stop sent over the network set off the emergency stop while the mower was driving, mowing or working. Look at the mower and around it before carrying on.',
  UNEXPECTED_RESTART:
    "MowBite OS wasn't shut down properly while the mower was working, or the kernel crashed. The mower waits for a reset, also after turning it off and on. Look at the mower and around it, then reset the emergency stop. The activity says what happened.",
};

// FIRMWARE_INCOMPATIBLE on OpenMower, with its command
const FIRMWARE_ON_OPENMOWER =
  "The board's firmware doesn't fit OpenMower's version, so the motors stay off. Update the firmware with openmower update-firmware, a reset doesn't help before that.";

// why MowBite OS started again (UNEXPECTED_RESTART), whether it holds and what to do
export const RESTART_CAUSE: Record<string, string> = {
  KERNEL_CRASH: "The mower's operating system crashed and started again.",
  OS_CRASH: 'MowBite OS ended without its own stop and started again: crashed, killed or out of memory.',
  POWER_LOSS: 'The mower started again while MowBite OS ran: power cut, battery out, hard reset, power key held or a hang.',
  NODE_STALLED: 'A part of MowBite OS stopped responding, so MowBite OS was ended and started again.',
};
function restartText(e: MowerEvent): string | undefined {
  const cause = RESTART_CAUSE[e.reason ?? ''];
  const said = cause ? [tr(cause)] : [];
  if (e.reason === 'NODE_STALLED' && typeof e.stalled?.node === 'string') said.push(tr('The part that hung: {node}.', {node: e.stalled.node}));
  if (e.reason === 'KERNEL_CRASH' && e.detail) said.push(tr('The kernel said: "{detail}".', {detail: e.detail}));
  if (e.hold === false) said.push(tr('The mower was idle, so nothing is locked and it continues by itself.'));
  else if (e.hold) {
    if (e.reason === 'KERNEL_CRASH') said.push(tr("It doesn't drive or mow until the emergency stop is reset, whatever it did before."));
    else if (e.state_before === 'IDLE') said.push(tr('It still waits for the reset after an earlier restart.'));
    else if (e.reason === 'POWER_LOSS') said.push(tr("Any such interruption while it works locks the mower until the emergency stop is reset. That's on purpose, not a fault."));
    else said.push(tr("It was working, so it doesn't drive or mow until the emergency stop is reset."));
    said.push(tr('Look at the mower and around it, then reset the emergency stop.'));
  }
  if (e.reason === 'KERNEL_CRASH' || e.reason === 'OS_CRASH' || e.reason === 'NODE_STALLED') said.push(tr('If it happens again, create a support package.'));
  return said.join(' ') || undefined;
}

// an area not driven in one go (AREA_RECORDED driven_reason), the words of MowBite OS's contract
export const NOT_DRIVEN_HELP: Record<string, string> = {
  MANUAL_POINT:
    'At least one point was set by hand, so nothing shows that the mower drove the line forward. The area is mowed as usual, only without the exact edge. For the exact edge, record the area again driving forward with automatic points.',
  NO_HEADING:
    "The mower didn't know its heading yet while recording. The area is mowed as usual, only without the exact edge. Drive straight for a few meters first, then record again for the exact edge.",
  INTERRUPTED:
    'Automatic points were off for a while, points were undone, or the position was inaccurate, missing or jumped. The area is mowed as usual, only without the exact edge. For the exact edge, record the area again driving forward without a break.',
  REVERSED:
    "The mower reversed while recording. The points ahead of it were taken back, but the line wasn't driven forward in one go there. The area is mowed as usual, only without the exact edge. For the exact edge, record the area again without reversing.",
  CLOSING:
    "At the end of the recording the mower didn't drive over the start of the line along its heading, so the piece between the end and the start was never driven. The area is mowed as usual, only without the exact edge. For the exact edge, record again and at the end drive on past the start until the track crosses it.",
  GAP:
    'Two points, or the last and the first point, are more than 30 cm apart. The area is mowed as usual, only without the exact edge. Drive more slowly and record again for the exact edge.',
  DIRECTION:
    "A piece of the line doesn't follow the heading of the mower, for example after reversing or a step sideways. The area is mowed as usual, only without the exact edge. For the exact edge, record the area again driving forward all the way.",
  SHARP_TURN:
    "The line turns by more than 120 degrees at one spot, where it isn't certain which way the mower turned. The area is mowed as usual, only without the exact edge. Drive turnarounds as curves and record again for the exact edge.",
};

// why reset_emergency didn't let go and what to do
const NO_ANSWER_HELP = "A part of MowBite OS didn't answer. Try again in a moment. The log from that moment has more.";
export const RESET_REFUSED_HELP: Record<string, string> = {
  STILL_TILTED: 'Stand it level, then reset it again.',
  TILT_UNKNOWN: "Without fresh IMU data the mower can't check whether it's standing level. Try again in a moment. If it stays that way, check the IMU and its connection.",
  FOREIGN_HOST: 'First disconnect the other computer or end the program that talks to the board, then reset the emergency stop again.',
  RESTART_HOLD_STAYS: "The mower couldn't delete its saved lock, so the emergency stop stays. Try again in a moment. If it stays, the log from that moment has more.",
  STILL_ACTIVE: 'The mower accepted the reset, but the emergency stop stays on, for example because the mower is lifted or STOP is still pressed. Put it down, let go of STOP, then reset the emergency stop again.',
  LATCH_CHANGED: 'Another emergency stop reason came up after STOP was pressed, so the emergency stop stays. Check the mower, then reset the emergency stop again.',
  LEARNING: 'The emergency stop stays on while the mower assigns its inputs. Finish or cancel the assignment in the setup.',
  SILENT: 'A safety check of the setup is running, the emergency stop stays on until it is over. Then reset the emergency stop again.',
  NO_ANSWER: NO_ANSWER_HELP,
  DRIVER_MISSING: NO_ANSWER_HELP,
  SAFETY_MISSING: NO_ANSWER_HELP,
};

// what still holds the emergency after a reset was taken (STILL_ACTIVE), by the names of its bits
function stillHolding(bits: unknown): string {
  if (!Array.isArray(bits)) return '';
  const named = emergencyText(bits.filter((b): b is string => typeof b === 'string' && b !== 'UNKNOWN'));
  const unknown = bits.includes('UNKNOWN') ? tr('a reason without a name') : '';
  return [named, unknown].filter(Boolean).join(', ');
}

// the gesture that releases the emergency with STOP at the mower, where it has one (system.info stop_release)
export function stopReleaseText(r: StopRelease): string {
  const s = (v: number) => fmt(v, Number.isInteger(v) ? 0 : 1);
  return tr('Or reset the emergency stop on the mower: leave STOP alone for {free} s, then hold it for at least {hold} s and let go before {max} s.', {
    free: s(r.free_s),
    hold: s(r.hold_s),
    max: s(r.max_hold_s),
  });
}

// a refused reset where it's reset, under the emergency stop and its reasons
export function resetRefusedText(e: MowerEvent): string {
  const why = reasonText(e);
  return why ? tr('Not reset: {reason}', {reason: why}) : tr('Not reset');
}

// between mows an entry opens for an emergency stop and for what has an explanation, the others are only text
export const opens = (e: MowerEvent, os = false) => e.type === 'EMERGENCY' || !!explain(e, undefined, undefined, os);

// what the mower's code does when it logs these, the event itself carries nothing more
// gpsTimeout: the mower's mower_logic/gps_timeout in seconds, if known
export function explain(e: MowerEvent, state?: string, gpsTimeout?: number, os = false): string | undefined {
  switch (e.type) {
    case 'STATE':
      // MowBite OS says whether it goes on by itself
      if (e.state !== 'PAUSED' || !e.reason || !os) return undefined;
      if (e.resume === 'auto')
        return POSITION_PAUSE.includes(e.reason)
          ? tr('It continues by itself once the position has been good for a while.')
          : e.reason === 'OBSTACLE'
            ? tr('Careful: Once the camera sees the spot stay clear or the mower finds a way around, it resumes mowing on its own, with the blade running. Press STOP on the mower first if you need to get close.')
            : tr('It goes on by itself once that is over.');
      if (e.reason === 'NO_WAY_AROUND')
        return tr('It waits where it is. Take the obstacle away, then continue: it drives its plan as before and no longer avoids the spot.');
      if (e.reason === 'LIFTED_BRIEFLY') return tr('The blade is off, and the mower is waiting. Check why it was lifted. If everything is OK, tap "Continue".');
      if (e.reason === 'SCHEDULE')
        return tr("The schedule ended mowing, but it can't go home by itself from here, so it waits where it is. Continue it or bring it home, the next plan continues the mow.");
      // a reason to go home, but it has no way there (no docking station, no contacts at the back)
      if (homeReason(e.reason) && e.reason !== 'MANUAL') {
        const wait = tr("It can't go home by itself from here, so it waits where it is until you continue it.");
        return CONTINUE_WHEN[e.reason] ? `${wait} ${tr(CONTINUE_WHEN[e.reason])}` : wait;
      }
      return e.resume === 'user' && e.reason !== 'MANUAL' ? tr('It waits where it is until you continue it.') : undefined;
    case 'MOWING_REFUSED':
      if (e.reason === 'DATA_ROLLBACK') return rollbackHelp(e, true);
      return tr('The mower stays where it is. Once the reason is gone, start it again.');
    case 'DATA_ROLLBACK':
      return e.what === 'restored' ? rollbackHelp(e, !!e.confirm) : undefined;
    case 'REMOTE_ACCESS_EXPIRES':
      return tr("Renew the sign-in in Settings › Mower › Remote access. This also works when you're away.");
    case 'GEOMETRY_CHANGED': {
      const small = (e.below_default ?? []).map((k) => tr(SIZE_NAMES[k] ?? readable(k)));
      return small.length ? tr('Set smaller than the factory values: {sizes}.', {sizes: small.join(', ')}) : undefined;
    }
    case 'UNDOCKING_FAILED':
      if (e.reason === 'no_gps')
        return tr(
          'It got out of the dock but had no RTK fix in time and stopped. Check the NTRIP corrections and whether the GPS antenna has a clear sky view there.',
        );
      return tr(
        "It couldn't drive the short way out of the dock (backward, then turning) and gave up. Usual causes: the mower's idea of its heading is off while it stands in the dock, it's blocked (wheels, grass, bumper), or it's still in an emergency stop.",
      );
    case 'DOCKING_RETRY':
    case 'DOCKING_FAILED': {
      const why = dockTryText(e);
      return GUIDED[e.guide ?? ''] ? [tr(GUIDED[e.guide!]), why].filter(Boolean).join(' ') : why;
    }
    case 'DOCKING_TEST_RUN':
      if (e.ok || e.run === undefined || e.of === undefined) return undefined;
      return e.run < e.of ? tr('The test ended here, the runs after it were not driven.') : tr('The test ended here.');
    case 'DOCKING_DIRECT':
      return tr(
        'The planner gave no path to the dock ({why}), so the mower drives straight to the point in front of it ({m} m). It was checked first that the mower fits along that way.',
        {why: reasonText({...e, reason: e.cause}), m: fmt(e.distance ?? 0, 0)},
      );
    case 'DOCKING_WITHOUT_MARKER':
      return dockCameraText(e);
    // MowBite OS's catalog has these words
    case 'DOCK_OUTSIDE_AREAS':
      return e.reason === 'STATION_OUTSIDE'
        ? tr('Record a navigation area around the dock that touches the mowing area.')
        : tr('Record the mowing area or a navigation area up to and around the dock.');
    case 'DRIVE':
      if (e.reason !== 'TRANSIT_FAILED') return undefined;
      if (e.cause === 'START_OUTSIDE') return tr('Drive the mower back into an area by remote control, then try again.');
      if (e.cause === 'NOT_READY') return tr('Try again in a moment.');
      if (!e.cause || e.cause === 'NO_WAY' || e.cause === 'GOAL_OUTSIDE')
        return tr('Record the mowing area or a navigation area up to the goal, and keep obstacle areas away from the way.');
      return undefined;
    case 'OBSTACLE_BUMPED':
      return tr("It avoids the spot until it's back in the dock. If no way leads past it, it pauses.");
    case 'REMOTE_STOP':
      return tr('A stop that needs no login stopped the mower. It drives again only once the emergency stop is reset in the app or STOP is held on the mower.');
    case 'NAVIGATION_ERROR':
      return tr(
        "It couldn't follow the mowing path and the recovery didn't help, so it paused. Often something is in the way, or the path runs too close to an obstacle or the edge.",
      );
    case 'GPS':
      if (e.available || state !== 'MOWING') return undefined;
      if (os)
        return tr('The RTK fix had been gone for longer than the mower allows, so it stopped with the blade off and waits until the fix is back.');
      return gpsTimeout !== undefined
        ? tr(
            'The RTK fix had been gone for about {n} s: xbot_positioning still takes a lost fix as good for 10 s, after that the mower keeps driving on wheel odometry for {timeout} s (mower_logic/gps_timeout). Then it stops with the blade off and waits until the fix is back.',
            {n: Math.round(gpsTimeout) + 10, timeout: Math.round(gpsTimeout)},
          )
        : tr(
            'The RTK fix had been gone for longer than the mower allows (mower_logic/gps_timeout), so it stopped with the blade off and waits until the fix is back.',
          );
    case 'EMERGENCY': {
      if (!e.emergency) return undefined;
      const flags = emergencyFlags(e.reason);
      const own = flags.filter((f) => EMERGENCY_HELP[f]);
      if (own.length) return own.map((f) => tr(!os && f === 'FIRMWARE_INCOMPATIBLE' ? FIRMWARE_ON_OPENMOWER : EMERGENCY_HELP[f])).join(' ');
      if (flags.includes('MOWER_RPM_TIMEOUT')) return spinupFailed(os);
      // on MowBite OS only a latch from above or one the board still held, what the driver stops for has its own bits
      if (flags.includes('HIGH_LEVEL'))
        return os
          ? tr(
              'Software above the board triggered the emergency stop (a part of MowBite OS or a tool), or the board still held it from before. The log from that moment says why. The emergency stop has to be reset before it drives again.',
            )
          : tr(
              'OpenMower stopped the mower itself, for example because the position, the wheel data or a motor controller stopped coming. The ROS log from that moment says why. The emergency stop has to be reset before it drives again.',
            );
      if (flags.some((f) => BIT.test(f)))
        return tr("A reason MowBite doesn't know yet, a newer version may. The log from that moment says more. The emergency stop has to be reset before it drives again.");
      const at = flags.flatMap((f) => SET_OFF_AT[f] ?? []);
      if (!at.length) return undefined;
      // (a STOP button alone leaves nothing to free the mower from)
      return at.every((a) => a === 'stop')
        ? tr('Reset the emergency stop so the mower can drive again.')
        : tr('Free the mower and reset the emergency stop so it can drive again.');
    }
    // the emergency stop stays as it was
    case 'EMERGENCY_RESET_REFUSED': {
      const holding = e.reason === 'STILL_ACTIVE' ? stillHolding(e.bits) : '';
      if (holding) return tr('Still active: {what}. Clear that, let go of STOP, then reset it again.', {what: holding});
      return tr(RESET_REFUSED_HELP[e.reason ?? ''] ?? "MowBite OS didn't clear the emergency stop. Try again in a moment, the log from that moment says more.");
    }
    case 'UNEXPECTED_RESTART':
      return restartText(e);
    case 'INCIDENT':
      return [tr('MowBite OS kept what its processes logged around this moment, to look into it later.'), ...(e.detail ? [tr('Details: {what}', {what: e.detail})] : [])].join(' ');
    case 'MOW_MOTOR_SPINUP_FAILED':
      // MowBite OS pauses, OpenMower stops with an emergency
      return os
        ? tr(
            "The mow motor didn't reach its speed in time, so mowing paused. Often grass is wound around the blade or the blade is blocked, or the motor or its controller is faulty.",
          )
        : spinupFailed(false);
    case 'AREA_RECORDED':
      if (e.driven !== false) return undefined;
      return tr(NOT_DRIVEN_HELP[e.driven_reason ?? ''] ?? "It wasn't driven forward in one go. The area is mowed as usual, only without the exact edge.");
    case 'RECORDED_BODY_KEPT':
      return tr(
        "The mower's new dimensions couldn't be saved with the areas recorded with it, they keep the old ones. Change the dimensions again, or record the areas again for the exact edge.",
      );
    case 'RECORDING_REFUSED':
      if (e.reason === 'REVERSING')
        return tr(
          'While the mower reverses, the recording takes back the points ahead of it and adds none. The area then no longer counts as driven in one go and is mowed without the exact edge. Drive forward to record.',
        );
      return e.action === 'point'
        ? tr(
            "While the position is that inaccurate, the mower records no points. Once it's good again, the line continues straight from the last good point.",
          )
        : tr('The recording stays open, nothing recorded so far is lost. Once the reason is gone, try the step again.');
    case 'AREA_SKIPPED':
      // MowBite OS's catalog has these words
      if (e.reason === 'BODY_OUT') return tr('Record the area larger or check the settings of the planner.');
      if (e.reason === 'NO_PLAN' || (e.reason === 'PLAN_TIMEOUT' && !e.called_home)) return tr('Check the shape of the area and the settings of the planner.');
      if (e.reason === 'START_UNREACHABLE') return tr('Check that a drivable area connects the mower with this area.');
      if (e.reason === 'OBSTACLES_COVER_REST') return tr('Take the obstacles away and mow the area again later.');
      return undefined;
    case 'PIECE_LEFT_OUT': {
      const t = LEFT_OUT[e.reason ?? ''];
      return [t && tr(t.help), e.retry ? tr('As soon as the rest of the area is done, it comes back for it once.') : tr('It stays unmowed in this job.'), t && tr(t.fix)]
        .filter(Boolean)
        .join(' ');
    }
    case 'SETTING_CHANGED': {
      const change = e.what === 'confirmed' ? undefined : SETTING_CHANGES[e.reason ?? ''];
      return change && `${tr(change.help)} ${tr(change.fix)}`;
    }
    case 'JOB_COMPLETE':
    case 'JOB_RESET': {
      const n = e.left_out_pieces ?? 0;
      if (n < 1) return undefined;
      const m = fmt(e.left_out ?? 0, 0);
      return n === 1 ? tr('1 piece ({m} m) stayed unmowed.', {m}) : tr('{n} pieces ({m} m) stayed unmowed.', {n, m});
    }
    case 'CHARGING_LOST':
      return e.reason === 'NO_DOCK_CONTACT'
        ? tr("It lost the charging contacts for more than 10 s without driving itself: pushed, lifted, or the contacts don't touch well. It doesn't drive off by itself.")
        : tr(
            "It's standing on the contacts, but no charging current flows. Check that the dock has power (socket, timer, power supply) and the contacts are clean. Once it charges again, the activity shows Docked.",
          );
    case 'DOCKING':
      if (e.reason === 'TEST')
        return tr('It docks by the dock camera alone from where it stood, without map or position, slowly and with the blade off. Stop docking or STOP on the mower ends it.');
      if (e.reason === 'PLANNER_TIMEOUT' || e.reason === 'PLANNER_MISSING')
        return tr("The planner didn't answer while mowing, so the mower is going to the dock. The mow is kept: start mowing again later. If it stays that way, restart MowBite OS.");
      if (e.reason === 'UNATTENDED') return `${tr(UNATTENDED.help)} ${tr(UNATTENDED.fix)}`;
      if (e.reason === 'SCHEDULE') return tr("The plan's time is up or its areas are paused. The next plan continues the mow.");
      if (isReasonCode(e.reason))
        return e.reason === 'MANUAL'
          ? undefined
          : e.resume === 'auto'
            ? tr('It mows on by itself once that is over.')
            : tr('In the dock it waits until it is started again.');
      return homeReason(e.reason) === 'hot'
        ? tr("The mow motor reached mower_logic/motor_hot_temperature. Once it's down to motor_cold_temperature it mows on by itself in semi-automatic or automatic mode, otherwise it waits for a start.")
        : undefined;
  }
}

// a try at docking that failed, why and what it does now; undefined where MowBite OS's message in the line says it
function dockTryText(e: MowerEvent): string | undefined {
    if (e.reason === 'NO_CHARGE_CURRENT') {
      const seen =
        typeof e.current === 'number' && typeof e.limit === 'number'
          ? tr('It got onto the charging contacts, but only {a} A came, at least {limit} A were expected.', {a: fmt(e.current, 2), limit: fmt(e.limit, 2)})
          : tr('It got onto the charging contacts, but no charging current flowed.');
      const then = e.type === 'DOCKING_FAILED' ? tr('It gave up and stays on the contacts.') : tr('It backs out and tries again.');
      return `${seen} ${then} ${tr('Check that the dock has power (socket, timer, power supply) and the contacts are clean.')}`;
    }
    const camera = dockCameraText(e);
    if (camera) return camera;
    const test = DOCK_TEST_CAUSES[e.cause ?? ''];
    // (the next try may drive off while someone pushes it)
    if (test) return `${tr(test.help)} ${tr(e.type === 'DOCKING_RETRY' ? 'It will try again on its own. Keep your distance.' : test.fix)}`;
    // the planner's causes, reasons of their own
    if (e.cause && REASONS[e.cause]) {
      const why = reasonText({...e, reason: e.cause});
      const way =
        e.direct_blocked === true
          ? tr("The planner gave no path to the dock ({why}) and the straight way there wasn't clear.", {why})
          : e.direct_blocked === false
            ? tr("The planner gave no path to the dock ({why}) and the mower didn't get there on the straight way either.", {why})
            : tr('The planner gave no path to the dock ({why}).', {why});
      const then =
        e.type === 'DOCKING_FAILED'
          ? tr('It waits where it is. Send it home again later. If it stays that way, restart MowBite OS.')
          : tr('It tries again.');
      return `${way} ${then}`;
    }
    // MowBite OS: it didn't set off for the dock
    if (e.type === 'DOCKING_FAILED' && e.attempts === undefined && isReasonCode(e.reason))
      return tr("Without a good enough position and heading it couldn't set off for the dock, so it waits where it is. Once the GPS is good again, send it home.");
    if (e.reason === 'dock_failed' && e.message) return undefined;
    return e.reason === 'dock_failed'
      ? tr(
          "It was in front of the dock but didn't get charging contact, so it backed out to try again. Check the contacts and whether the dock position on the map is still right.",
        )
      : tr(
          "It couldn't reach the point in front of the dock. Usually the GPS fix was bad or the way there is blocked or outside the navigation area.",
        );
}

// what the mower does after the dock camera didn't lead it in, by event
export const AFTER_CAMERA: Record<string, string> = {
  DOCKING_FAILED: 'It gave up and waits where it is.',
  DOCKING_WITHOUT_MARKER: 'This time it docks by its position, which is less exact.',
};

// the dock camera didn't lead it in: what was wrong, what the camera said and what helps, the catalog's words;
// undefined for a cause that isn't the camera's
function dockCameraText(e: MowerEvent): string | undefined {
  const cause = DOCK_CAUSES[e.cause ?? ''];
  if (!cause) return undefined;
  const detail = DOCK_DETAILS[e.detail ?? ''];
  const said = detail ? [tr('The camera said: {what}.', {what: tr(detail.name)}), ...(detail.help ? [tr(detail.help)] : [])] : [];
  const then = tr(AFTER_CAMERA[e.type] ?? 'It backs out and tries again.');
  return [tr(cause.help), ...said, then, tr(detail?.fix ?? cause.fix)].join(' ');
}

// where open_mower_ros writes the event and the line it logs at the same moment, none on MowBite OS
export function eventSource(e: MowerEvent, om: boolean): {file: string; url: string; log?: string} | undefined {
  // (MowBite OS's own names don't come from there)
  if (!om || (isReasonCode(e.reason) && e.type !== 'EMERGENCY')) return undefined;
  const src = (file: string, log?: string) => ({file, url: LOGIC_SOURCE + file, log});
  switch (e.type) {
    case 'UNDOCKING_FAILED':
      return src('behaviors/UndockingBehavior.cpp', e.reason === 'no_gps' ? 'Could not get GPS.' : 'Error during undock');
    case 'DOCKING_RETRY':
      return src('behaviors/DockingBehavior.cpp', e.reason === 'dock_failed' ? 'Error during docking.' : 'Error during docking approach.');
    case 'DOCKING_FAILED':
      return src('behaviors/DockingBehavior.cpp', 'Giving up on docking');
    case 'NAVIGATION_ERROR':
      return src('behaviors/MowingBehavior.cpp', 'MowingBehavior: (MOW) PAUSED due to MBF Error at …');
    case 'MOW_MOTOR_SPINUP_FAILED':
      return src('behaviors/MowingBehavior.cpp', 'Mower motor failed to reach … RPM within …s. Entering emergency.');
    case 'EMERGENCY':
    case 'GPS':
      return src('mower_logic.cpp');
  }
}

// one event as it comes live on events/json, null for anything that isn't one
export function parseEvent(payload: string): MowerEvent | null {
  try {
    const e = JSON.parse(payload);
    return e && typeof e === 'object' && typeof e.type === 'string' ? {...e, id: String(e.id ?? ''), t: Number(e.t) || Date.now() / 1000} : null;
  } catch {
    return null;
  }
}

// the job is over: mowed to the end or dropped
export const jobOver = (e: MowerEvent) => e.type === 'JOB_COMPLETE' || e.type === 'JOB_RESET';

// the line as it is in the file: id, t, type, the event's own fields, then position and ids
export function rawLine(e: MowerEvent): string {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- worked out here, not in the file
  const {id, t, type, x, y, job_id, session_id, sentHome, ...rest} = e;
  return JSON.stringify({id, t, type, ...rest, x, y, job_id, session_id});
}

export type Outcome =
  | 'done'
  | 'nothing'
  | 'paused'
  | 'battery'
  | 'rain'
  | 'hot'
  | 'battery_hot'
  | 'dark'
  | 'no_charge'
  | 'undock_failed'
  | 'dock_failed'
  | 'emergency'
  | 'interrupted'
  | 'manual'
  | 'returned'
  | 'stopped'
  | 'running';

export interface Run {
  start: number;
  end: number;
  events: MowerEvent[];
  areas: string[];
  bladeSeconds: number;
  problems: number;
  outcome: Outcome;
  jobId?: string;
}

export type Entry = {kind: 'run'; run: Run} | {kind: 'event'; event: MowerEvent};

// the run that ended a job with something mowed in it, before a break for charging too (runs: the ones around it)
export const endedMow = (run: Run, runs: Run[]) =>
  run.outcome === 'done' || (run.outcome === 'nothing' && runs.some((r) => !!r.jobId && r.jobId === run.jobId && r.bladeSeconds > 0));

// each event with the state the mower was in at that moment
export function withState(events: MowerEvent[]): {event: MowerEvent; state?: string}[] {
  let state: string | undefined;
  return events.map((event) => {
    const before = state;
    if (event.type === 'STATE') state = event.state;
    return {event, state: before};
  });
}

// A run starts when the mower leaves the dock and ends when it's docked again (or idle/off). Everything
// in between belongs to it, the rest (boot, shutdown, gps while parked) stays a loose event.
// sent home in the middle of a path, OpenMower also reports a navigation error (MowingBehavior.cpp checks for a pause
// there but not for an abort). it's the one the docking follows within a moment, a real one pauses the mower
const SENT_HOME_WITHIN = 2; // s
export function markSentHome(sorted: MowerEvent[]): MowerEvent[] {
  return sorted.map((e, i) => {
    if (e.type !== 'NAVIGATION_ERROR') return e;
    for (let j = i + 1; j < sorted.length && sorted[j].t - e.t <= SENT_HOME_WITHIN; j++) {
      if (sorted[j].type === 'STATE' && sorted[j].state === 'DOCKING') return {...e, sentHome: true};
    }
    return e;
  });
}

// MowBite OS from api 4 on: charging in the dock only once DOCKED says the current came, it's newer than what leaves it
// unconfirmed: a start of MowBite OS, a docking or undocking given up, the charge lost, the mower off the contacts
// (setting off, or seen off them: left is the time of the newest event then, in the mower's clock, -Infinity for none).
// null when the events have none of them. slow: CHARGING_SLOW, only a small current so far (a battery charged gently, api 112)
export type ChargeConfirmed = boolean | 'slow' | null;
const UNCONFIRMS = new Set(['BOOTED', 'CHARGING_LOST', 'DOCKING_FAILED', 'UNDOCKING_FAILED', 'UNDOCKED']);
export function chargeConfirmed(events: readonly MowerEvent[], left?: number): ChargeConfirmed {
  const sorted = [...events].sort((a, b) => a.t - b.t);
  for (let i = sorted.length - 1; i >= 0; i--) {
    const e = sorted[i];
    if (left !== undefined && e.t <= left) return false;
    if (e.type === 'DOCKED') return true;
    if (e.type === 'CHARGING_SLOW') return 'slow';
    if (UNCONFIRMS.has(e.type) || (e.type === 'STATE' && e.state !== 'IDLE' && e.state !== 'AREA_RECORDING')) return false;
  }
  return left !== undefined ? false : null;
}

// since when the mower holds this state, in the dock not from before it came onto the contacts: put there by hand it stays
// IDLE. undefined when the newest state change is another one, older mowers don't record every one (a pause, say)
export function heldSince(events: readonly MowerEvent[], state: string, docked: boolean): number | undefined {
  const last = events.filter((e) => e.type === 'STATE').pop();
  if (last?.state !== state) return undefined;
  const dock = docked ? events.filter((e) => e.type === 'DOCKED').pop() : undefined;
  return Math.max(last.t, dock?.t ?? last.t);
}

// OpenMower paused while it undocks says that it heads home until it stops (checkSafety), left out: it goes nowhere then
const withoutPauseEcho = (sorted: MowerEvent[]): MowerEvent[] =>
  withState(sorted).flatMap(({event: e, state}) => (e.type === 'DOCKING' && e.reason === 'Manual pause' && state === 'UNDOCKING' ? [] : [e]));
// the events by time, each as what it was
export const corrected = (sorted: MowerEvent[]): MowerEvent[] => markSentHome(withoutPauseEcho(sorted));

// os: the mower runs MowBite OS, it doesn't dock yet (until its stage 4): idle after mowing ends the run there, no DOCKED
// comes. on OpenMower idle in the middle of a run (an emergency, put in the dock by hand) goes on until it's docked
export function groupRuns(events: MowerEvent[], live: boolean, now = Date.now() / 1000, os = false): Entry[] {
  const sorted = corrected([...events].sort((a, b) => a.t - b.t));
  const out: Entry[] = [];
  let run: MowerEvent[] | null = null;

  // cut: OpenMower started again while it ran (a restart, the power was gone). hand: the blade on in recording mode,
  // mowing by hand (the mowing hours count it too)
  let hand = false;
  const close = (finished: boolean, cut = false, parked = false) => {
    if (run?.length) out.push({kind: 'run', run: summarize(run, finished || !live, now, cut, hand, parked, os)});
    run = null;
    hand = false;
  };
  // the state the mower is in, from its state events
  let state: string | undefined;

  for (const e of sorted) {
    const starts = e.type === 'STATE' && (e.state === 'UNDOCKING' || e.state === 'MOWING');
    // (a run going out straight from mowing by hand is a run of its own)
    if (run && hand && starts) close(true);
    if (!run && e.type === 'BLADES' && e.enabled && state === 'AREA_RECORDING') {
      run = [];
      hand = true;
    }
    if (e.type === 'STATE') state = e.state;
    if (run && e.type === 'BOOTED') close(true, true);
    // leaving the dock always starts a new run, also when the last one never got back (put in the dock by hand). not the
    // way out again of a docking that's tried once more
    const before = run ? (run as MowerEvent[]).filter((r) => r.type === 'STATE').pop()?.state : undefined;
    if (run && e.type === 'STATE' && e.state === 'UNDOCKING' && before !== 'DOCKING') close(true);
    if (!run && starts) run = [];
    if (!run) {
      out.push({kind: 'event', event: e});
      continue;
    }
    run.push(e);
    const ends =
      // by hand: the blade off, or recording mode left with it still on
      (hand && ((e.type === 'BLADES' && !e.enabled) || (e.type === 'STATE' && e.state !== 'AREA_RECORDING'))) ||
      e.type === 'DOCKED' ||
      e.type === 'SHUTDOWN' ||
      (e.type === 'STATE' && e.state === 'IDLE' && run.some((r) => r.type === 'UNDOCKING_FAILED' || r.type === 'DOCKING_FAILED'));
    // (a docking, from stage 4 on, ends it the usual way). a docking or undocking called off goes idle straight from it
    const parked =
      os &&
      !hand &&
      e.type === 'STATE' &&
      e.state === 'IDLE' &&
      (before === 'DOCKING' ||
        before === 'UNDOCKING' ||
        !run.some((r) => (r.type === 'STATE' && (r.state === 'DOCKING' || r.state === 'UNDOCKING')) || r.type === 'DOCKED' || r.type === 'UNDOCKED'));
    if (ends || parked) close(true, false, parked && !ends);
  }
  close(false);
  return out;
}

// a run still going counts until now: its blade time and its end grow between the events
// parked: ended idle out on the lawn (MowBite OS), os: how bad an event is comes with it
function summarize(events: MowerEvent[], finished: boolean, now: number, cut: boolean, hand: boolean, parked: boolean, os: boolean): Run {
  const areas: string[] = [];
  let bladeSeconds = 0;
  let bladesSince: number | null = null;
  let problems = 0;
  for (const {event: e, state} of withState(events)) {
    if (e.type === 'AREA' && e.area_name && !areas.includes(e.area_name)) areas.push(e.area_name);
    if (e.type === 'BLADES') {
      if (e.enabled && bladesSince === null) bladesSince = e.t;
      if (!e.enabled && bladesSince !== null) {
        bladeSeconds += e.t - bladesSince;
        bladesSince = null;
      }
    }
    if (describe(e, state, os).severity !== 'info') problems++;
  }
  const last = events[events.length - 1];
  // (standing idle, put in the dock by hand say, it isn't going on)
  const going = !finished && events.filter((e) => e.type === 'STATE').pop()?.state !== 'IDLE';
  const end = going ? Math.max(last.t, now) : last.t;
  if (bladesSince !== null) bladeSeconds += end - bladesSince;

  const has = (type: string) => events.some((e) => e.type === type);
  let outcome: Outcome = 'returned';
  if (!finished) outcome = 'running';
  else if (hand) outcome = 'manual';
  // every area left out: complete for the mower, but the blade never ran
  else if (has('JOB_COMPLETE')) outcome = has('AREA_SKIPPED') && !events.some((e) => e.type === 'BLADES' && e.enabled) ? 'nothing' : 'done';
  else if (events.some((e) => e.type === 'EMERGENCY' && e.emergency)) outcome = 'emergency';
  else if (events.some((e) => e.type === 'DOCKING_FAILED' && e.reason === 'NO_CHARGE_CURRENT')) outcome = 'no_charge';
  else if (has('DOCKING_FAILED')) outcome = 'dock_failed';
  else if (has('UNDOCKING_FAILED') && !has('UNDOCKED')) outcome = 'undock_failed';
  else if (cut || last.type === 'SHUTDOWN') outcome = 'interrupted';
  else if (parked) outcome = 'stopped';
  else {
    // why it went home, the last time it did
    const home = events.filter((e) => e.type === 'DOCKING' && homeReason(e.reason)).pop();
    const why = home ? homeReason(home.reason) : null;
    if (why) outcome = why;
  }

  return {
    start: events[0].t,
    end,
    events,
    areas,
    bladeSeconds,
    problems,
    outcome,
    jobId: events.find((e) => e.job_id)?.job_id,
  };
}

export const OUTCOMES: Record<Outcome, {label: string; tone: 'good' | 'neutral' | 'bad' | 'live'}> = {
  done: {label: 'Finished', tone: 'good'},
  nothing: {label: 'Nothing mowed', tone: 'neutral'},
  paused: {label: 'Sent home', tone: 'neutral'},
  battery: {label: 'Back to charge', tone: 'neutral'},
  rain: {label: 'Back because of rain', tone: 'neutral'},
  hot: {label: 'Mow motor too hot', tone: 'bad'},
  battery_hot: {label: 'Battery too hot', tone: 'bad'},
  dark: {label: 'Back at sunset', tone: 'neutral'},
  no_charge: {label: 'In the dock, not charging', tone: 'bad'},
  returned: {label: 'Back in the dock', tone: 'neutral'},
  stopped: {label: 'Stopped on the lawn', tone: 'neutral'},
  undock_failed: {label: 'Undocking failed', tone: 'bad'},
  dock_failed: {label: 'Docking failed', tone: 'bad'},
  emergency: {label: 'Emergency stop', tone: 'bad'},
  interrupted: {label: 'Interrupted', tone: 'bad'},
  manual: {label: 'Mowed by hand', tone: 'neutral'},
  running: {label: 'Running', tone: 'live'},
};
