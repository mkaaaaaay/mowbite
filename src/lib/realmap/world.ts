import type {MapArea, Point} from '@/hooks/useMowerMap';
import {fillOf, type Fit, type GardenThing, type GardenThings} from '@/components/gardenLook';
import {plantColors, random} from '@/components/gardenPictures';
import {toMapOf} from '@/components/mapFrame';
import {rgbOf} from '@/lib/color';
import {containsPoint, middleOf, polygonArea} from '@/lib/geometry';
import {isPin, joinedOutlines, standing} from '@/lib/mowerBody';
import {simplifyLine} from '@/lib/plannerGeometry';

// What the realistic map draws of a garden, in the map's meters: the same pictures, sizes and colors as the garden style
// (gardenLook), the plants and beds as leaves with a height, the grounds as what they are. The other pictures stay drawn as
// they are, over it

export type Box = [left: number, low: number, right: number, high: number];
export const NOWHERE: Box = [Infinity, Infinity, -Infinity, -Infinity];
export const boxOf = (points: readonly Point[]): Box => [
  Math.min(...points.map((p) => p.x)),
  Math.min(...points.map((p) => p.y)),
  Math.max(...points.map((p) => p.x)),
  Math.max(...points.map((p) => p.y)),
];
// so much wider on every side
export const grown = ([left, low, right, high]: Box, by: number): Box => [left - by, low - by, right + by, high + by];
export const around = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
export const meets = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// numbers for the gpu, so many a piece, with where runs of RUN of them lie: only the runs near a tile are drawn
export interface Pieces {
  data: Float32Array;
  each: number;
  runs: {from: number; count: number; box: Box}[];
}
const RUN = 48;
export function piecesOf(data: Float32Array, each: number, boxAt: (at: number) => Box): Pieces {
  const runs: Pieces['runs'] = [];
  for (let i = 0; i * each < data.length; i++) {
    const last = runs.at(-1);
    if (last && last.count < RUN) {
      last.count++;
      last.box = around(last.box, boxAt(i * each));
    } else runs.push({from: i, count: 1, box: boxAt(i * each)});
  }
  return {data, each, runs};
}

// what the ground is (the shader's numbers). window: left out, the garden's picture under it shows through
export const KIND = {meadow: 0, lawn: 1, soil: 2, gravel: 3, slabs: 4, water: 5, window: 6} as const;
// numbers an area: its kind, seed, the way of its stripes or slabs (cos, sin), its color with how much it's switched off, and
// the stripes (how wide, where they lie, the rounds along the edge, where those lie) or the slabs (long, wide)
export const AREA = 12;
// a line's: from, to, and whose edge it is or how fresh the cut is (0..1)
export const LINE = 5;
export const lineBox = (d: ArrayLike<number>, i: number): Box => [Math.min(d[i], d[i + 2]), Math.min(d[i + 1], d[i + 3]), Math.max(d[i], d[i + 2]), Math.max(d[i + 1], d[i + 3])];
export const WHOSE = {lawn: 0, obstacle: 1, way: 2} as const;
// a leaf ball's or a border stone's: where and how high its middle is (m), its radius (a stone's half length), its color, seed,
// the flowers' color, how fine the leaves are (per m, 0: a stone), its angle, its half width, whether it's over the mower
export const LEAF = 15;
// how far a leaf ball reaches, in its radius
export const BALL = 1.3;

export interface World {
  // the areas in the order they're drawn, the first one is number 1, and their numbers
  shapes: {outline: Float32Array; box: Box}[];
  areas: Float32Array;
  edges: Pieces;
  leaves: Pieces;
  // of the leaves the ones over the mower (a crown)
  crowns: Box[];
}

// the stripes a lawn is mown in: how far apart the lanes are, the way they go (rad), where they lie, and the rounds along the edge
export interface Stripes {
  lane: number;
  angle: number;
  at: number;
  rounds: number;
  roundsAt: number;
}

