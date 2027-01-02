import {clamp, lerp, mixed, moved, smooth, TURN, type Matrix, type Vec3} from './matrix';
import {BLUE, GREEN, WHITE, type Pen} from './play';
import {FLOOR_SIZE} from './shaders';
import type {ExtraName, LoadedModels, PartName} from './models';
import type {Mower3d} from './mower';
import type {MowerOnStage, Picture, StageShapes, Thing, View} from './stageRenderer';

// What the stages of the setup have in common: each begins and ends with the mower at rest, seen from the same side, a ring
// runs out and turns green once it's saved, and everything goes over to a new value from wherever it is

export interface Moment {
  // s since the step is shown, s since the stage stands, s since what's shown is saved (null: it isn't), s since the last
  // picture
  time: number;
  stood: number;
  saved: number | null;
  dt: number;
  // a device set to less motion: where everything ends, at once
  calm: boolean;
}
export interface Shot {
  picture: Picture;
  view: View;
  // how much the light from above shows (0..1)
  beams: number;
}
export interface StagePlay<Shown> {
  shapes: StageShapes;
  without?: readonly (PartName | ExtraName)[];
  // the picture it's made for, width by height: a lower one is seen from further off
  aspect?: number;
  shoot(shown: Shown, moment: Moment): Shot;
  // whether its mower is off the stage, another one only comes then
  gone?(): boolean;
  // what's drawn over the picture
  over(pen: Pen, project: (p: Vec3) => [number, number], shown: Shown, moment: Moment): void;
}
export type StageMower = {mower: Mower3d; models: LoadedModels};

// on the way from the last picture of a step to those of the next (0..1), the mower seen from the same side. the color is
// the next one's at once, green belongs to the step that passed
const turnOf = ({picture: {mower}}: Shot) => (mower ? Math.atan2(mower.hold[1], mower.hold[0]) : 0);
export function between(a: Shot, b: Shot, way: number): Shot {
  const go = (from: number, to: number) => lerp(from, to, way);
  return {
    picture: {
      ...b.picture,
      center: [go(a.picture.center[0], b.picture.center[0]), go(a.picture.center[1], b.picture.center[1])],
      ring: mixed(a.picture.ring, b.picture.ring, way),
      size: go(a.picture.size ?? FLOOR_SIZE, b.picture.size ?? FLOOR_SIZE),
    },
    view: {
      yaw: go(a.view.yaw + turnOf(b) - turnOf(a), b.view.yaw),
      pitch: go(a.view.pitch, b.view.pitch),
      distance: go(a.view.distance, b.view.distance),
      target: mixed(a.view.target, b.view.target, way),
    },
    beams: go(a.beams, b.beams),
  };
}

// a way from 0 to 1 while x goes from one to the other: off and there softly, or off at once and there softly
export function swung(from: number, to: number, x: number): number {
  const u = clamp((x - from) / (to - from));
  return u < 0.5 ? 8 * u ** 4 : 1 - (2 - 2 * u) ** 4 / 2;
}
export const landed = (from: number, to: number, x: number) => 1 - (1 - clamp((x - from) / (to - from))) ** 4;
// up and down again within that long
export const swell = (long: number, x: number) => (x > 0 && x < long ? Math.sin((x / long) * Math.PI) : 0);

