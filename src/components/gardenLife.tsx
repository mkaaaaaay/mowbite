'use client';

import {Fragment, isValidElement, memo, useEffect, useRef, useSyncExternalStore, type ReactNode} from 'react';
import type {MapArea, Point} from '@/hooks/useMowerMap';
import {containsPoint, polygonArea} from '@/lib/geometry';
import {isPin, joinedOutlines, pinAt, realEdges, standing, type MowerBody} from '@/lib/mowerBody';
import {autoMowAngle} from '@/lib/mowStripes';
import {seasonOf, sunPosition, type Season} from '@/lib/sun';
import {isSnow} from '@/lib/weatherCodes';
import {drawThing, fillOf, fitKey, GardenDefs, gardenThings, inSquare, type Fit, type GardenThing as Thing, type Look, type Place} from './gardenLook';
import {PICTURES} from './gardenPictures';
import {WeatherPattern, type LawnWeather} from './gardenWeather';
import {SCALING} from './mapIcons';
import styles from './MapView.module.css';

// what makes the garden map style come alive, each part switched on on its own in the map settings (all off by default):
// light and shadows after the sun, the season and the weather on the lawn, a mowing edge of stones and the lawn
// growing back where the mower hasn't been for a while, cut fresh where it goes now
export interface GardenLife {
  sun: boolean;
  season: boolean;
  edge: boolean;
  growth: boolean;
}

export const lifeOf = (s?: Partial<GardenLife>): GardenLife => ({
  sun: s?.sun === true,
  season: s?.season === true,
  edge: s?.edge === true,
  growth: s?.growth === true,
});

// how tall a thing stands for its shadow (m), a flat one casts none
const HEIGHTS: Record<string, number> = {
  gasGrill: 1.1,
  pizzaOven: 1.6,
  eggChair: 1.9,
  beachChair: 1.6,
  bistroTable: 0.75,
  cushionBox: 0.6,
  hexPlanter: 0.9,
  zincTub: 0.6,
  mowerGarage: 0.6,
  barrelSauna: 2.3,
  basketball: 3,
  patioHeater: 2.2,
  outdoorStairs: 3,
  hoseReel: 0.9,
  tree: 5,
  conifer: 6,
  fruitTree: 3.5,
  palm: 4,
  bush: 1.3,
  raisedBed: 0.6,
  pot: 0.6,
  pool: 0.4,
  roundPool: 0.8,
  fountain: 1.2,
  rainBarrel: 1,
  trampoline: 1,
  sandbox: 0.25,
  swing: 2.2,
  goal: 1.5,
  greenhouse: 2.4,
  gazebo: 2.8,
  kennel: 1,
  car: 1.5,
  furniture: 0.9,
  table: 0.8,
  bench: 0.8,
  lounger: 0.4,
  lounge: 0.8,
  grill: 1,
  hammock: 1.2,
  umbrella: 2.4,
  firePit: 0.3,
  clothesDryer: 1.8,
  compost: 1,
  bins: 1.1,
  rocks: 0.5,
  gnome: 0.4,
  house: 7,
  shed: 2.5,
  floweringBush: 1.6,
  herbSpiral: 0.8,
  hotTub: 0.9,
  playTower: 3,
  pingPong: 0.8,
  pergola: 2.5,
  sunSail: 2.6,
  lamp: 0.7,
  woodpile: 1.2,
  birdhouse: 1.6,
  statue: 1.4,
  stump: 0.4,
  woodStairs: 0.6,
  bridge: 0.7,
  butterflyBush: 2.2,
  hydrangea: 1.2,
  rhododendron: 1.6,
  rose: 1,
  boxwood: 0.8,
  japaneseMaple: 2.5,
  bamboo: 3,
  lavender: 0.5,
  fern: 0.6,
  grass: 1.2,
  hosta: 0.4,
  cantilever: 2.6,
  cantilever8: 2.6,
};

export const heightOf = (look: Look) => HEIGHTS[look] ?? 0;

// where a shadow falls per meter of height, in the map's meters (x east, y north): away from the sun, the lower it is
// the longer. null with the sun too low for one
export function shadowOf(sun: {azimuth: number; elevation: number} | null): {x: number; y: number} | null {
  if (!sun || sun.elevation < 3) return null;
  const length = Math.min(3, 1 / Math.tan((sun.elevation * Math.PI) / 180));
  const a = (sun.azimuth * Math.PI) / 180;
  return {x: -Math.sin(a) * length, y: -Math.cos(a) * length};
}

// the light over the garden after the sun: golden before it sets, blue at dusk, dark at night (a pool of light around
// the mower then), nothing by day
export function lightOf(elevation: number): {color: string; opacity: number; dark: boolean} | null {
  if (elevation > 6) return null;
  if (elevation > 0) return {color: '#ff9a4d', opacity: 0.14 * (1 - elevation / 6), dark: false};
  if (elevation > -6) return {color: '#2b2f6b', opacity: 0.18 + 0.22 * (-elevation / 6), dark: true};
  return {color: '#0d1636', opacity: 0.45, dark: true};
}