type Rgb = [number, number, number];
// a color as light, times how much of it comes back
export function albedo(hex: string, share = 0.5): Rgb {
  return rgbOf(hex).map((v) => (v / 255) ** 2.2 * share) as Rgb;
}

// leaves aren't as green as they're drawn: some of it is the light through them
const leafy = (hex: string, share: number): Rgb => {
  const [r, g, b] = albedo(hex, share);
  return [r + 0.14 * g, g * 0.8, b + 0.04 * g];
};

type Ground = {kind: (typeof KIND)[keyof typeof KIND]; color: Rgb; slab?: [number, number]};
const GROUNDS: Record<string, Ground> = {
  meadow: {kind: KIND.meadow, color: [0, 0, 0]},
  flowerMeadow: {kind: KIND.meadow, color: albedo('#e8d27a', 0.9)},
  soil: {kind: KIND.soil, color: [0.13, 0.078, 0.046]},
  mulch: {kind: KIND.soil, color: [0.13, 0.074, 0.04]},
  hedge: {kind: KIND.soil, color: albedo('#4a3a28')},
  gravel: {kind: KIND.gravel, color: albedo('#b8b0a1'), slab: [30, 0]},
  sand: {kind: KIND.gravel, color: albedo('#e3d19c')},
  paving: {kind: KIND.slabs, color: albedo('#aeb3bb'), slab: [0.5, 0.5]},
  concrete: {kind: KIND.slabs, color: albedo('#b7b7b1'), slab: [2, 2]},
  brick: {kind: KIND.slabs, color: albedo('#b0705a'), slab: [0.2, 0.1]},
  wood: {kind: KIND.slabs, color: albedo('#a57849'), slab: [2.4, 0.145]},
  water: {kind: KIND.water, color: albedo('#2c6f86', 0.6)},
  turf: {kind: KIND.lawn, color: [0, 0, 0]},
};
const WINDOW: Ground = {kind: KIND.window, color: [0, 0, 0]};

// the plants drawn as leaves: how high for their size (of half of it), at most (m), how fine the leaves are and how the crown is
// built. the beds: how many shrubs a square meter
type Plant = {high: number; most: number; fine: number; balls: number; cone?: boolean};
const SHRUB: Plant = {high: 1.1, most: 1.3, fine: 34, balls: 26};
const PLANTS: Record<string, Plant> = {
  tree: {high: 1, most: 2.4, fine: 13, balls: 90},
  fruitTree: {high: 1, most: 2.2, fine: 15, balls: 70},
  japaneseMaple: {high: 1, most: 1.8, fine: 24, balls: 50},
  conifer: {high: 2, most: 2.6, fine: 30, balls: 80, cone: true},
  bush: SHRUB,
  floweringBush: SHRUB,
  butterflyBush: {...SHRUB, most: 1.6},
  hydrangea: SHRUB,
  rhododendron: SHRUB,
  rose: {...SHRUB, balls: 18},
  boxwood: {...SHRUB, fine: 60, balls: 34},
  bamboo: {...SHRUB, most: 2, fine: 44},
  lavender: {...SHRUB, most: 0.5, fine: 50, balls: 16},
};
const BEDS: Record<string, number> = {bed: 3, perennialBed: 4, roseBed: 3.5, springBed: 5, summerBed: 5, groundCover: 6};
export const drawnAsLeaves = (thing: GardenThing) => thing.look in PLANTS || thing.look in BEDS;
// the areas with a picture the ground doesn't draw itself
export const picturedOn = (areas: readonly MapArea[], look: GardenThings) =>
  areas.filter((a) => {
    const thing = look.things.get(a.id);
    return thing && !drawnAsLeaves(thing);
  });

// how far apart a border's stones are, how wide they are (m)
const STONE = 0.13;
const STONE_WIDE = 0.05;
// a hedge's leaves
const HEDGE = {apart: 0.3, high: 0.95};