export interface Glider {
  // the values on their way there, at once the first time and in a calm picture. long: s it takes
  to(target: readonly number[], {dt, calm}: Pick<Moment, 'dt' | 'calm'>, long?: number): number[];
  // how much it's under way (0..1..0)
  stir(): number;
}
export function glider(usual = 1): Glider {
  let [from, goal, now]: (readonly number[])[] = [[], [], []];
  let way = 1;
  return {
    to(target, {dt, calm}, long = usual) {
      if (calm || !goal.length) [from, goal, now, way] = [target, target, target, 1];
      else if (target.some((v, i) => v !== goal[i])) [from, goal, way] = [now, target, 0];
      if (way < 1) {
        way = Math.min(1, way + dt / long);
        now = goal.map((v, i) => lerp(from[i], v, swung(0, 1, way)));
      }
      return [...now];
    },
    stir: () => swell(1, way),
  };
}
// the same for how it's looked at
export function flight(usual = 1.6): (to: View, moment: Moment, long?: number) => View {
  const way = glider(usual);
  return ({yaw, pitch, distance, target}, moment, long) => {
    const [a, b, c, x, y, z] = way.to([yaw, pitch, distance, ...target], moment, long);
    return {yaw: a, pitch: b, distance: c, target: [x, y, z]};
  };
}
// the s since something was last another one, from the first picture on as if it had long been so
export function since(): (key: string, dt: number) => number {
  let [last, time]: [string | null, number] = [null, Infinity];
  return (key, dt) => {
    time = last === null || last === key ? time + dt : 0;
    last = key;
    return time;
  };
}

export const REST = {yaw: -0.62, pitch: 0.32};
export const [BLUE_LIGHT, GREEN_LIGHT, RED_LIGHT]: Vec3[] = [[0.16, 0.5, 1], [0.12, 0.9, 0.4], [1, 0.1, 0.08]];
// blue, green once it's saved
export const lightOf = ({saved, calm}: Moment): Vec3 => (saved === null ? BLUE_LIGHT : mixed(BLUE_LIGHT, GREEN_LIGHT, calm ? 1 : smooth(0, 0.2, saved)));
export const inkOf = ({saved}: Moment) => (saved === null ? BLUE : GREEN);
// what's drawn for the step itself goes when it's saved, before the mower is back at rest
export const staysOf = ({saved, calm}: Moment) => (saved === null ? 1 : calm ? 0 : 1 - smooth(0.35, 0.8, saved));
// whether the mower is at rest again after that
export const isBack = ({saved, calm}: Moment) => saved !== null && (calm || saved > 0.5);

// a ring that runs outwards for that long after something, from there (s) on
const RING_LONG = 1.1;
export function ringOut(x: number): Vec3 {
  const u = x / RING_LONG;
  return u > 0 && u < 1 ? [0.2 + u * 0.95, 0.008 + u * 0.012, (1 - u) * 1.3] : [0, 1, 0];
}
// light that runs over the paint for that long
export function sheetOver(x: number, long: number): Picture['sheet'] | null {
  const u = x / long;
  if (!(u > 0 && u < 1)) return null;
  const a = 2.4 - u * 3.4;
  const far = Math.hypot(1, 0.25);
  return [Math.cos(a) / far, 0.25 / far, Math.sin(a) / far, 2.6 * Math.sin(u * Math.PI)];
}
export const NO_SHEET: Picture['sheet'] = [0, 0, 1, 0];
// the lamp over the stage: where from, and its light on a mower
export const LAMP: Vec3 = [0.55, -0.25, 0.8];
export const LAMP_LIGHT: Vec3 = [0.5, 0.52, 0.56];
// the hull is glass that far from its front on (0..1)
export const glassOf = ({nose, tail}: {nose: number; tail: number}, clear: number): MowerOnStage['glass'] =>
  clear > 0.005 ? {way: [1, 0, 0], to: lerp(nose + 0.05, tail - 0.05, clear), bright: 1} : undefined;