// the same random numbers for the same garden every time
function random(seed: string) {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// things lying on the lawn by the season, in the map's meters: leaves in autumn, daisies in spring. on the lawns only,
// not in their obstacles
export interface Sprinkle {
  x: number;
  y: number;
  turn: number;
  color: string;
}

const LEAVES = ['#c8642a', '#d9a13b', '#a8452c', '#8c6a2f', '#b8862e'];

export function sprinkles(lawns: MapArea[], obstacles: MapArea[], season: Season): Sprinkle[] {
  if (season !== 'autumn' && season !== 'spring') return [];
  const perSquareMeter = season === 'autumn' ? 0.22 : 0.12;
  const out: Sprinkle[] = [];
  for (const a of lawns) {
    const xs = a.outline.map((p) => p.x);
    const ys = a.outline.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const next = random(a.id + season);
    const wanted = Math.min(140, Math.round(polygonArea(a.outline) * perSquareMeter));
    for (let tries = 0, n = 0; n < wanted && tries < wanted * 6; tries++) {
      const x = x0 + next() * (x1 - x0);
      const y = y0 + next() * (y1 - y0);
      if (!containsPoint(a.outline, x, y) || obstacles.some((o) => containsPoint(o.outline, x, y))) continue;
      out.push({x, y, turn: next() * 360, color: season === 'autumn' ? LEAVES[Math.floor(next() * LEAVES.length)] : '#ffffff'});
      n++;
    }
  }
  return out;
}

// a leaf or a daisy at a spot in svg units, m: svg units per meter
export function drawSprinkle(s: {x: number; y: number; turn: number; color: string}, m: number, season: Season, key: number) {
  if (season === 'spring') {
    return (
      <g key={key} transform={`translate(${s.x} ${s.y})`}>
        <circle r={0.03 * m} fill="#fbfbf5" />
        <circle r={0.012 * m} fill="#f2c53d" />
      </g>
    );
  }
  const l = 0.075 * m;
  return (
    <g key={key} transform={`translate(${s.x} ${s.y}) rotate(${s.turn})`}>
      <path d={`M0 ${-l}C${l * 0.7} ${-l * 0.5} ${l * 0.7} ${l * 0.5} 0 ${l}C${-l * 0.7} ${l * 0.5} ${-l * 0.7} ${-l * 0.5} 0 ${-l}Z`} fill={s.color} />
      <path d={`M0 ${-l}V${l * 1.25}`} stroke="rgba(70,40,20,.55)" strokeWidth={0.6} fill="none" />
    </g>
  );
}

// a run cut into the lawn: the stretches with the blade on as two paths by the way they went along the lawn's stripes,
// there and back look lighter and darker like a mown lawn. along: the stripes' direction (map), at: to svg
export function cutPaths(runs: Point[][], along: {x: number; y: number}, at: (p: Point) => string, minStep = 0.05) {
  let there = '';
  let back = '';
  for (const pts of runs) {
    let side: boolean | null = null;
    let last: Point | null = null;
    for (const p of pts) {
      if (!last) {
        last = p;
        continue;
      }
      const dx = p.x - last.x;
      const dy = p.y - last.y;
      if (dx * dx + dy * dy < minStep * minStep) continue;
      const s = dx * along.x + dy * along.y >= 0;
      if (s !== side) {
        if (s) there += `M${at(last)}`;
        else back += `M${at(last)}`;
        side = s;
      }
      if (s) there += `L${at(p)}`;
      else back += `L${at(p)}`;
      last = p;
    }
  }
  return {there, back};
}

// how much a cut still shows after so many days, the grass growing back over it
export const freshness = (days: number) => Math.max(0.15, Math.min(1, 1 - 0.13 * days));

// the textures of the lawn's life, m: svg units per meter. ids start with uid like the garden's own
export function LifeDefs({uid, m}: {uid: string; m: number}) {
  const t = 0.6 * m;
  // tufts of long grass at fixed spots in the tile
  const tufts = [
    [0.12, 0.2],
    [0.45, 0.1],
    [0.3, 0.42],
    [0.08, 0.55],
    [0.5, 0.5],
    [0.22, 0.75],
    [0.42, 0.82],
    [0.05, 0.92],
  ];
  return (
    <>
      <pattern id={`${uid}long`} patternUnits="userSpaceOnUse" width={t} height={t}>
        <rect width={t} height={t} fill="#3f7533" />
        {tufts.map(([x, y], i) => (
          <path
            key={i}
            d={`M${x * t} ${y * t}l${-0.03 * m} ${-0.08 * m}M${x * t} ${y * t}l${0.01 * m} ${-0.09 * m}M${x * t} ${y * t}l${0.04 * m} ${-0.07 * m}`}
            stroke={i % 2 ? '#335f29' : '#4e8a3d'}
            strokeWidth={0.012 * m}
            strokeLinecap="round"
            style={SCALING}
          />
        ))}
      </pattern>
      <radialGradient id={`${uid}pool`}>
        <stop offset="0" stopColor="#000" />
        <stop offset="0.55" stopColor="#000" stopOpacity="0.6" />
        <stop offset="1" stopColor="#000" stopOpacity="0" />
      </radialGradient>
    </>
  );
}

// ---- the garden's life as MapView draws it, the same for the app and the home assistant card (mowbite-art.js)

// where the sun is worked out from when the mower has no position on earth: 51° north, at the longitude of the device's
// time zone (its offset without summer time, 15° an hour)
const somewhere = () => {
  const y = new Date().getFullYear();
  const west = Math.max(new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset());
  return {lat: 51, lon: -west / 4};
};

// a point in the square of 400 as svg path text
export function svgAt(fit: Fit) {
  const at = inSquare(fit);
  return (p: Point) => {
    const q = at(p);
    return `${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
  };
}

const rings = (areas: {outline: Point[]}[], at: (p: Point) => string) => areas.map((a) => 'M' + a.outline.map(at).join('L') + 'Z').join('');

// worked out once per object (a map's areas, a job, a piece of the trail) and key, while they stay the same
function cached<T>(cache: WeakMap<object, {key: string; value: T}>, of: object, key: string, make: () => T): T {
  const hit = cache.get(of);
  if (hit && hit.key === key) return hit.value;
  const value = make();
  cache.set(of, {key, value});
  return value;
}

type Lawns = {lawns: MapArea[]; obstacles: MapArea[]; bySize: MapArea[]; along: {x: number; y: number}};
const lawnsCache = new WeakMap<object, {key: string; value: Lawns}>();
const lawnDCache = new WeakMap<object, {key: string; value: string}>();
const edgeCache = new WeakMap<object, {key: string; value: string}>();
const edgePathsCache = new WeakMap<object, {key: string; value: EdgePaths}>();
const lawnLineCache = new WeakMap<object, {key: string; value: string}>();
const pointsCache = new WeakMap<object, {key: string; value: string}>();
const sprinkleCache = new WeakMap<object, {key: string; value: Sprinkle[]}>();
const jobCache = new WeakMap<object, {key: string; value: {there: string; back: string} | null}>();
const pieceCache = new WeakMap<object, {key: string; value: {there: string; back: string}}>();
// a piece of the trail keeps its number while it's drawn, the oldest going doesn't draw the others again
const pieceIds = new WeakMap<object, number>();
let lastPieceId = 0;
const pieceId = (piece: object) => {
  let id = pieceIds.get(piece);
  if (!id) pieceIds.set(piece, (id = ++lastPieceId));
  return id;
};

// the lawns as they're cut (active, mowed), what lies in them, all areas biggest first like MapView draws them, and the
// stripes' way of the biggest lawn: a cut along it looks lighter, against it darker
function lawnsOf(areas: MapArea[], angleOffset = 0, angleAbsolute = false): Lawns {
  return cached(lawnsCache, areas, `${angleOffset}|${angleAbsolute}`, () => {
    const lawns = areas.filter((a) => a.properties.type === 'mow' && a.properties.active !== false && a.properties.mowable !== false && a.outline.length > 2);
    const obstacles = areas.filter((a) => standing(a) && a.outline.length > 2);
    const bySize = [...areas].sort((a, b) => polygonArea(b.outline) - polygonArea(a.outline));
    const biggest = bySize.find((a) => lawns.includes(a));
    const angle = angleAbsolute ? angleOffset : (biggest ? (biggest.properties.angle ?? autoMowAngle(biggest.outline)) : 0) + angleOffset;
    return {lawns, obstacles, bySize, along: {x: Math.cos(angle), y: Math.sin(angle)}};
  });
}

// the real edges as one line, the mowing areas grown and the obstacles shrunk by half the mower's width (lib/mowerBody)
export function realEdgeLine(areas: MapArea[], body: MowerBody, fit: Fit, obstacles = true) {
  const at = svgAt(fit);
  return cached(edgeCache, areas, `${fitKey(fit)}|${obstacles}|${JSON.stringify(body)}`, () => {
    const edges = realEdges(areas, body);
    return rings([...edges.lawn, ...(obstacles ? edges.obstacles : [])].map((outline) => ({outline})), at);
  });
}

// the real edges as MapView draws them: the lawns' line and the obstacles', and the lawn between the lines and the real
// edges, outside the mowing areas (under the areas) and in the obstacles (over them). obstacles false: without theirs.
// the same object again for the same areas, body and fit
export type EdgePaths = {line: string; lawnLine: string; obstacleLine: string; grassOutside: string; grassObstacles: string};
export function edgePaths(areas: MapArea[], body: MowerBody, fit: Fit, obstacles = true): EdgePaths {
  return cached(edgePathsCache, areas, `${fitKey(fit)}|${obstacles}|${JSON.stringify(body)}`, () => {
    const at = svgAt(fit);
    const d = (list: Point[][]) => rings(list.map((outline) => ({outline})), at);
    const edges = realEdges(areas, body);
    const [lawnLine, obstacleLine] = [d(edges.lawn), obstacles ? d(edges.obstacles) : ''];
    return {line: lawnLine + obstacleLine, lawnLine, obstacleLine, grassOutside: d(edges.grass.outside), grassObstacles: obstacles ? d(edges.grass.obstacles) : ''};
  });
}

// the lawns' outlines as one line: where two lawns meet there's no edge
function lawnLine(lawns: MapArea[], areas: MapArea[], fit: Fit) {
  const at = svgAt(fit);
  return cached(lawnLineCache, areas, fitKey(fit), () => rings(joinedOutlines(lawns.map((a) => a.outline)).map((outline) => ({outline})), at));
}

// where a thing's shadow lies in svg units: away from the sun, the lower it is the longer, and drawn from above it can't
// lie meters away from what casts it: at most almost half the thing's size. null for a flat one
export function thingShadow(look: Look, place: {w: number; h: number}, shadow: {x: number; y: number}, m: number) {
  const height = heightOf(look);
  const length = Math.hypot(shadow.x, shadow.y);
  if (!height || !length) return null;
  const r = Math.hypot(place.w, place.h) / 2;
  const reach = Math.max(0.12 * m, Math.min(height * length * 0.35 * m, 0.45 * r));
  return {dx: (shadow.x / length) * reach, dy: (-shadow.y / length) * reach};
}

// the biggest of a thing's places, what its shadow goes by
export const biggest = (places: Place[]) => places.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));

// how much of a crown's or a parasol's circle hides what's under it (of half its place, a rotary dryer's lines nothing),
// the circle round all of it (rim) and how far its middle is off the place's (ahead, of the place, the way it's turned).
// box: all of its place hides it, not a circle (stairs, the mower's garage)
const COVERS: Record<string, {r: number; rim?: number; ahead?: number; box?: boolean}> = {
  umbrella: {r: 0.92},
  tree: {r: 0.88},
  fruitTree: {r: 0.86},
  palm: {r: 0.75},
  sunSail: {r: 0.55},
  cantilever: {r: 0.96, rim: 1.36, ahead: 0.6},
  cantilever8: {r: 0.96, rim: 1.06, ahead: 0.6},
  outdoorStairs: {r: 1, box: true},
  mowerGarage: {r: 1, box: true},
};

// where the mower is hidden under a crown or a parasol: a circle each (svg units), rim the whole crown's (the plan and
// the track go over that). under stairs their place's corners (pts), the circles then fit in it and round it
export interface Cover {
  cx: number;
  cy: number;
  r: number;
  rim: number;
  pts?: [number, number][];
}
export const coversOf = (things: Thing[]): Cover[] =>
  things.flatMap((t) =>
    t.places
      .filter((pl) => pl.over && COVERS[t.look] && !t.closed)
      .map((pl) => {
        const {r, rim = 1, ahead = 0, box} = COVERS[t.look];
        const a = (pl.deg * Math.PI) / 180;
        if (box) {
          const at = (u: number, v: number): [number, number] => [pl.cx + u * Math.cos(a) - v * Math.sin(a), pl.cy + u * Math.sin(a) + v * Math.cos(a)];
          const [u, v] = [pl.w / 2, pl.h / 2];
          return {cx: pl.cx, cy: pl.cy, r: Math.min(u, v), rim: Math.hypot(u, v), pts: [at(-u, -v), at(u, -v), at(u, v), at(-u, v)]};
        }
        return {cx: pl.cx + Math.cos(a) * ahead * pl.w, cy: pl.cy + Math.sin(a) * ahead * pl.w, r: (pl.w / 2) * r, rim: (pl.w / 2) * rim};
      }),
  );

// the start of the ids of a thing's place k, and what it's drawn with
const placeId = (uid: string, thing: Thing, k: number) => `${uid}t${thing.i}${k ? '_' + k : ''}`;
const drawnWith = (thing: Thing, pl: Place) => ({
  seed: pl.seed ?? thing.id,
  variant: pl.variant ?? thing.variant,
  m: thing.m,
  closed: thing.closed,
  bare: pl.look ? undefined : thing.bare,
  // the foot lies against the place, which is turned
  foot: pl.foot && {deg: pl.foot.deg - pl.deg, s: pl.foot.s},
});

// the tiles drawn by what they're drawn from: a bed whose edge moved keeps its tile. a few hundred at most
const tiles = new Map<string, ReactNode>();

// the tiles painted once as pictures, by the same key (null: it has something a picture isn't painted from, it stays
// drawn). the gpu repeats a picture cheaply, a tile of thousands of circles it rastered again for every part of the
// map coming into view: zoomed in while it follows the mower that stuttered for seconds
const pictures = new Map<string, string | null>();
const told = new Set<() => void>();
const listen = (f: () => void) => {
  told.add(f);
  return () => void told.delete(f);
};
// waiting to be painted, one at a time while the phone has nothing else to do
const queue = new Map<string, {pattern: SVGPatternElement; t: number; px: number}>();
let painting = false;

// the tile's rects and paths painted into px by px, nothing for anything else
async function paintTile(pattern: SVGPatternElement, t: number, px: number): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(px / t, px / t);
  for (const el of pattern.children) {
    const a = (name: string) => el.getAttribute(name);
    const fill = a('fill') ?? '#000';
    if (fill.startsWith('url(')) return null;
    ctx.globalAlpha = Number(a('opacity') ?? 1);
    if (el.tagName === 'rect') {
      ctx.fillStyle = fill;
      ctx.fillRect(Number(a('x') ?? 0), Number(a('y') ?? 0), Number(a('width') ?? 0), Number(a('height') ?? 0));
    } else if (el.tagName === 'path') {
      const path = new Path2D(a('d') ?? '');
      if (fill !== 'none') {
        ctx.fillStyle = fill;
        ctx.fill(path);
      }
      const stroke = a('stroke');
      if (stroke && stroke !== 'none') {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Number(a('stroke-width') ?? 1);
        ctx.lineCap = (a('stroke-linecap') ?? 'butt') as CanvasLineCap;
        ctx.stroke(path);
      }
    } else return null;
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  // decoded before it's shown, the bed doesn't flash empty
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => {});
  return url;
}

function paintNext() {
  const next = queue.entries().next();
  if (next.done) return void (painting = false);
  painting = true;
  const [key, {pattern, t, px}] = next.value;
  queue.delete(key);
  const later = () => ('requestIdleCallback' in window ? requestIdleCallback(paintNext, {timeout: 1000}) : setTimeout(paintNext, 50));
  if (!pattern.isConnected) return void later();
  void paintTile(pattern, t, px).then((url) => {
    if (pictures.size >= 300) {
      for (const u of pictures.values()) if (u) URL.revokeObjectURL(u);
      pictures.clear();
    }
    pictures.set(key, url);
    for (const f of told) f();
    later();
  });
}

// a bed's tile as a pattern: drawn until its picture is painted, then the picture
function BedTile({id, tileKey, t, px, children}: {id: string; tileKey: string; t: number; px: number; children: ReactNode}) {
  const url = useSyncExternalStore(listen, () => pictures.get(tileKey), () => undefined);
  const ref = useRef<SVGPatternElement>(null);
  useEffect(() => {
    // (one mounted again before it was painted is painted from the new one)
    if (url !== undefined || !ref.current) return;
    queue.set(tileKey, {pattern: ref.current, t, px});
    if (!painting) paintNext();
  }, [url, tileKey, t, px]);
  return (
    <pattern ref={ref} id={id} patternUnits="userSpaceOnUse" width={t} height={t}>
      {url ? <image href={url} width={t} height={t} preserveAspectRatio="none" /> : children}
    </pattern>
  );
}

// a bed's place k as a pattern of one tile 2.4 m across (or its span), the browser draws it once and repeats it. its
// picture at 260 pixels a meter, sharp at the closest zoom on a phone
function bedTile(uid: string, thing: Thing, pl: Place, k: number) {
  const p = placeId(uid, thing, k);
  const span = PICTURES[thing.look]?.span ?? 2.4;
  const t = Math.max(1, span * thing.m);
  const o = drawnWith(thing, pl);
  const key = [p, thing.look, t, o.seed, o.variant, o.m, o.closed, o.bare, o.foot?.deg, o.foot?.s].join('|');
  let tile = tiles.get(key);
  if (!tile) {
    if (tiles.size >= 300) tiles.clear();
    tile = (
      <BedTile key={p} id={p + 'tile'} tileKey={key} t={t} px={Math.min(1024, Math.round(span * 260))}>
        {drawThing(thing.look, {x: 0, y: 0, w: t, h: t}, p + 'x', {...o, tile: true})}
      </BedTile>
    );
    tiles.set(key, tile);
  }
  return tile;
}

// the beds' tiles of these things for the defs, when they're drawn tiled
export const bedTiles = (uid: string, things: Iterable<Thing>) =>
  [...things].flatMap((t) => (t.fill ? t.places.map((pl, k) => (pl.look ? null : bedTile(uid, t, pl, k))).filter((x) => x !== null) : []));

// an area's picture standing in it (a tree, a table ... or several), cut to the area (clip i of GardenDefs) unless it
// reaches over it, faded when the area is off. with a shadow the same once more first, dark and moved away from the sun
// (no filter, it stays while the map moves). part: only what's on the ground (with the shadow of all of it) or only the
// crowns and parasols over it, they go over the mower. tiled: a bed's tile is in the defs (bedTiles), not drawn with it
type ThingProps = {uid: string; thing: Thing; off: boolean; shade?: {dx: number; dy: number} | null; part?: 'ground' | 'over'; tiled?: boolean};

export const GardenThing = memo(
  function GardenThing({uid, thing, off, shade, part, tiled}: ThingProps) {
    const one = (pl: Place, k: number) => {
      const {cx, cy, deg, w, h} = pl;
      const p = placeId(uid, thing, k);
      const o = drawnWith(thing, pl);
      // a bed is never turned, its edge only moved to its middle
      const edge = thing.edge?.map((q): [number, number] => [q.x - cx, q.y - cy]);
      // a shrub standing in the bed
      if (pl.look) {
        return (
          <g key={k} transform={`translate(${cx} ${cy}) rotate(${deg})`}>
            {drawThing(pl.look, {x: -w / 2, y: -h / 2, w, h}, p, o)}
          </g>
        );
      }
      if (thing.fill) {
        // a bed as a pattern of its tile, and its border
        return (
          <g key={k} transform={`translate(${cx} ${cy})`}>
            {!tiled && <defs>{bedTile(uid, thing, pl, k)}</defs>}
            <rect x={-w / 2} y={-h / 2} width={w} height={h} fill={`url(#${p}tile)`} />
            {edge && drawThing(thing.look, {x: -w / 2, y: -h / 2, w, h}, p, {...o, edge, border: true})}
          </g>
        );
      }
      return (
        <g key={k} transform={`translate(${cx} ${cy}) rotate(${deg})`}>
          {drawThing(thing.look, {x: -w / 2, y: -h / 2, w, h}, p, {...o, edge})}
        </g>
      );
    };
    const group = (ground: boolean, over: boolean) => {
      const inside = ground ? thing.places.map((pl, k) => (pl.over || pl.loose ? null : one(pl, k))) : [];
      return (
        <g className={[styles.gardenThing, off ? styles.gardenOff : ''].filter(Boolean).join(' ')}>
          {inside.some(Boolean) && <g clipPath={`url(#${uid}clip${thing.i})`}>{inside}</g>}
          {ground && thing.places.map((pl, k) => (pl.loose && !pl.over ? one(pl, k) : null))}
          {over && thing.places.map((pl, k) => (pl.over ? one(pl, k) : null))}
        </g>
      );
    };
    const drawn = group(part !== 'over', part !== 'ground');
    return (
      <>
        {shade && part !== 'over' && (
          <g className={styles.thingShadow} transform={`translate(${shade.dx} ${shade.dy})`}>
            {group(true, true)}
          </g>
        )}
        {drawn}
      </>
    );
  },
  // drawn again only for another thing (the same while nothing of it changes), another shadow, part or state
  (a, b) =>
    a.thing === b.thing && a.uid === b.uid && a.off === b.off && a.part === b.part && a.tiled === b.tiled && a.shade?.dx === b.shade?.dx && a.shade?.dy === b.shade?.dy,
);

