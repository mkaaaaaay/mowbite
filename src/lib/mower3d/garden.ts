import {points, range} from './glow';
import {chain, clamp, lerp, moved, scaled, turnedY, turnedZ, wrapped, type Matrix, type Vec3} from './matrix';
import type {LoadedModels, Part} from './models';
import type {Corner} from './shapes';
import type {Scan, Thing} from './stageRenderer';

// The garden on the setup's stage: the outline of its lawn, the strips on it and the ways the mower shows. An example, never
// the user's own. All in m

// where the mower's point is and its heading (rad)
export type Spot = readonly [x: number, y: number, heading: number];
type Flat = readonly [number, number];

const light = (x: number, y: number, v: number): Corner => ({at: [x, y, 0], normal: [0, 0, 1], color: [v, v, v], rough: 1});

// a flat piece of light 1 m long and wide, and one that fades to both its sides: laid as long and wide as needed by laid
export const tile = (): Corner[] => [light(-0.5, -0.5, 1), light(0.5, -0.5, 1), light(0.5, 0.5, 1), light(-0.5, -0.5, 1), light(0.5, 0.5, 1), light(-0.5, 0.5, 1)];
export const soft = (): Corner[] => [-0.5, 0.5].flatMap((y) => [light(-0.5, 0, 1), light(0.5, 0, 1), light(0.5, y, 0), light(-0.5, 0, 1), light(0.5, y, 0), light(-0.5, y, 0)]);
export const laid = (x: number, y: number, long: number, wide: number, heading = 0, high = 0.003): Matrix => chain(moved(x, y, high), turnedZ(heading), scaled(long, wide, 1));
// puts a light among the things once there's something of it to see
export const lightsInto = (things: Thing[]) => (mesh: string, model: Matrix, color: Vec3, much: number, more?: Partial<Thing>) => {
  if (much > 0.01) things.push({mesh, model, as: 'light', tint: [...color, much], ...more});
};

// the lawn's outline: a soft line through these, in even steps
const THROUGH: Flat[] = [[-0.62, -0.12], [-0.6, -0.92], [0.15, -1.18], [1.05, -0.98], [1.75, -1.1], [2.12, -0.42], [1.86, 0.32], [2.02, 0.98], [1.2, 1.2], [0.42, 0.94], [-0.28, 1.14], [-0.68, 0.62]];
const STEPS = 240;
function softLine(): Flat[] {
  const n = THROUGH.length;
  const fine: Flat[] = THROUGH.flatMap((_, i) =>
    Array.from({length: 40}, (_, j): Flat => {
      const u = j / 40;
      const [a, b, c, d] = [-1, 0, 1, 2].map((k) => THROUGH[(i + k + n) % n]);
      const on = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3);
      return [on(0), on(1)];
    }),
  );
  fine.push(fine[0]);
  const far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  let k = 1;
  return Array.from({length: STEPS + 1}, (_, i) => {
    const at = (i / STEPS) * far[far.length - 1];
    while (k < far.length - 1 && far[k] < at) k++;
    const u = (at - far[k - 1]) / (far[k] - far[k - 1]);
    return [lerp(fine[k - 1][0], fine[k][0], u), lerp(fine[k - 1][1], fine[k][1], u)];
  });
}
const LINE = softLine();
const headingAt = (i: number) => {
  const [a, b] = [LINE[(i + STEPS - 3) % STEPS], LINE[(i + 3) % STEPS]];
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
};
// on the outline after that share of it (0..1)
export function onOutline(share: number): Spot {
  const x = clamp(share) * STEPS;
  const i = Math.min(STEPS - 1, Math.floor(x));
  return [lerp(LINE[i][0], LINE[i + 1][0], x - i), lerp(LINE[i][1], LINE[i + 1][1], x - i), headingAt(i)];
}
export function inside(x: number, y: number): boolean {
  let is = false;
  for (let i = 0, j = STEPS; i <= STEPS; j = i++) {
    const [[ax, ay], [bx, by]] = [LINE[i], LINE[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) is = !is;
  }
  return is;
}

// (a shape is no bigger than 1.02 m: it's made smaller by that and drawn bigger again)
const SCALE = 2.4;
export const LAWN: Matrix = chain(moved(0, 0, 0.003), scaled(SCALE, SCALE, 1));
const small = ([x, y]: Flat, v: number) => light(x / SCALE, y / SCALE, v);
// the outline as a line of light that wide, from its beginning on. soft: fading to both sides
export function outline(wide: number, fades = false): Corner[] {
  const row = (i: number): Corner[] => {
    const [[x, y], a] = [LINE[i], headingAt(i)];
    const at = (s: number): Flat => [x - (Math.sin(a) * s * wide) / 2, y + (Math.cos(a) * s * wide) / 2];
    return fades ? [small(at(-1), 0), small(at(0), 1), small(at(1), 0)] : [small(at(-1), 1), small(at(1), 1)];
  };
  return LINE.slice(1).flatMap((_, i) => {
    const [p, q] = [row(i), row(i + 1)];
    return p.slice(1).flatMap((_, k) => [p[k], p[k + 1], q[k + 1], p[k], q[k + 1], q[k]]);
  });
}
export function lawn(): Corner[] {
  const middle: Flat = [0, 1].map((k) => LINE.reduce((sum, p) => sum + p[k], 0) / LINE.length) as [number, number];
  return LINE.slice(1).flatMap((p, i) => [small(middle, 0.7), small(LINE[i], 1), small(p, 1)]);
}

// a way through spots, s by how long the parts of it take
interface Way {
  long: number;
  at(time: number): {spot: Spot; part: number; done: number};
}
export const spotBetween = (a: Spot, b: Spot, u: number): Spot => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), a[2] + wrapped(b[2] - a[2]) * u];
function wayThrough(parts: {long: number; at: (u: number) => Spot}[]): Way {
  const long = parts.reduce((sum, p) => sum + p.long, 0);
  return {
    long,
    at(time) {
      let [left, part] = [clamp(time, 0, long), 0];
      while (part < parts.length - 1 && left >= parts[part].long) left -= parts[part++].long;
      const done = clamp(left / parts[part].long);
      return {spot: parts[part].at(done), part, done};
    },
  };
}

