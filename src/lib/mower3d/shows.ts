import {chain, DEGREE, lerp, moved, smooth, turnedX, turnedY, turnedZ, type Matrix, type Vec3} from './matrix';
import {middleOf, points} from './glow';
import type {LoadedModels} from './models';
import type {Camera} from './renderer';

// What the setup shows on the mower's model: how it's moved by hand, the angle it takes, and from where that's seen best

export type MoveName = 'front_up' | 'left_up' | 'turn_left' | 'tilt_stop';
// the arc's marks are this far apart (°)
export const MARK = 5;
interface Move {
  // from here on it counts where the step doesn't say (°), how much further it's shown, and how much further the arc goes
  need: number;
  past: number;
  room: number;
  // every which of the arc's marks is a long one
  every: number;
  look: {yaw: number; pitch: number; far: number};
}
export const MOVES: Record<MoveName, Move> = {
  front_up: {need: 10, past: 5, room: 10, every: 1, look: {yaw: 60, pitch: 0.2, far: 1.3}},
  // from behind: its left is on the left
  left_up: {need: 10, past: 5, room: 10, every: 1, look: {yaw: 203, pitch: 0.24, far: 1.28}},
  turn_left: {need: 30, past: 3, room: 10, every: 2, look: {yaw: 186, pitch: 0.78, far: 1.62}},
  // (the board's own limit, the step only says when it came)
  tilt_stop: {need: 31, past: 7, room: 14, every: 1, look: {yaw: 60, pitch: 0.18, far: 1.55}},
};
export const isMove = (id: string): id is MoveName => Object.hasOwn(MOVES, id);

// how big the mower is and where its wheels stand (m)
export interface Frame {
  rear: Vec3;
  front: Vec3;
  // the lower edge of its right wheel
  wide: number;
  nose: number;
  tail: number;
  side: number;
  // its STOP button, and whether it has a bumper of its own
  stop: Vec3;
  bumper: boolean;
}
export function frameOf({parts}: LoadedModels): Frame {
  const at = ({place}: {place: Matrix}): Vec3 => [place[12], place[13], place[14]];
  const frame = {rear: at(parts.left), front: at(parts.frontLeft), wide: Math.abs(parts.right.place[13]) + 0.03, nose: -Infinity, tail: Infinity, side: 0, stop: middleOf(points(parts.stop)), bumper: !!parts.bumper};
  for (const [x, y] of points(parts.body)) {
    frame.nose = Math.max(frame.nose, x);
    frame.tail = Math.min(frame.tail, x);
    frame.side = Math.max(frame.side, y);
  }
  return frame;
}

// the rear goes up this far to swing it round (°)
const SWING = 6;
// the mower moved that far (°). raised: how much its rear is off the lawn for a turn (0..1)
export function holdOf({rear, front, wide}: Frame, move: MoveName, angle: number, raised = 1): Matrix {
  const a = angle * DEGREE;
  if (move === 'left_up') return chain(moved(0, -wide, 0), turnedX(a), moved(0, wide, 0));
  if (move === 'turn_left') return chain(moved(front[0], 0, 0), turnedZ(a), moved(0, 0, front[2]), turnedY(raised * SWING * DEGREE), moved(-front[0], 0, -front[2]));
  return chain(moved(rear[0], 0, rear[2]), turnedY(-a), moved(-rear[0], 0, -rear[2]));
}

// its middle (m) and how big it is next to the Tron's length the views were chosen at
export const sizeOf = ({nose, tail}: Frame) => ({mid: (nose + tail) / 2, big: (nose - tail) / 0.72});
export type Look = Omit<Camera, 'grass'>;
// looked at from a little further round and back again, at first from further off by that share
export const swayed = (look: Look, time: number, calm: boolean, off = 0.06): Camera => ({
  ...look,
  yaw: look.yaw + (calm ? 0 : Math.sin(time * 0.55) * 0.07),
  distance: look.distance * (calm ? 1 : 1 + off * (1 - smooth(0, 0.9, time))),
  grass: 0.55,
});
export const FIELD = 0.92;
// time: s since this move is shown
export function lookAt(frame: Frame, move: MoveName, time: number, calm: boolean): Camera {
  const {yaw, pitch, far} = MOVES[move].look;
  const {mid, big} = sizeOf(frame);
  const target: Record<MoveName, Vec3> = {front_up: [mid + 0.09, 0, 0.19], left_up: [mid, 0.1, 0.18], turn_left: [mid - 0.03, -0.03, 0.02], tilt_stop: [mid + 0.06, 0, 0.27 * big]};
  const nods = calm ? 0 : Math.sin(time * 0.4) * 0.015;
  return swayed({yaw: yaw * DEGREE, pitch: pitch + nods, distance: far * big, target: target[move], field: FIELD}, time, calm, 0.05);
}

// where an angle is on the arc round the point it's moved round, far: outwards from there (m)
export function onArc({rear, front, wide, nose, tail, side}: Frame, move: MoveName, angle: number, far = 0): Vec3 {
  const a = angle * DEGREE;
  if (move === 'left_up') {
    const r = side + wide + 0.09 + far;
    const at = a + Math.atan2(0.1, r);
    return [(nose + tail) / 2 - 0.2, -wide + r * Math.cos(at), r * Math.sin(at)];
  }
  if (move === 'turn_left') {
    const r = front[0] - tail + 0.1 + far;
    return [front[0] - r * Math.cos(a), -r * Math.sin(a), 0.03];
  }
  const r = nose - rear[0] + 0.09 + far;
  const at = a + Math.atan2(0.02, r);
  return [rear[0] + r * Math.cos(at), 0, rear[2] + r * Math.sin(at)];
}

// the hologram does the move again and again, once in this long (s)
export const LOOP = 3.3;
// how far it is after that long (0..1) and how much of it shows: it's put down again, a turned one fades out and starts over
export function demoAt(move: MoveName, time: number): {done: number; shown: number} {
  const t = time % LOOP;
  const there = smooth(0.5, 1.6, t);
  if (move === 'turn_left') return {done: there, shown: (time < LOOP ? 1 : smooth(0, 0.4, t)) * (1 - smooth(2.6, 3, t))};
  return {done: there * (1 - smooth(2.3, 3, t)), shown: 1};
}

// part of the way to a value that's followed, the same however often it's drawn. pace: how much of it is left after a second
export const follow = (from: number, to: number, dt: number, pace = 0.002) => lerp(from, to, 1 - pace ** dt);
