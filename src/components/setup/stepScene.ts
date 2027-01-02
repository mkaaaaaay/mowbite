import type {StageScene} from '@/components/mower3d/SetupStage';
import type {BoardPart, BoardShown} from '@/lib/mower3d/playBoard';
import {clamp, lerp} from '@/lib/mower3d/matrix';
import {mowerOfProfile, type MowerKey} from '@/lib/mower3d/pick';
import type {DriveAt, GardenStep} from '@/lib/mower3d/playGarden';
import type {Work} from '@/lib/mower3d/propped';
import {emergencyFlags} from '@/lib/events';
import {CHECKED, inputOf, isDriven, type Checked} from '@/lib/mower3d/stepKinds';
import {BODY_SETTINGS} from '@/lib/mowerBody';
import {SET_OFF_AT} from '@/lib/reasonTexts';
import {asked, isFirmwareStep, isRelease, isSummary, type SetupStep} from '@/lib/setup';
import {drivenParts} from '@/lib/setupDrive';
import type {Step, UpdateStatus} from '@/lib/osUpdate';

// What the stage shows of a step: only what the mower says, green once it says the step passed

// the values of the board's check by the part they're about
const VALUES: Record<BoardPart, readonly string[]> = {
  board: ['status_rate', 'firmware', 'link_errors', 'gravity'],
  battery: ['battery'],
  motors: ['motors'],
  inputs: ['inputs'],
};
// a part is right once each of its values is, one without any once the check passed
function goodOf({state, values}: SetupStep): BoardShown['good'] {
  const isGood = (part: BoardPart) => {
    const own = values.filter((v) => VALUES[part].includes(v.id));
    return own.length ? own.every((v) => v.ok === true) : state === 'ok';
  };
  return {board: isGood('board'), battery: isGood('battery'), motors: isGood('motors'), inputs: isGood('inputs')};
}

const CORRECTION = 'correction';

// the checks part by part with turning wheels or blade, and the step of the measurement with one of them that's about the last
// command
const WORK = ['wheels', 'stop_moving', 'no_command', 'silence', 'driver_end', 'blade', 'ground'] as const;
const SETPOINT = 'fw_setpoint';
// the parts with an input to be let go of
const PRESSED = ['stop', 'bumper', 'bumper_left', 'bumper_right', 'lift'];
const UP: SetupStep['state'][] = ['running', 'ok', 'failed'];
export function workOf(step: SetupStep): Work {
  const runs = step.state === 'running';
  const part = (runs && step.parts.find((p) => p.state === 'waiting')?.id) || null;
  return {
    up: UP.includes(step.state),
    runs,
    part,
    asks: asked(step).length > 0,
    input: !!part && PRESSED.includes(part) && step.blocked.some((b) => b.reason === 'INPUT_ACTIVE'),
    failed: step.state === 'failed',
    done: step.parts.filter((p) => p.state === 'ok').length,
  };
}

// how the board holds its inputs: an input is on while the mower's emergency stop names it, not while that's left from the part
// before (blocked)
function latchOf(step: SetupStep, emergency: number): Work {
  const work = workOf(step);
  const input = inputOf(work.part);
  return {...work, input: !!input && !step.blocked.length && emergencyFlags(emergency).some((f) => SET_OFF_AT[f] === input)};
}

// what each step of the measurement is about
function measures({check, symbol}: SetupStep): readonly string[] {
  if (check === 'input') return symbol ? [symbol] : [];
  if (check === 'latch') return ['stop', 'lift', 'bumper'];
  if (check === 'link') return ['board'];
  return check === 'blade' ? ['blade'] : ['wheels'];
}
// what the firmware's release shows as measured: only what every step about it passed for
export function measuredOf(steps: SetupStep[]): Checked[] {
  const all = steps.filter((s) => isFirmwareStep(s) && !isRelease(s));
  return CHECKED.filter((name) => {
    const own = all.filter((s) => measures(s).includes(name));
    return own.length > 0 && own.every((s) => s.state === 'ok');
  });
}

// the steps in the garden by the page they open, they name no check of their own
const GARDEN: Record<string, GardenStep> = {dock: 'station', recording: 'area', calibration: 'calibration', dock_test: 'dock_test', mow: 'mow'};

// what the release shows as checked: only what passed
export function checkedOf(steps: SetupStep[]): Checked[] {
  const passed = steps.filter((s) => s.state === 'ok' && !isFirmwareStep(s)).map((s) => (s.check === 'input' ? s.symbol : s.check));
  return CHECKED.filter((name) => passed.includes(name));
}
// where the mower is on a drive, the same way its rows have it. charger: it's on the contacts
export function driveAt(current: string | undefined, charger: boolean): DriveAt {
  if (current === 'PAUSED') return 'paused';
  const [left, back] = drivenParts(current, false);
  if (left === 'waiting') return 'leaves';
  if (back === 'waiting') return 'returns';
  return left === 'ok' ? 'mows' : charger ? 'docked' : 'stands';
}