// a recorded job as useMowHistory has it: position.history.list's entry with the segments position.history gives
export interface LifeJob {
  job_id: string;
  timestamp: number;
  segments: {attributes: {blades?: boolean}; points: [number, number][]}[];
}

// what the life is drawn from, all of it what MapView has: the map's areas, settings.garden and settings.looks, the
// mower's body (sizesBody, null without sizes), the fit and the ids' start of the garden's defs, now in ms, the map's
// place on earth (datum), the weather (useWeather, only with settings.weather), the mower's rain sensor, its position,
// the last jobs newest first, the live trail in pieces of poses (b: blades on), the lawns' real edges as drawn (left out
// they're worked out from the body, null for the outlines) and the layers switched off (MapControls)
export interface LifeInput {
  areas: MapArea[];
  garden?: Partial<GardenLife>;
  looks?: Record<string, string>;
  lookVariants?: Record<string, string>;
  lookSizes?: Record<string, number>;
  lookTurns?: Record<string, number>;
  lookClosed?: Record<string, boolean>;
  lookGrounds?: Record<string, string>;
  body?: MowerBody | null;
  // how wide the blade cuts, m
  blade?: number;
  fit: Fit;
  uid: string;
  now?: number;
  datum?: {lat: number; lon: number} | null;
  // snowDepth: lying snow in m
  weather?: {code: number; temp: number; raining: boolean; snowing?: boolean; snowDepth?: number} | null;
  rain?: boolean;
  mower?: {x: number; y: number} | null;
  jobs?: LifeJob[] | null;
  track?: readonly {x: number; y: number; b?: boolean}[][] | null;
  edgeLine?: string | null;
  hidden?: Iterable<string> | null;
  // the mower's mow_angle_offset (rad), absolute or on top of each area's direction (the stripes' way)
  angleOffset?: number;
  angleAbsolute?: boolean;
}

