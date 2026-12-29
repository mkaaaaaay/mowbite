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
export const SMALL_LIMITS: Limits = {turn: [0.013, 0.009], pitch: [0.08, 1.3], distance: [0.55, 1.9]};

export const turnedBy = (l: Look, dx: number, dy: number, {turn, pitch}: Limits): Look => ({...l, yaw: l.yaw - dx * turn[0], pitch: clamp(l.pitch + dy * turn[1], ...pitch)});
export const zoomedBy = (l: Look, factor: number, {distance}: Limits): Look => ({...l, distance: clamp(l.distance * factor, ...distance)});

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
// part of the way (0..1) from a small picture to a large one, which at first shows the same at the same place on the screen
export function growing(from: Camera, small: Box, to: Camera, large: Box, f: number): Camera {
  const tall = (b: Box) => focalOf(b.width / b.height) * b.height;
  const [[x, y], [toX, toY]] = [middleOf(small), middleOf(large)];
  return {
    ...between({...from, distance: (from.distance * tall(large)) / tall(small)}, to, f),
    field: lerp(from.field, to.field, f),
    grass: lerp(from.grass, to.grass, f),
    shift: [((x - toX) / (large.width / 2)) * (1 - f), ((toY - y) / (large.height / 2)) * (1 - f)],
  };
}
export const near = (a: Look, b: Look) => Math.abs(wrapped(a.yaw - b.yaw)) + Math.abs(a.pitch - b.pitch) + Math.abs(a.distance - b.distance) < 0.012;

// how the dashboard's model is looked at, small: as ever. turned far or close up the lines to its parts are hidden, close up the values too
export const lookedAt = (l: Look, small: Look): {turned: boolean; close: boolean} => {
  const close = l.distance < small.distance * 0.8;
  return {turned: close || Math.abs(wrapped(l.yaw - small.yaw)) > 0.5 || Math.abs(l.pitch - small.pitch) > 0.4, close};
};

// the station in the picture too while the mower comes or goes: how far off it is, a little at a time so it doesn't jump
export interface Reach {
  x: number;
  y: number;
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