// a picture with the hull glass that far (0..1), what's in it only seen then. open: the drive wheels too, not the STOP button
export const lookedInto = (picture: Picture, frame: {nose: number; tail: number}, clear: number, inside: Thing[], open = false): Picture => ({
  ...picture,
  mower: {...picture.mower!, glass: glassOf(frame, clear), open, stopStays: open},
  things: clear > 0.005 ? inside.map((t) => ({...t, alone: true})) : [],
  mirror: picture.mirror * (1 - 0.6 * clear),
});
// swaying to and fro, never on a calm one
export const sway = ({time, calm}: Moment, pace: number, far: number) => (calm ? 0 : Math.sin(time * pace) * far);
// (the floor comes first, and it's all seen from further off then)
export const floorOf = ({stood, calm}: Moment) => (calm ? 1 : smooth(0, 0.6, stood));
export const comeNear = ({stood, calm}: Moment) => (calm ? 1 : 1 + 0.35 * (1 - landed(0, 1.3, stood)));
export const norm = (v: Vec3): Vec3 => {
  const far = Math.hypot(...v);
  return [v[0] / far, v[1] / far, v[2] / far];
};
// The mower at rest, what the steps of the device and its position change only so much of. size: sizeOf it, rings: the s since
// something a ring runs out for, sheet: the s since light runs over the paint
export const AT_HOME: Matrix = moved(0, 0, 0);
type Size = {mid: number; big: number};
// how big the ring round it is (m)
export const ringOf = ({big}: Size) => 0.56 * big;
export const restOf = ({mid, big}: Size): View => ({...REST, distance: 1.42 * big, target: [mid, 0, 0.12 * big]});
export function standing(moment: Moment, size: Size, rings: number[] = [], sheet = moment.saved ?? -1): Shot {
  const {time, calm, saved} = moment;
  return {
    picture: {
      mower: {hold: AT_HOME, raised: 0},
      things: [],
      floor: floorOf(moment),
      center: [size.mid, 0],
      ring: [ringOf(size), 0.75 + sway(moment, 1.4, 0.25), 0.9],
      color: lightOf(moment),
      pulses: calm ? [] : [time - 0.15, saved ?? -1, ...rings].map(ringOut).filter(([, , bright]) => bright > 0),
      mirror: 0.55,
      key: LAMP,
      keyColor: LAMP_LIGHT,
      sheet: (calm ? null : sheetOver(sheet, 1.3)) ?? NO_SHEET,
    },
    ...seen(restOf(size), moment),
  };
}
// looked at like that, never quite still. from higher up there's less of the light from above
export const seen = (view: View, moment: Moment): Pick<Shot, 'view' | 'beams'> => ({
  view: {...view, yaw: view.yaw + sway(moment, 0.45, 0.03), distance: view.distance * comeNear(moment)},
  beams: floorOf(moment) * lerp(1, 0.4, clamp((view.pitch - 0.35) / 0.4)),
});

// a bow from one point to another, that much higher than both, by how far along it (0..1)
export function bow(from: Vec3, to: Vec3, higher: number): (u: number) => Vec3 {
  const top = [lerp(from[0], to[0], 0.45), lerp(from[1], to[1], 0.45), Math.max(from[2], to[2]) + higher];
  const at = (u: number, k: 0 | 1 | 2) => (1 - u) ** 2 * from[k] + 2 * u * (1 - u) * top[k] + u * u * to[k];
  return (u) => [at(u, 0), at(u, 1), at(u, 2)];
}
export const circle = (steps: number, at: (a: number) => Vec3): Vec3[] => Array.from({length: steps + 1}, (_, i) => at((i / steps) * TURN));
// a share of a line from its beginning, two points at least
export const partOf = <T,>(line: T[], share: number) => line.slice(0, Math.max(2, Math.round((line.length - 1) * share) + 1));

// two arcs that run round the mower, that it's under way is all they say. from: how far round it's looked at from, they fade
// behind the mower then
const ARC = {steps: 26, step: 0.045};
export function arcsRound(pen: Pen, project: (p: Vec3) => [number, number], size: Size, {time, calm}: Moment, {ink, shown, from}: {ink: string; shown: number; from?: number}) {
  const r = ringOf(size) + 0.045;
  for (const half of [0, TURN / 2]) {
    const begins = (calm ? 0 : time * 2.6) + half;
    const arc = Array.from({length: ARC.steps}, (_, i) => begins + i * ARC.step).map((a) => project([size.mid + r * Math.cos(a), r * Math.sin(a), 0]));
    const ahead = from === undefined ? 1 : smooth(0.3, 0.6, 0.5 + 0.5 * Math.cos(begins + (ARC.steps * ARC.step) / 2 - from));
    for (const tail of [0, 7, 14, 20]) pen.line(arc.slice(tail), tail ? WHITE : ink, 3.4, ahead * shown * (tail ? 0.32 : 0.4), 8);
  }
}
