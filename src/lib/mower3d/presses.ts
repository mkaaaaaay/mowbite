import {chain, clamp, DEGREE, moved, smooth, turnedX, type Matrix, type Vec3} from './matrix';
import type {Mower3d} from './mower';
import {FIELD, holdOf, sizeOf, type Frame, type Look} from './shows';

// What the setup shows of the mower's safety inputs on its model: where it's pressed and which way, or how it's lifted

export type LiftName = 'lift_front' | 'lift_left' | 'lift_right' | 'lift_short';
export type PressName = 'stop_top' | 'stop_rear' | 'bumper_left' | 'bumper_right';
export interface Press {
  // the arrows run from there to there, beside the mower (m)
  from: Vec3;
  to: Vec3;
  // what they're about, a point of the mower
  at: Vec3;
  look: Look;
  // what glows, and how far it goes in (m)
  part: 'stop' | 'bumper' | 'grip' | null;
  deep: number;
  lift: LiftName | null;
}

// (from below there's no lawn in the way)
const NO_LAWN = 0;
// a bumper of its own gives way further than a hull on springs (m)
const DEEP = {stop: 0.007, bumper: 0.022, hull: 0.01, grip: 0.004};

export const isLift = (name: string): name is LiftName => name.startsWith('lift_');

export function pressOf(frame: Frame, {grip}: Mower3d, name: LiftName | PressName): Press {
  const {nose, side, stop, bumper} = frame;
  const {mid, big} = sizeOf(frame);
  const look = (yaw: number, pitch: number, far: number, target: Vec3, field = FIELD) => ({yaw: yaw * DEGREE, pitch, distance: far * big, target, field});
  switch (name) {
    case 'lift_left':
    case 'lift_right': {
      const s = name === 'lift_left' ? 1 : -1;
      const x = mid - 0.12;
      return {from: [x, s * (side + 0.08), 0.03], to: [x, s * (side + 0.08), 0.2], at: [x, s * side, 0.09], look: look(180 + s * 23, 0.24, 1.28, [mid, s * 0.08, 0.15]), part: null, deep: 0, lift: name};
    }
    case 'lift_front':
    case 'lift_short':
      return {from: [nose + 0.07, 0, 0.04], to: [nose + 0.07, 0, 0.25], at: [nose, 0, 0.12], look: look(52, 0.24, 1.25, [mid + 0.09, 0, 0.17]), part: null, deep: 0, lift: name};
    case 'bumper_left':
    case 'bumper_right': {
      // without a bumper of its own both sensors are pressed from the middle
      const s = name === 'bumper_left' ? 1 : -1;
      const y = bumper ? s * 0.13 : 0;
      const seen = bumper ? look(s * 47, 0.42, 1.22, [mid + 0.2, s * 0.03, 0.12]) : look(38, 0.42, 1.25, [mid + 0.14, 0.02, 0.1]);
      return {from: [nose + 0.27, y, 0.1], to: [nose + 0.04, y, 0.1], at: [nose, y, 0.09], look: seen, part: 'bumper', deep: bumper ? DEEP.bumper : DEEP.hull, lift: null};
    }
    case 'stop_rear': {
      const [x, , z] = grip!.rear;
      return {from: [x + 0.118, 0, z - 0.034], to: [x + 0.033, 0, z - 0.002], at: [x + 0.011, 0, z + 0.011], look: look(196, -0.62, 0.82, [0.02, 0, 0.09], NO_LAWN), part: 'grip', deep: DEEP.grip, lift: null};
    }
    case 'stop_top': {
      const [x, y, z] = stop;
      // seen from the end it's nearer to
      return x > mid
        ? {from: [x, y, z + 0.2], to: [x, y, z + 0.03], at: stop, look: look(42, 0.52, 0.98, [x - 0.03, 0, 0.27]), part: 'stop', deep: DEEP.stop, lift: null}
        : {from: [x - 0.1, y, z + 0.18], to: [x - 0.02, y, z + 0.03], at: stop, look: look(146, 0.5, 1, [x + 0.04, 0, 0.2]), part: 'stop', deep: DEEP.stop, lift: null};
    }
  }
}

// the mower lifted that far (°)
export function liftOf(frame: Frame, lift: LiftName, angle: number): Matrix {
  if (lift === 'lift_left') return holdOf(frame, 'left_up', angle);
  if (lift === 'lift_right') return chain(moved(0, frame.wide, 0), turnedX(-angle * DEGREE), moved(0, -frame.wide, 0));
  return holdOf(frame, 'front_up', angle);
}
// how far it's lifted that way (°) by the way it's tilted (rad), never below 0
export function liftedBy(lift: LiftName, {pitch, roll}: {pitch: number; roll: number}): number {
  const tilt = {lift_front: -pitch, lift_short: -pitch, lift_left: roll, lift_right: -roll}[lift];
  return Math.max(0, tilt / DEGREE);
}

// pressed again and again, once in this long, the first time after a moment (s)
const PRESS = {every: 1.55, first: 0.9};
const HOP = {every: 1.5, first: 0.7};
// s since the press under way began, below 0 before the first one
const into = (time: number, {every, first}: typeof PRESS) => (time < first ? time - first : (time - first) % every);
// how far it's pressed in after that long (0..1)
export function pressedAt(time: number): number {
  const t = into(time, PRESS);
  return smooth(0, 0.4, t) * (1 - smooth(0.8, 1.2, t));
}
// how long ago it was all the way in (s), below 0 until then
export const pressedFor = (time: number) => into(time, PRESS) - 0.35;
// how far it's lifted by a brief lift, down again at once (0..1)
export function hopAt(time: number): number {
  const t = into(time, HOP);
  return smooth(0, 0.3, t) * (1 - smooth(0.36, 0.66, t));
}

// the arrows on their way (0..1), the nth of them after that long
export const ARROWS = 4;
export const arrowAt = (n: number, time: number) => (time * 0.75 + n / ARROWS) % 1;
export const arrowShown = (way: number) => clamp(Math.sin(way * Math.PI)) ** 0.8;
