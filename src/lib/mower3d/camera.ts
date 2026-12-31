import {clamp, lerp, mixed, wrapped, type Vec3} from './matrix';
import {focalOf, LAWN, type Camera, type Scene} from './renderer';

// Where the 3D view is looked at from, turned and zoomed by hand

export type Look = Pick<Camera, 'yaw' | 'pitch' | 'distance' | 'target'>;

interface Limits {
  // rad a pixel, sideways and up
  turn: [number, number];
  pitch: [number, number];
  distance: [number, number];
}
export const LARGE_LIMITS: Limits = {turn: [0.009, 0.008], pitch: [-1.45, 1.5], distance: [0.75, 5]};
export const SMALL_LIMITS: Limits = {turn: [0.013, 0.009], pitch: [-1.45, 1.3], distance: [0.55, 1.9]};

export const turnedBy = (l: Look, dx: number, dy: number, {turn, pitch}: Limits): Look => ({...l, yaw: l.yaw - dx * turn[0], pitch: clamp(l.pitch + dy * turn[1], ...pitch)});
export const zoomedBy = (l: Look, factor: number, {distance}: Limits): Look => ({...l, distance: clamp(l.distance * factor, ...distance)});

// let go with a swing it goes on turning: from this fast on and at most this fast (rad/s), slower by e in FADES (s) until OVER
const SPIN: [number, number] = [0.5, 6];
const FADES = 0.25;
const OVER = 0.02;
// the way of a finger that counts as its swing (ms)
const SWUNG_MS = 80;
// how fast a finger was sideways as it let go (px/s), path: where it was when (ms)
export function swungBy(path: [at: number, x: number][], now: number): number {
  const late = path.filter(([at]) => now - at <= SWUNG_MS);
  return late.length > 1 ? ((late.at(-1)![1] - late[0][1]) / Math.max(1, now - late[0][0])) * 1000 : 0;
}
// how fast that goes on turning it (rad/s), 0: not at all
export function spinOf(swing: number, {turn}: Limits): number {
  const spin = clamp(-swing * turn[0], -SPIN[1], SPIN[1]);
  return Math.abs(spin) < SPIN[0] ? 0 : spin;
}
// a picture later, dt: s
export function spun(l: Look, spin: number, dt: number): {look: Look; spin: number} {
  const left = spin * Math.exp(-dt / FADES);
  return {look: {...l, yaw: l.yaw + (spin - left) * FADES}, spin: Math.abs(left) < OVER ? 0 : left};
}

// moved along with the fingers, height: of the picture in the same pixels
export function slidBy(l: Look, dx: number, dy: number, height: number): Look {
  const m = (l.distance / height) * 0.8;
  const [sy, cy, sp, cp] = [Math.sin(l.yaw), Math.cos(l.yaw), Math.sin(l.pitch), Math.cos(l.pitch)];
  const to: Vec3 = [l.target[0] + (sy * dx - cy * sp * dy) * m, l.target[1] + (-cy * dx - sy * sp * dy) * m, l.target[2] + cp * dy * m];
  return {...l, target: [clamp(to[0], -0.4, 0.9), clamp(to[1], -0.6, 0.6), clamp(to[2], -0.2, 0.5)]};
}

// part of the way from one look to another (0..1), the short way round
export const between = (a: Look, b: Look, f: number): Look => ({
  yaw: a.yaw + wrapped(b.yaw - a.yaw) * f,
  pitch: lerp(a.pitch, b.pitch, f),
  distance: lerp(a.distance, b.distance, f),
  target: mixed(a.target, b.target, f),
});
// a way there that starts and ends gently (0..1)
export const eased = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2);

type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
const middleOf = (b: Box) => [b.left + b.width / 2, b.top + b.height / 2];
// how big a thing is drawn in it (px)
const tall = (b: Pick<Box, 'width' | 'height'>) => focalOf(b.width / b.height) * b.height;

// the dashboard's stage: how much farther off than the small look by its height (px), and how much lower it looks (m)
const FARTHER: [number, number][] = [[236, 1.45], [322, 1.21], [360, 1.155]];
const LOWER = 0.02;
// the small look on a stage of this height. all: of the picture, taller by the lines the head has more, the mower stays
// where it is in the stage under them
export function onStage(l: Look, width: number, height: number, all: number): Look & Pick<Camera, 'shift'> {
  const [low, high] = height < FARTHER[1][0] ? FARTHER : FARTHER.slice(1);
  const farther = lerp(low[1], high[1], clamp((height - low[0]) / (high[0] - low[0])));
  return {
    ...l,
    distance: (l.distance * farther * tall({width, height: all})) / tall({width, height}),
    target: [l.target[0], l.target[1], l.target[2] - LOWER],
    shift: [0, height / all - 1],
  };
}