export interface LifeScene {
  parts: GardenLife;
  // with runs to show the lawn not cut lately is long: the active lawns are filled with {uid}long instead of their stripes
  long: boolean;
  defs: ReactNode;
  lawn: ReactNode;
  // what the weather leaves on the lawn, and its layer: one at a time
  weather: LawnWeather | null;
  weatherLayer: ReactNode;
  things: ReactNode;
  stones: ReactNode;
  sky: ReactNode;
  // the crowns and parasols reaching over everything, the mower too, and where they hide it
  canopies: ReactNode;
  covers: Cover[];
}

// in the grass mask 45 % white on black, over a lawn's own 45 % it stays that
const FADED = '#737373';
const FAR = {x: -10 * 400, y: -10 * 400, width: 21 * 400, height: 21 * 400};

// what lies on the lawn: snow while it falls or lies there, else wet in the rain, else frost from 0° down. without the
// weather only the rain sensor and a cold time (a winter's low sun)
export function lawnWeather(weather: LifeInput['weather'], rain: boolean, cold: () => boolean): LawnWeather | null {
  if (weather && (weather.snowing || isSnow(weather.code) || (weather.snowDepth ?? 0) >= 0.01)) return 'snow';
  if (rain || weather?.raining) return 'wet';
  return (weather ? weather.temp <= 0 : cold()) ? 'frost' : null;
}