// how far an update is by the step it's in and the percent of that one (0..1), each step has its share of the whole
const SHARES: Record<Step, readonly [from: number, to: number]> = {verifying: [0, 0.1], unpacking: [0.1, 0.7], waiting_gate: [0.7, 0.7], switching: [0.7, 0.7], checking: [0.7, 1]};
export function updateShare({phase, percent}: Pick<UpdateStatus, 'phase' | 'percent'>): number {
  if (phase === 'idle') return 0;
  const [from, to] = SHARES[phase];
  return lerp(from, to, clamp((percent ?? 0) / 100));
}

// the step that asks which mower carries the board, null for any other. one that's none of the known ones is a body of light
const [PROFILE, OWN] = ['model', 'own'];
const NO_SIZES = Object.fromEntries(BODY_SETTINGS.map((name) => [name, null])) as Record<(typeof BODY_SETTINGS)[number], null>;
function profileScene(step: SetupStep, given: Record<string, unknown>): StageScene | null {
  const input = step.check === 'choice' ? step.inputs.find((i) => i.name === PROFILE) : undefined;
  if (!input) return null;
  const picked = given[PROFILE] ?? input.value;
  const saved = step.state === 'ok' && picked === input.value;
  if (picked === OWN) return {kind: 'body', mower: null, shown: {model: null, sizes: NO_SIZES, examples: {}, field: null}, saved};
  const mower = typeof picked === 'string' ? mowerOfProfile(picked) : null;
  return {kind: 'platform', mower, shown: {picked: mower}, saved};
}
// how it drives with the number typed in, at rest while it's none
function drivingOf(step: SetupStep, given: Record<string, unknown>, field: string | null) {
  const input = step.inputs.find((i) => i.name === field);
  if (!input || !isDriven(input.name) || input.min === undefined || input.max === undefined) return null;
  const typed = input.name in given ? given[input.name] : input.value;
  const value = typeof typed === 'number' ? typed : Number(input.value);
  return {name: input.name, value: clamp(value, input.min, input.max), min: input.min, max: input.max};
}

export interface Around {
  // MowBite OS starts again for the step
  restarts: boolean;
  // what's picked in it, not saved yet
  given: Record<string, unknown>;
  // the number that's typed in
  field: string | null;
  steps: SetupStep[];
  drive: DriveAt;
  // why the mower's emergency stop is on, as its bits, 0 while it isn't
  emergency: number;
}
// null for a step that has none. mower: null where no model can be shown, which only the choice of one goes without
export function sceneOf(step: SetupStep, mower: MowerKey | null | undefined, {restarts, given, field, steps, drive, emergency}: Around): StageScene | null {
  const profile = profileScene(step, given);
  if (profile || mower === null) return profile;
  const saved = step.state === 'ok';
  const failed = step.state === 'failed';
  const runs = step.state === 'running';
  // (not over before the restart is)
  const [busy, over] = [runs || restarts, saved && !restarts];
  const work = step.id === SETPOINT ? 'setpoint' : step.check === 'link' ? 'link' : WORK.find((check) => check === step.check);
  if (work) return {kind: work, mower, shown: workOf(step), saved};
  if (step.check === 'latch') return {kind: 'latch', mower, shown: latchOf(step, emergency), saved};
  if (isRelease(step)) return {kind: 'measured', mower, shown: {passed: measuredOf(steps), restarts: busy}, saved: over};
  if (step.check === 'hardware') return {kind: 'hardware', mower, shown: {runs: busy, on: over}, saved: over};
  if (step.check === 'board') return {kind: 'board', mower, shown: {runs, failed, good: goodOf(step)}, saved};
  if (step.check === 'driving_values') return {kind: 'driving', mower, shown: {typed: drivingOf(step, given, field)}, saved};
  if (step.check === 'position') {
    const value = step.values.find((v) => v.id === 'accuracy')?.value;
    return {kind: 'fix', mower, shown: {runs, accuracy: typeof value === 'number' ? value : null}, saved};
  }
  if (isSummary(step)) return {kind: 'release', mower, shown: {passed: checkedOf(steps), restarts: busy}, saved: over};
  const garden = step.open && Object.hasOwn(GARDEN, step.open) ? GARDEN[step.open] : null;
  if (garden) {
    const has = (open: string) => steps.some((s) => s.open === open && s.state === 'ok');
    return {kind: 'garden', mower, shown: {step: garden, dock: has('dock'), area: has('recording'), drive}, saved};
  }
  if (step.open === 'ntrip') return {kind: 'correction', mower, shown: {source: 'ntrip', flows: saved}, saved};
  const input = step.inputs.find((i) => i.name === CORRECTION);
  if (!input) return null;
  const picked = given[CORRECTION] ?? input.value;
  const source = picked === 'ntrip' || picked === 'radio' ? picked : null;
  return {kind: 'correction', mower, shown: {source, flows: !!source}, saved: saved && picked === input.value};
}
