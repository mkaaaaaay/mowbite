import type {Fact} from '../factRows';
import type {LoadedModels, Part} from './models';
import {SET_OFF_AT} from '../reasonTexts';
import {placeBy, type Vec3} from './matrix';
import type {Mower3d} from './mower';
import {partAt, placeOf} from './places';

// What glows on the model, the scene round it dark: red the parts an emergency stop came from, orange what's too warm

export interface Glow {
  why: 'stop' | 'heat';
  // parts by their name here, a sensor with a place but no part of its own by its id
  parts: readonly string[];
}

const PART = {stop: 'stop', lift: 'wheels', bumper: 'bumper'} as const;

// the parts an emergency stop came from, none for a reason that isn't at one
export const stopParts = (reasons: readonly string[] | null) => [...new Set((reasons ?? []).flatMap((r) => (SET_OFF_AT[r] ? PART[SET_OFF_AT[r]] : [])))];

// null for a scene as light as ever. an emergency stop goes before what's too warm
export function glowOf(mower: Mower3d, {live, stopped, reasons, temps}: {live: boolean; stopped: boolean; reasons: string[] | null; temps: Fact[]}): Glow | null {
  if (!live) return null;
  if (stopped) return {why: 'stop', parts: stopParts(reasons)};
  const warm = temps.filter((t) => t.warn && placeOf(mower, t.key)).map((t) => partAt(t.key));
  return warm.length ? {why: 'heat', parts: warm} : null;
}

// linear
export const RED: Vec3 = [1, 0.05, 0.02];
export const ORANGE: Vec3 = [1, 0.3, 0.04];
// (a light without a part of its own is all halo, the orange looks red in it)
const AMBER: Vec3 = [1, 0.45, 0.06];

// how much of it is on a part's faces and on its edges
const PLAIN = [0.1, 1.15] as const;
const ROUND = [0.02, 0.75] as const;
const FULL = [0.45, 0.9] as const;

// the soft light round a part, to: the way it looks, seen from behind it's weaker (null: from everywhere the same)
export interface Halo {
  at: Vec3;
  to: Vec3 | null;
  size: number;
  strength: number;
}
// its light on the lawn: where, how narrow (1/m) and how strong
export interface Lamp {
  at: readonly [number, number];
  narrow: readonly [number, number];
  strength: number;
}
export interface GlowLight {
  color: Vec3;
  how: readonly [faces: number, edges: number];
  // only the body's lower edge: from how high up, up to where all of it and where none (m)
  edge?: Vec3;
  halos: Halo[];
  lamps: Lamp[];
}

// for a mower without a bumper of its own
const EDGE: Vec3 = [0, 0.055, 0.105];
const BUMPER_HALOS = 7;
const EDGE_HALOS = 12;

export const points = (part: Part): Vec3[] => Array.from({length: part.points}, (_, i) => placeBy(part.place, part.at(i)));
export const range = (all: Vec3[], axis: number): [number, number] => all.reduce<[number, number]>(([low, high], p) => [Math.min(low, p[axis]), Math.max(high, p[axis])], [Infinity, -Infinity]);
export const middleOf = (all: Vec3[]): Vec3 => {
  const [x, y, z] = [0, 1, 2].map((axis) => range(all, axis)).map(([low, high]) => (low + high) / 2);
  return [x, y, z];
};
const away = (x: number, y: number): Vec3 => {
  const far = Math.hypot(x, y) || 1;
  return [x / far, y / far, 0];
};

function stopLight(button: Part): GlowLight {
  const at = middleOf(points(button));
  return {
    color: RED,
    how: PLAIN,
    halos: [
      {at, to: [0, 0, 1], size: 0.1, strength: 0.7},
      {at, to: [0, 0, 1], size: 0.28, strength: 0.28},
    ],
    lamps: [],
  };
}