// the strips of a mowed lawn, one after the other there and back
interface Strip {
  y: number;
  from: number;
  to: number;
}
export const STRIP = 0.235;
export const STRIPS: Strip[] = Array.from({length: 6}, (_, i) => {
  const y = -0.58 + i * STRIP;
  const on = Array.from({length: 120}, (_, k) => -0.7 + k * 0.024).filter((x) => inside(x, y) && inside(x, y - 0.1) && inside(x, y + 0.1));
  const [a, b] = [Math.min(...on) + 0.1, Math.max(...on) - 0.1];
  return i % 2 ? {y, from: b, to: a} : {y, from: a, to: b};
});
// how fast it goes on them (m/s)
const PACE = 1.35;
// even parts are strips, odd ones the bow to the next
export const MOWING: Way = wayThrough(
  STRIPS.flatMap(({y, from, to}, i) => {
    const heading = to > from ? 0 : Math.PI;
    const strip = {long: Math.abs(to - from) / PACE, at: (u: number): Spot => [lerp(from, to, u), y, heading]};
    const next = STRIPS[i + 1];
    if (!next) return [strip];
    const [r, out] = [STRIP / 2, to > from ? 1 : -1];
    const bow = (u: number): Spot => {
      const a = Math.PI * (u - 0.5);
      return [lerp(to, next.from, u) + out * r * Math.cos(a), y + r + r * Math.sin(a), heading + out * Math.PI * u];
    };
    return [strip, {long: 0.45, at: bow}];
  }),
);
export const MOWING_FROM: Spot = [STRIPS[0].from, STRIPS[0].y, 0];

// the calibration drive: straight on, to the left, back, to the left and straight on
const CORNERS: Spot[] = [[-0.25, -0.34, 0], [1.45, -0.34, 0], [1.45, -0.34, Math.PI / 2], [1.45, 0.42, Math.PI / 2], [1.45, 0.42, Math.PI], [-0.1, 0.42, Math.PI]];
const TAKES = [1.5, 0.5, 0.8, 0.5, 1.3];
export const CALIBRATING: Way = wayThrough(TAKES.map((long, i) => ({long, at: (u) => spotBetween(CORNERS[i], CORNERS[i + 1], u)})));
// its straight parts that far along at a time: from there, how long
export function trail(time: number): {from: Spot; long: number}[] {
  const {part, done} = CALIBRATING.at(time);
  return [0, 2, 4].filter((i) => i <= part).map((i) => {
    const [a, b] = [CORNERS[i], CORNERS[i + 1]];
    return {from: a, long: Math.hypot(b[0] - a[0], b[1] - a[1]) * (i < part ? 1 : done)};
  });
}

// the mower's station without its cable, which would end in the air here, null where its model has none
export function stationOf({station: [box]}: LoadedModels): Part | null {
  if (!box) return null;
  const cable = box.materials.findIndex((m) => m.name === 'cable');
  return {...box, order: box.order.filter((_, i) => box.material[box.order[i - (i % 3)]] !== cable)};
}
// it and how far it's built up from the floor (0..1), no edge once it's all there
export function risingStation(models: LoadedModels) {
  const part = stationOf(models);
  const top = part ? range(points(part), 2)[1] : 0;
  const scan = (share: number): Scan | undefined => (share < 0.995 ? {way: [0, 0, 1], to: lerp(-0.06, top + 0.03, share), bright: 1} : undefined);
  return {station: part, scanned: scan};
}
// lifted by its axles, that far from each other
export const lifted = ({rear, front}: {rear: number; front: number}, axles: number): Matrix => chain(moved(0, 0, rear), turnedY(Math.atan2(rear - front, axles)));
export const along = ([x, y, heading]: Spot, far: number): Vec3 => [x + far * Math.cos(heading), y + far * Math.sin(heading), 0];