// part of the way (0..1) from a small picture to a large one, which at first shows the same at the same place on the screen
export function growing(from: Camera, small: Box, to: Camera, large: Box, f: number): Camera {
  // (its middle where the small picture has it)
  const [right, up] = from.shift ?? [0, 0];
  const [x, y] = [middleOf(small)[0] + (right * small.width) / 2, middleOf(small)[1] - (up * small.height) / 2];
  const [toX, toY] = middleOf(large);
  return {
    ...between({...from, distance: (from.distance * tall(large)) / tall(small)}, to, f),
    field: lerp(from.field, to.field, f),
    grass: lerp(from.grass, to.grass, f),
    shift: [((x - toX) / (large.width / 2)) * (1 - f), ((toY - y) / (large.height / 2)) * (1 - f)],
  };
}
export const near = (a: Look, b: Look) => Math.abs(wrapped(a.yaw - b.yaw)) + Math.abs(a.pitch - b.pitch) + Math.abs(a.distance - b.distance) < 0.012;

// how the dashboard's model is looked at, small: as ever. close up its values are hidden
export const lookedAt = (l: Look, small: Look): {turned: boolean; close: boolean} => {
  const close = l.distance < small.distance * 0.8;
  return {turned: close || Math.abs(wrapped(l.yaw - small.yaw)) > 0.5 || Math.abs(l.pitch - small.pitch) > 0.4, close};
};

// the lawn under the small model
export const SMALL_LAWN = {field: 0.78, grass: 0.85};

// the dashboard's camera comes after the mower in a bend: behind its heading by two low passes of LAG (s) one after the
// other, never by more than SWING (rad)
const LAG = 0.55;
const SWING = 0.61;
// longer without a picture (s): it goes on as far behind as it was. turned faster than a mower does (rad/s): it starts over
// behind it
const PAUSE = 0.5;
const JUMP = 4;
export interface Follow {
  // s
  at: number;
  heading: number;
  first: number;
  second: number;
}
export function followed(f: Follow | null, heading: number, at: number): Follow {
  const dt = f ? at - f.at : 0;
  const turn = f ? wrapped(heading - f.heading) : 0;
  if (f && dt > PAUSE) return {at, heading, first: heading + f.first - f.heading, second: heading + f.second - f.heading};
  if (!f || Math.abs(turn) > JUMP * dt) return {at, heading, first: heading, second: heading};
  const share = 1 - Math.exp(-dt / LAG);
  const on = f.heading + turn;
  const first = lerp(f.first, on, share);
  return {at, heading: on, first, second: lerp(f.second, first, share)};
}
// what that adds to the camera's yaw
export const swingOf = ({heading, second}: Follow) => SWING * Math.tanh((second - heading) / SWING);

// the station in the picture too while the mower comes or goes: how far off it is, a little at a time so it doesn't jump
export interface Reach {
  x: number;
  y: number;
}
// the dashboard's lawn with the station on it. grows: bigger while the mower comes or goes, else a high hood is cut off at the edge
const DOCK_LAWN = {near: 1.15, far: 1.6, round: 0.5};
export const dockLawn = (dock: {x: number; y: number}, grows: boolean) =>
  grows ? clamp((Math.hypot(dock.x, dock.y) + DOCK_LAWN.round) / LAWN, DOCK_LAWN.near, DOCK_LAWN.far) : DOCK_LAWN.near;
// how far the camera is on its way to the look in the station (0..1), by the way still to go (m)
const TURNS = {from: 1.55, to: 0.35};
function dockedShare(dock: Scene['dock']): number {
  const u = dock ? clamp((TURNS.from - Math.hypot(dock.x, dock.y)) / (TURNS.from - TURNS.to), 0, 1) : 0;
  return u * u * (3 - 2 * u);
}
// round to it at most this fast (1/s), the position can jump
const ROUND_RATE = 2;
// so much of the way round (0..1) in the next picture, null until the mower's data are there: then at once, without a swing. calm:
// a device set to less motion
export function cameRound(round: number | null, {live, charger, docking}: {live: boolean; charger: boolean; docking: boolean}, dock: Scene['dock'], dt: number, calm: boolean): number | null {
  if (!live) return round;
  const to = charger ? 1 : docking && !calm ? dockedShare(dock) : 0;
  return calm || round === null ? to : round + clamp(to - round, -dt * ROUND_RATE, dt * ROUND_RATE);
}
export const reachFor = (r: Reach, dock: Scene['dock'], f: number): Reach => ({x: lerp(r.x, dock?.x ?? 0, f), y: lerp(r.y, dock?.y ?? 0, f)});
export function withStation(l: Look, r: Reach): Look & {field: number} {
  const far = Math.hypot(r.x, r.y);
  const share = Math.min(1, far / 0.3) * 0.42;
  return {
    ...l,
    distance: l.distance * (1 + 0.32 * far),
    target: [l.target[0] + r.x * share, l.target[1] + r.y * share, l.target[2]],
    field: Math.max(1.45, (far + 0.55) / LAWN),
  };
}