// the way an area's longest edge goes (rad), slabs and boards are laid along it
export function longestWay(outline: readonly Point[]): number {
  const line = simplifyLine([...outline, outline[0]], 0.05);
  let [way, most] = [0, 0];
  for (let i = 1; i < line.length; i++) {
    const [dx, dy] = [line[i].x - line[i - 1].x, line[i].y - line[i - 1].y];
    if (Math.hypot(dx, dy) > most) [way, most] = [Math.atan2(dy, dx), Math.hypot(dx, dy)];
  }
  return way;
}

const seedOf = (id: string) => Math.floor(random(id)() * 997);

export function worldOf(areas: readonly MapArea[], look: GardenThings, fit: Fit, stripesOf: (area: MapArea) => Stripes): World {
  const toMap = toMapOf({...fit, scale: fit.m});
  const back = (cx: number, cy: number): Point => {
    const [x, y] = toMap(cx, cy);
    return {x, y};
  };
  const shapes: World['shapes'] = [];
  const numbers: number[] = [];
  const edges: number[] = [];
  const leaves: number[] = [];
  const crowns: Box[] = [];

  const edge = (outline: readonly Point[], whose: number) => {
    const line = simplifyLine([...outline, outline[0]], 0.01);
    for (let i = 1; i < line.length; i++) edges.push(line[i - 1].x, line[i - 1].y, line[i].x, line[i].y, whose);
  };
  const leaf = (at: Point, z: number, r: number, color: Rgb, seed: number, flower: Rgb | null, fine: number, over: boolean) =>
    leaves.push(at.x, at.y, z, r, ...color, seed, ...(flower ?? [0, 0, 0]), fine, 0, 0, over ? 1 : 0);

  const plant = (look: string, at: Point, wide: number, seed: string, variant: string | undefined, over: boolean) => {
    const p = PLANTS[look] ?? SHRUB;
    const rnd = random(seed + 'leaves');
    const {leaf: c, blooms} = plantColors(look, seed, variant);
    const tint = 0.85 + 0.3 * rnd();
    const color = leafy(c, 0.62 * tint);
    const flower = blooms.length ? albedo(blooms[Math.floor(rnd() * blooms.length)], 0.7) : null;
    const r = wide / 2;
    const high = Math.min(p.most, p.high * r);
    for (let i = 0; i < p.balls; i++) {
      const [a, out] = [i * 2.4 + rnd() * 0.8, 0.8 * Math.sqrt((i + 0.5) / p.balls)];
      const ball = r * (p.cone ? 0.2 + 0.08 * rnd() : p.balls > 40 ? 0.24 + 0.1 * rnd() : 0.34 + 0.14 * rnd());
      const up = p.cone ? 1 - out : Math.sqrt(1 - out * out);
      const shade = 0.88 + 0.24 * rnd();
      leaf(
        {x: at.x + out * r * Math.cos(a), y: at.y + out * r * Math.sin(a)},
        Math.max(0.02, high * up - ball * 0.6),
        ball,
        [color[0] * shade, color[1] * shade, color[2] * shade],
        seedOf(seed) + i,
        flower,
        p.fine,
        over,
      );
    }
    if (over) crowns.push([at.x - 1.3 * r, at.y - 1.3 * r, at.x + 1.3 * r, at.y + 1.3 * r]);
  };

  // the shrubs of a bed where there's room for them, whole inside its edge
  const planted = (area: MapArea, thing: GardenThing) => {
    const outline = area.outline;
    const [left, low, right, high] = boxOf(outline);
    const rnd = random(area.id + 'planted');
    const count = Math.min(160, Math.max(2, Math.round(Math.abs(polygonArea(outline)) * BEDS[thing.look])));
    const set: {x: number; y: number; r: number}[] = [];
    for (let i = 0; i < count * 6 && set.length < count; i++) {
      const p = {x: left + (right - left) * rnd(), y: low + (high - low) * rnd()};
      const r = 0.15 + 0.13 * rnd();
      const inside = Array.from({length: 8}, (_, k) => (k * Math.PI) / 4).every((a) => containsPoint(outline, p.x + Math.cos(a) * (r + 0.05), p.y + Math.sin(a) * (r + 0.05)));
      if (!inside || set.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < (q.r + r) * 0.8)) continue;
      set.push({...p, r});
    }
    set.forEach((p, i) => plant(thing.look, p, 2 * p.r, `${area.id}~${i}`, thing.variant, false));
  };

  const border = (area: MapArea) => {
    const line = [...area.outline, area.outline[0]];
    const rnd = random(area.id + 'border');
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.round(long / STONE));
      if (long < 0.02) continue;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const tone = 0.2 + 0.15 * rnd();
        leaves.push(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 0.09 + 0.03 * rnd(), long / n / 2 - 0.002);
        leaves.push(tone, tone * 0.95, tone * 0.87, Math.floor(rnd() * 997), 0, 0, 0, 0, Math.atan2(b.y - a.y, b.x - a.x), STONE_WIDE, 0);
      }
    }
  };

  const hedge = (area: MapArea) => {
    const [left, low, right, high] = boxOf(area.outline);
    const rnd = random(area.id + 'hedge');
    const apart = Math.max(HEDGE.apart, Math.sqrt(((right - left) * (high - low)) / 2500));
    const color = leafy('#3c7431', 0.62);
    for (let x = left + apart / 2; x < right + apart / 2; x += apart) {
      for (let y = low + apart / 2; y < high + apart / 2; y += apart) {
        const p = {x: x + (rnd() - 0.5) * 0.3 * apart, y: y + (rnd() - 0.5) * 0.3 * apart};
        if (containsPoint(area.outline, p.x, p.y)) leaf(p, HEDGE.high - 0.1 * rnd(), apart * 0.85, color, Math.floor(rnd() * 997), null, 40, false);
      }
    }
  };

  const lawns = areas.filter((a) => a.properties.type === 'mow' && a.outline.length > 2);
  for (const outline of joinedOutlines(lawns.map((a) => a.outline))) edge(outline, WHOSE.lawn);
  for (const area of areas) {
    if (isPin(area) || area.outline.length < 3) continue;
    const fill = fillOf(area, look);
    const mown = area.properties.type === 'mow' && fill !== 'meadow';
    const ground = mown ? GROUNDS.turf : fill === 'mulch' && standing(area) ? GROUNDS.mulch : (GROUNDS[fill ?? ''] ?? WINDOW);
    const s = mown ? stripesOf(area) : null;
    const way = s ? s.angle : longestWay(area.outline);
    numbers.push(ground.kind, seedOf(area.id), Math.cos(way), Math.sin(way), ...ground.color, area.properties.active === false ? 1 : 0);
    numbers.push(...(s ? [s.lane, s.at, s.rounds, s.roundsAt] : [...(ground.slab ?? [0, 0]), 0, 0]));
    const middle = middleOf(area.outline);
    shapes.push({outline: new Float32Array([...area.outline, area.outline[0]].reduce((all, p) => (all.push(p.x, p.y), all), [middle.x, middle.y])), box: boxOf(area.outline)});
    if (area.properties.type !== 'mow') edge(area.outline, standing(area) ? WHOSE.obstacle : WHOSE.way);
    if (fill === 'hedge') hedge(area);
  }
  for (const area of areas) {
    const thing = look.things.get(area.id);
    if (!thing || !drawnAsLeaves(thing)) continue;
    if (thing.look in BEDS) {
      border(area);
      planted(area, thing);
    } else for (const pl of thing.places) plant(thing.look, back(pl.cx, pl.cy), pl.w / fit.m, pl.seed ?? area.id, pl.variant ?? thing.variant, !!pl.over);
  }

  const [e, l] = [new Float32Array(edges), new Float32Array(leaves)];
  return {
    shapes,
    areas: new Float32Array(numbers),
    edges: piecesOf(e, LINE, (i) => lineBox(e, i)),
    leaves: piecesOf(l, LEAF, (i) => grown([l[i], l[i + 1], l[i], l[i + 1]], BALL * l[i + 3])),
    crowns,
  };
}