function bumperLight(bumper: Part): GlowLight {
  const all = points(bumper);
  const [left, right] = range(all, 1);
  const halos = Array.from({length: BUMPER_HALOS}, (_, i): Halo[] => {
    const wide = (right - left) / BUMPER_HALOS;
    const here = all.filter((p) => Math.min(BUMPER_HALOS - 1, Math.floor((p[1] - left) / wide)) === i);
    if (!here.length) return [];
    const at = middleOf(here);
    return [{at, to: away(1, at[1]), size: 0.17, strength: 0.2}];
  }).flat();
  return {color: RED, how: PLAIN, halos, lamps: [{at: [range(all, 0)[1] + 0.02, 0], narrow: [3.2, 2.6], strength: 0.5}]};
}

export const edgeOf = (mower: Mower3d): Vec3 => mower.edge ?? EDGE;

function edgeLight(body: Part, edge: Vec3): GlowLight {
  const [from, full, none] = edge;
  const low = points(body).filter((p) => p[2] >= from && p[2] < none);
  const [[rear, front], [right, left]] = [range(low, 0), range(low, 1)];
  const [x, y] = [(rear + front) / 2, (left + right) / 2];
  const halos = Array.from({length: EDGE_HALOS}, (_, i): Halo => {
    const way = (i / EDGE_HALOS) * 2 * Math.PI;
    const to: Vec3 = [Math.cos(way), Math.sin(way), 0];
    // the outermost point that way, not one off to the side
    const far = ([px, py]: Vec3) => (px - x) * to[0] + (py - y) * to[1] - 2 * Math.abs((px - x) * to[1] - (py - y) * to[0]);
    const best = low.reduce((a, p) => (far(p) > far(a) ? p : a));
    return {at: [best[0], best[1], full], to, size: 0.15, strength: 0.2};
  });
  const beside = (side: number): Lamp => ({at: [x, side], narrow: [2.6, 5], strength: 0.3});
  return {color: RED, how: PLAIN, edge, halos, lamps: [{at: [front, 0], narrow: [3.4, 3], strength: 0.45}, beside(left + 0.03), beside(right - 0.03)]};
}

function wheelLight(parts: LoadedModels['parts']): GlowLight {
  const wheels = [parts.left, parts.right, parts.frontLeft, parts.frontRight].map((wheel) => {
    const all = points(wheel);
    const [x, y, z] = middleOf(all);
    const [low, high] = range(all, 2);
    const side = Math.sign(y) || 1;
    return {at: [x, y + side * 0.03, z] as const, side, r: (high - low) / 2};
  });
  return {
    color: RED,
    how: ROUND,
    halos: wheels.map(({at, side, r}) => ({at, to: [0, side, 0], size: 0.09 + r, strength: 0.32})),
    lamps: wheels.map(({at}) => ({at: [at[0], at[1]], narrow: [5, 5], strength: 0.4})),
  };
}

const inside = (at: Vec3, lamp: number, strength = 0.9): GlowLight => ({
  color: ORANGE,
  how: FULL,
  halos: [
    {at, to: null, size: 0.12, strength},
    {at, to: null, size: 0.3, strength: strength * 0.45},
  ],
  lamps: lamp ? [{at: [at[0], at[1]], narrow: [4, 4], strength: lamp}] : [],
});

// the light of everything that can glow on a mower, by its name, worked out once it does
export function glowLights(mower: Mower3d, {parts}: LoadedModels): Record<string, () => GlowLight> {
  const {place, sensorAt = {}} = mower;
  const lights: Record<string, () => GlowLight> = {
    stop: () => stopLight(parts.stop),
    bumper: () => (parts.bumper ? bumperLight(parts.bumper) : edgeLight(parts.body, edgeOf(mower))),
    wheels: () => wheelLight(parts),
    blade: () => inside(place.blade, 0.3),
    battery: () => inside(place.battery, 0.2),
    left: () => inside(place.left, 0.3, 0.55),
    right: () => inside(place.right, 0.3, 0.55),
  };
  for (const [sensor, at] of Object.entries(sensorAt)) lights[sensor] = () => ({...inside(at, 0), color: AMBER});
  return Object.fromEntries(Object.entries(lights).map(([part, work]) => [part, once(work)]));
}

function once<T>(work: () => T): () => T {
  let done: T | undefined;
  return () => (done ??= work());
}