// the garden's life in MapView's layers, null with none of it switched on. over the areas and their fills in this order:
// lawn (the cuts, leaves or daisies, cut to the lawns), the real lawn in the obstacles, weatherLayer (snow, rain or frost on
// all that's grass), stones (the mowing edge along the lawns, their real edges' line is left out then), things (each with
// its shadow, here instead of with its area) and sky (the light over all of it), then the plan, the dock, the track and
// the mower
export function lifeScene(s: LifeInput): LifeScene | null {
  const parts = lifeOf(s.garden);
  if (!parts.sun && !parts.season && !parts.edge && !parts.growth) return null;
  const {fit, uid} = s;
  const m = fit.m;
  const now = s.now ?? Date.now();
  const at = svgAt(fit);
  const square = inSquare(fit);
  const hidden = new Set(s.hidden ?? []);
  const {lawns, obstacles, bySize, along} = lawnsOf(s.areas, s.angleOffset, s.angleAbsolute);
  const key = `${fitKey(fit)}|${along.x},${along.y}`;
  // the lawns without what lies in them, one path to cut the cuts and the season to (even-odd)
  const lawnD = cached(lawnDCache, s.areas, fitKey(fit), () => rings([...lawns, ...obstacles], at));
  const season = seasonOf(s.datum?.lat, new Date(now));
  const place = s.datum ?? somewhere();
  const sun = parts.sun ? sunPosition(place.lat, place.lon, new Date(now)) : null;

  // the last runs cut into the lawn, oldest first, fading as the grass grows back, and the live trail cut fresh
  const past = parts.growth
    ? [...(s.jobs ?? [])]
        .reverse()
        .map((job) => {
          const cut = cached(jobCache, job, key, () => {
            const stretches = job.segments.filter((g) => g.attributes.blades).map((g) => g.points.map(([x, y]) => ({x, y})));
            return stretches.length ? cutPaths(stretches, along, at) : null;
          });
          return cut && {id: job.job_id, opacity: freshness((now / 1000 - job.timestamp) / 86400), ...cut};
        })
        .filter((r) => r !== null)
    : [];
  // a path pair each piece: a new position only changes the last one, so only its stretch is painted again
  const live: {id: number; there: string; back: string}[] = [];
  if (parts.growth && s.track?.length) {
    for (const piece of s.track) {
      const cut = cached(pieceCache, piece, key, () => {
        const stretches: Point[][] = [];
        let run: Point[] = [];
        for (const p of piece) {
          if (p.b ?? true) run.push(p);
          else {
            if (run.length > 1) stretches.push(run);
            run = [];
          }
        }
        if (run.length > 1) stretches.push(run);
        return cutPaths(stretches, along, at);
      });
      if (cut.there || cut.back) live.push({id: pieceId(piece), ...cut});
    }
  }

  const lying = parts.season
    ? lawnWeather(s.weather, !!s.rain, () => season === 'winter' && (sun ?? sunPosition(place.lat, place.lon, new Date(now))).elevation < 12)
    : null;
  const lawnSprinkles = parts.season ? cached(sprinkleCache, s.areas, season, () => sprinkles(lawns, obstacles, season)) : [];
  const light = sun ? lightOf(sun.elevation) : null;
  const castShadow = shadowOf(sun);
  const mower = s.mower ? square(s.mower) : null;
  // how far the light round the mower reaches
  const pool = 3.5 * m;
  const lightMask = light?.dark && mower ? `url(#${uid}night)` : undefined;

  // the stones only along the lawns (the obstacles keep their line), none where two lawns meet, nor where a way, an
  // obstacle or an area not mowed lies against them or over them
  const edgeLine = s.edgeLine !== undefined ? s.edgeLine : s.body ? realEdgeLine(s.areas, s.body, fit, false) : null;
  const stonesD = parts.edge ? (edgeLine ?? lawnLine(lawns, s.areas, fit)) : '';
  const besideD = stonesD
    ? rings(
        s.areas.filter((a) => {
          const type = a.properties.type ?? '';
          return a.outline.length > 2 && !hidden.has(type) && (type === 'nav' || standing(a) || (type === 'mow' && !lawns.includes(a)));
        }),
        at,
      )
    : '';
  const garden = gardenThings(s.areas, s.looks, s.body ?? null, fit, {
    variants: s.lookVariants,
    sizes: s.lookSizes,
    turns: s.lookTurns,
    closed: s.lookClosed,
    grounds: s.lookGrounds,
    angleOffset: s.angleOffset,
    angleAbsolute: s.angleAbsolute,
  });
  const visible = bySize.filter((a) => !hidden.has(a.properties.type ?? ''));
  // where grass is, for the cuts and the weather: the areas in the order they're drawn, white the ones filled with lawn or
  // meadow (one switched off as faded as in MapView.module.css), black the ways and paving over them, and the lawn up to the real edges (where these are shown)
  const grass = edgeLine === null || !s.body ? null : edgePaths(s.areas, s.body, fit, !hidden.has('obstacle'));
  const isGrass = (a: MapArea) => {
    const fill = fillOf(a, garden);
    return fill === 'meadow' || (a.properties.type === 'mow' && fill !== null);
  };
  // what stands on a lawn switched off (the topmost one under its middle): the grass round it is as faded as the lawn
  const faded = visible.filter((a) => {
    if (!standing(a) || isPin(a)) return false;
    const {x, y} = pinAt(a);
    return visible.findLast((l) => l.properties.type === 'mow' && containsPoint(l.outline, x, y))?.properties.active === false;
  });
  const pointsText = (a: MapArea) => cached(pointsCache, a, fitKey(fit), () => a.outline.map(at).join(' '));
  // a pattern's smallest size: in a big garden its drops would only be dots
  const weatherM = Math.max(m, 15);
  // the things reaching over the others and the mower, of the areas shown
  const shown = visible
    .map((a) => garden.things.get(a.id))
    .filter((t): t is Thing => !!t && t.places.some((pl) => pl.over));

  return {
    parts,
    long: past.length > 0,
    defs: (
      <defs>
        <LifeDefs uid={uid} m={m} />
        <clipPath id={`${uid}lawnClip`}>
          <path d={lawnD} clipRule="evenodd" />
        </clipPath>
        <mask id={`${uid}grass`} maskUnits="userSpaceOnUse" {...FAR}>
          {grass?.grassOutside && <path d={grass.grassOutside} fill="#fff" />}
          {visible
            .filter((a) => !isPin(a))
            .map((a) => {
              const points = pointsText(a);
              return isGrass(a) ? (
                <polygon key={a.id} points={points} fill={faded.includes(a) ? FADED : '#fff'} fillOpacity={a.properties.active === false ? 0.45 : undefined} />
              ) : (
                <polygon key={a.id} points={points} fill="#000" stroke="#000" />
              );
            })}
          {grass?.grassObstacles && <path d={grass.grassObstacles} fill="#fff" />}
          {grass?.grassObstacles && faded.length > 0 && <path d={grass.grassObstacles} fill={FADED} clipPath={`url(#${uid}faded)`} />}
        </mask>
        {faded.length > 0 && (
          <clipPath id={`${uid}faded`}>
            {faded.map((a) => (
              <polygon key={a.id} points={pointsText(a)} />
            ))}
          </clipPath>
        )}
        {lying && <WeatherPattern uid={uid} kind={lying} m={weatherM} />}
      </defs>
    ),
    lawn: (
      <g className={styles.gardenLife} clipPath={`url(#${uid}lawnClip)`} mask={`url(#${uid}grass)`}>
        {/* where the mower cut lately, fading as it grows back, and where it cuts now */}
        {(past.length > 0 || live.length > 0) && (
          <g className={styles.cuts} strokeWidth={(s.blade ?? 0.18) * m}>
            {past.map((c) => (
              <g key={c.id} opacity={c.opacity}>
                <path className={styles.cutThere} d={c.there} />
                <path className={styles.cutBack} d={c.back} />
              </g>
            ))}
            {live.map((c) => (
              <g key={'live' + c.id}>
                <path className={styles.cutThere} d={c.there} />
                <path className={styles.cutBack} d={c.back} />
              </g>
            ))}
          </g>
        )}
        {lawnSprinkles.map((sp, i) => drawSprinkle({...sp, ...square(sp)}, m, season, i))}
      </g>
    ),
    weather: lying,
    weatherLayer: lying && (
      <g className={styles.gardenLife} mask={`url(#${uid}grass)`}>
        <rect {...FAR} fill={`url(#${uid}weather)`} />
        {/* the snow's edge along the lawns, the mask leaves its inner half */}
        {lying === 'snow' && (
          <path
            d={edgeLine ?? lawnLine(lawns, s.areas, fit)}
            fill="none"
            stroke="#93aecb"
            strokeOpacity="0.75"
            strokeWidth={0.14 * weatherM}
            style={SCALING}
          />
        )}
      </g>
    ),
    things: visible.map((a) => {
      const thing = garden.things.get(a.id);
      if (!thing) return null;
      const shade = castShadow ? thingShadow(thing.look, biggest(thing.places), castShadow, m) : null;
      return <GardenThing key={'t' + a.id} uid={uid} thing={thing} off={a.properties.active === false} shade={shade} part="ground" />;
    }),
    canopies: shown.map((thing) => {
      const crown = <GardenThing uid={uid} thing={thing} off={s.areas.find((a) => a.id === thing.id)?.properties.active === false} part="over" />;
      // the crowns lie over the sky's light: once more in its color, so they get dark with the garden. the light round the
      // mower only on the ones it reaches, the others aren't painted again with every position
      const lit = mower && thing.places.some((pl) => pl.over && Math.hypot(pl.cx - mower.x, pl.cy - mower.y) < pool + Math.hypot(pl.w, pl.h));
      return (
        <Fragment key={'c' + thing.id}>
          {crown}
          {light && (
            <g className={styles.crownLight} color={light.color} opacity={light.opacity} mask={lit ? lightMask : undefined}>
              {crown}
            </g>
          )}
        </Fragment>
      );
    }),
    covers: coversOf(shown),
    stones: stonesD ? (
      <>
        {/* a little over the areas lying against the lawn, a stone half on them would show */}
        {besideD && (
          <mask id={`${uid}stones`} maskUnits="userSpaceOnUse" {...FAR}>
            <rect {...FAR} fill="#fff" />
            <path d={besideD} fill="#000" stroke="#000" strokeWidth={0.2 * m} />
          </mask>
        )}
        <g className={styles.stones} mask={besideD ? `url(#${uid}stones)` : undefined}>
          <path d={stonesD} strokeWidth={0.17 * m} strokeDasharray={`${0.26 * m} ${0.04 * m}`} />
          <path className={styles.stoneTop} d={stonesD} strokeWidth={0.11 * m} strokeDasharray={`${0.26 * m} ${0.04 * m}`} />
        </g>
      </>
    ) : null,
    sky: (
      <>
        {light && (
          <>
            {light.dark && mower && (
              <mask id={`${uid}night`} maskUnits="userSpaceOnUse" {...FAR}>
                <rect {...FAR} fill="#fff" />
                <circle cx={mower.x} cy={mower.y} r={pool} fill={`url(#${uid}pool)`} />
              </mask>
            )}
            <rect className={styles.gardenLight} {...FAR} fill={light.color} opacity={light.opacity} mask={lightMask} />
          </>
        )}
      </>
    ),
  };
}

// the pictures of a list without the one under this key (the garden's life lists them keyed by their area)
export const withoutKey = (nodes: ReactNode, key: string) => (Array.isArray(nodes) ? nodes.filter((n) => !(isValidElement(n) && n.key === key)) : nodes);

// ---- the garden without its life as MapView draws it, for the home assistant card (mowbite-art.js gardenAreas)

export type GardenInput = Pick<
  LifeInput,
  'areas' | 'looks' | 'lookVariants' | 'lookSizes' | 'lookTurns' | 'lookClosed' | 'lookGrounds' | 'body' | 'fit' | 'uid' | 'angleOffset' | 'angleAbsolute'
>;

export interface GardenScene {
  // GardenDefs and the beds' tiles, everything the rest refers to
  defs: ReactNode;
  // by area id: what it's filled with ({uid}{fill}), what stands on its ground and the crowns and parasols over it
  fills: Record<string, Look>;
  things: Record<string, ReactNode>;
  over: Record<string, ReactNode>;
  covers: Cover[];
  // the real edges (edgePaths), null without the mower's body
  edges: ReturnType<typeof edgePaths> | null;
}

// what MapView draws of the garden without its life: the defs, each area's fill, the things on the ground and over it, the
// real edges
export function gardenScene(s: GardenInput): GardenScene {
  const {fit, uid} = s;
  const garden = gardenThings(s.areas, s.looks, s.body ?? null, fit, {
    variants: s.lookVariants,
    sizes: s.lookSizes,
    turns: s.lookTurns,
    closed: s.lookClosed,
    grounds: s.lookGrounds,
    angleOffset: s.angleOffset,
    angleAbsolute: s.angleAbsolute,
  });
  const fills: Record<string, Look> = {};
  const things: Record<string, ReactNode> = {};
  const over: Record<string, ReactNode> = {};
  const overThings: Thing[] = [];
  for (const a of s.areas) {
    const fill = fillOf(a, garden);
    if (fill) fills[a.id] = fill;
    const thing = garden.things.get(a.id);
    if (!thing) continue;
    const off = a.properties.active === false;
    if (thing.places.some((pl) => !pl.over)) things[a.id] = <GardenThing uid={uid} thing={thing} off={off} part="ground" tiled />;
    if (thing.places.some((pl) => pl.over)) {
      over[a.id] = <GardenThing uid={uid} thing={thing} off={off} part="over" tiled />;
      overThings.push(thing);
    }
  }
  return {
    defs: (
      <>
        <GardenDefs uid={uid} m={fit.m} lawns={garden.angles} clips={garden.clips} />
        <defs>{bedTiles(uid, garden.things.values())}</defs>
      </>
    ),
    fills,
    things,
    over,
    covers: coversOf(overThings),
    edges: s.body ? edgePaths(s.areas, s.body, fit) : null,
  };
}
