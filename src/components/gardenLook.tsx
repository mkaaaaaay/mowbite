'use client';

import type {MapArea, Point} from '@/hooks/useMowerMap';
import {containsPoint, markIn, middleOf, polygonArea} from '@/lib/geometry';
import {tr} from '@/lib/i18n';
import {hasPicture, isPin, pinAt, realInsides, type MowerBody} from '@/lib/mowerBody';
import {autoMowAngle} from '@/lib/mowStripes';
import type {LookKey, Settings} from '@/lib/settings';
import {memo, useEffect, useId} from 'react';
import {createPortal} from 'react-dom';
import {BY_NAME, GROUPS, PICTURE_KEYS, PICTURES, random, type Box} from './gardenPictures';
import RemoteStop from './RemoteStop';
import styles from './MapLookSettings.module.css';

// The garden map style, drawn from above like the pictures in the guides: the lawn mown in stripes along each area's
// mowing direction, an area not mowed as meadow, ways and obstacles as the picture picked for them, else from their
// name (a way as gravel, an obstacle as a pond, a tree, a house ... or a bed). The pictures are in gardenPictures.

export type Look = string;
export type {Box};

export const isThing = (look: Look) => !!PICTURES[look]?.thing;

// what can stand by itself as a pin: a thing with a size of its own, not a bed, a ground or a way
export const PIN_KEYS = PICTURE_KEYS.filter((k) => {
  const pic = PICTURES[k];
  return !!pic.thing && !!pic.size && !pic.fill && !pic.way && !pic.tile;
});

// how big a pin is drawn without a size picked (m across, a long one its length): a third of the way from its smallest
// to its biggest, rounded to 10 cm
export function pinSize(look: Look): number {
  const [lo, hi] = PICTURES[look]?.size ?? [1, 1];
  return Math.round((lo + (hi - lo) / 3) * 10) / 10;
}

// what a way or an obstacle is drawn as: the picture picked for it, else from its name, a way only as a ground (gravel
// unless the name says otherwise) or as steps or a bridge, an obstacle as anything (a bed unless the name says otherwise)
export function areaLook(area: MapArea, looks?: Record<string, string>): Look {
  const picked = looks?.[area.id];
  if (picked && PICTURES[picked]) return picked;
  const name = area.properties.name ?? '';
  const way = area.properties.type === 'nav';
  return BY_NAME.find(([look, re]) => (!way || !isThing(look) || PICTURES[look].way) && re.test(name))?.[0] ?? (way ? 'gravel' : 'bed');
}

// the texture an area is filled with: the ground itself, or the one around a thing
export const groundOf = (look: Look): Look => (isThing(look) ? (PICTURES[look].around ?? 'meadow') : look);

// p starts the ids of its gradients and clips, unique on the page. seed varies it (the area's id: the same tree every time,
// p without one), variant is the color picked for it (settings.lookVariants), m svg units per meter (left out or not above
// 0: from the box), edge a bed's real edge in the box's units, closed a parasol folded up, tile a bed as one tile of a
// pattern, border only its border. nothing in a box without width or height
export const drawThing = (
  look: Look,
  box: Box,
  p = 'gp',
  o?: {seed?: string; variant?: string; m?: number; edge?: [number, number][]; closed?: boolean; foot?: {deg: number; s: number}; tile?: boolean; border?: boolean; bare?: boolean},
) =>
  box.w > 0 && box.h > 0
    ? PICTURES[look]?.thing?.(box, p, {
        seed: o?.seed ?? p,
        variant: o?.variant,
        m: (o?.m ?? 0) > 0 ? o?.m : undefined,
        edge: o?.edge,
        closed: o?.closed,
        foot: o?.foot,
        tile: o?.tile,
        border: o?.border,
        bare: o?.bare,
      })
    : null;

// how far a point is from the outline. an edge clearly farther than the nearest so far isn't measured exactly
function edgeDistance(o: Point[], x: number, y: number) {
  let best = Infinity;
  let square = Infinity;
  for (let i = 0; i < o.length; i++) {
    const [a, b] = [o[i], o[(i + 1) % o.length]];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len)) : 0;
    const [ex, ey] = [x - a.x - t * dx, y - a.y - t * dy];
    const sq = ex * ex + ey * ey;
    if (sq > square * 1.000001) continue;
    square = Math.min(square, sq);
    best = Math.min(best, Math.hypot(ex, ey));
  }
  return best;
}

export interface Place {
  cx: number;
  cy: number;
  deg: number;
  w: number;
  h: number;
  // reaches over the area's edge (a crown, a parasol), not cut to it
  over?: boolean;
  // made bigger than its area by hand: not cut to it either, but on the ground
  loose?: boolean;
  // one of several in the area, varied by this
  seed?: string;
  // the foot of something turned: which way it lies (degrees in the svg) and how big it may be to stay in the area
  foot?: {deg: number; s: number};
  // a shrub standing in a bed (its accent): drawn as this picture in this color
  look?: Look;
  variant?: string;
}

// where a thing goes in its area, o its outline in svg units: around cx, cy, turned deg, w by h. a long one along the
// area's long side into the biggest box of that shape that fits in it, any other into the biggest circle in it
export function placeThing(look: Look, o: Point[], turn?: number): Place {
  if (PICTURES[look]?.fill) {
    // a bed over the whole area
    const [xs, ys] = [o.map((q) => q.x), o.map((q) => q.y)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, deg: 0, w: x1 - x0, h: y1 - y0};
  }
  const n = o.length;
  const [mx, my] = [o.reduce((s, p) => s + p.x, 0) / n, o.reduce((s, p) => s + p.y, 0) / n];
  if (PICTURES[look]?.long) {
    // the long side from how the points spread, or the way it's turned (degrees)
    let [sxx, syy, sxy] = [0, 0, 0];
    for (const p of o) {
      sxx += (p.x - mx) ** 2;
      syy += (p.y - my) ** 2;
      sxy += (p.x - mx) * (p.y - my);
    }
    const a = turn !== undefined ? (turn * Math.PI) / 180 : 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const us = o.map((p) => (p.x - mx) * c + (p.y - my) * s);
    const vs = o.map((p) => -(p.x - mx) * s + (p.y - my) * c);
    const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
    const [uc, vc] = [(u0 + u1) / 2, (v0 + v1) / 2];
    const [cx, cy] = [mx + uc * c - vc * s, my + uc * s + vc * c];
    // smaller until its corners and the middles of its sides are inside
    for (let f = 0.92; f > 0.3; f -= 0.04) {
      const [w, h] = [(u1 - u0) * f, (v1 - v0) * f];
      const edge = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j])).filter(([i, j]) => i || j);
      if (edge.every(([i, j]) => containsPoint(o, cx + ((i * w) / 2) * c - ((j * h) / 2) * s, cy + ((i * w) / 2) * s + ((j * h) / 2) * c))) {
        return {cx, cy, deg: (a * 180) / Math.PI, w, h};
      }
    }
  }
  // the biggest circle: its middle looked for on a grid, finer around the best one so far
  let best = {x: mx, y: my, r: containsPoint(o, mx, my) ? edgeDistance(o, mx, my) : 0};
  const xs = o.map((p) => p.x);
  const ys = o.map((p) => p.y);
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let pass = 0; pass < 3; pass++) {
    const k = 14;
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) {
        const [x, y] = [x0 + ((x1 - x0) * (i + 0.5)) / k, y0 + ((y1 - y0) * (j + 0.5)) / k];
        if (!containsPoint(o, x, y)) continue;
        const r = edgeDistance(o, x, y);
        if (r > best.r) best = {x, y, r};
      }
    }
    const [dx, dy] = [(x1 - x0) / k, (y1 - y0) / k];
    [x0, x1, y0, y1] = [best.x - dx, best.x + dx, best.y - dy, best.y + dy];
  }
  return {cx: best.x, cy: best.y, deg: turn ?? 0, w: 2 * best.r, h: 2 * best.r};
}

// a foot round cx, cy in the outline: lying the way the outline does (the narrowest box round it, a square drawn by hand
// lies along its sides) and the biggest square that way with its corners and the middles of its sides inside
function footIn(o: Point[], cx: number, cy: number): {deg: number; s: number} {
  let best = {a: 0, area: Infinity};
  for (let d = 0; d < 90; d++) {
    const a = (d * Math.PI) / 180;
    const us = o.map((p) => p.x * Math.cos(a) + p.y * Math.sin(a));
    const vs = o.map((p) => -p.x * Math.sin(a) + p.y * Math.cos(a));
    const area = (Math.max(...us) - Math.min(...us)) * (Math.max(...vs) - Math.min(...vs));
    if (area < best.area) best = {a, area};
  }
  const [c, sn] = [Math.cos(best.a), Math.sin(best.a)];
  const inside = (h: number) =>
    [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => (!i && !j) || containsPoint(o, cx + i * h * c - j * h * sn, cy + i * h * sn + j * h * c)));
  let [lo, hi] = [0, Math.sqrt(best.area)];
  for (let k = 0; k < 20; k++) {
    const h = (lo + hi) / 2;
    if (inside(h)) lo = h;
    else hi = h;
  }
  return {deg: (best.a * 180) / Math.PI, s: 2 * lo};
}

// round ones as big across as each() says packed into the outline as snug as they go, each a little into the next. over:
// only their middles inside (crowns over the edge), else inside but for a little. extra: a spot that's surely free
function pack(o: Point[], each: () => number, over: boolean, rnd: () => number, extra: Point & {e: number}, most = 40) {
  const xs = o.map((p) => p.x);
  const ys = o.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const big = Math.max(x1 - x0, y1 - y0);
  const first = each() / 2;
  const step = Math.max(big / 60, Math.min(big / 30, first * 0.25));
  const spots = [extra];
  for (let x = x0 + step / 2; x < x1; x += step) {
    for (let y = y0 + step / 2; y < y1; y += step) {
      if (containsPoint(o, x, y)) spots.push({x, y, e: edgeDistance(o, x, y)});
    }
  }
  const out: {x: number; y: number; r: number}[] = [];
  for (let k = 0; k < most; k++) {
    const r = k ? each() / 2 : first;
    let best: (Point & {e: number}) | null = null;
    let least = Infinity;
    for (const c of spots) {
      let gap = c.e - r * (over ? 0.15 : 0.8);
      for (let i = 0; i < out.length && gap >= 0; i++) gap = Math.min(gap, Math.hypot(c.x - out[i].x, c.y - out[i].y) - (r + out[i].r) * (over ? 0.62 : 0.8));
      if (gap < 0) continue;
      const score = gap + rnd() * r * 0.3;
      if (score < least) [least, best] = [score, c];
    }
    if (!best) break;
    // a crown reaches over the edge, a bush is only as big as fits there: whole inside the area, cut to it otherwise
    out.push({x: best.x, y: best.y, r: over ? r : Math.min(r, best.e)});
  }
  return out;
}

// where a thing goes in its area about as big as it really is (PICTURES' size), o the area's outline in svg units, m svg
// units per meter, seed the area's id. size and turn picked for the area: how big it is in meters (across, a long one its
// length, bushes and trees each), which way it lies or reaches (degrees in the svg, 0 right). by itself a long one lies
// along the area no longer nor deeper than it is, a crown or a parasol reaches over the edge, several bushes or trees
// stand where there's room, any other goes into the biggest circle but no bigger than it is. one made bigger than its
// area isn't cut to it. none where nothing fits (all of the outline on a line), nor one under a centimeter wide or deep,
// nor a picture a hundred times longer than deep (a bed fills any area, it's drawn as a tile)
export function placeThings(look: Look, o: Point[], m: number, seed: string, size?: number, turn?: number): Place[] {
  const least = m > 0 ? 0.01 * m : 0;
  const fill = !!PICTURES[look]?.fill;
  const above = !!PICTURES[look]?.above;
  const places = placesOf(look, o, m, seed, size, turn)
    .filter((pl) => pl.w > least && pl.h > least && (fill || Math.min(pl.w, pl.h) * 100 >= Math.max(pl.w, pl.h)))
    .map((pl) => (above ? {...pl, over: true} : pl));
  return places.length ? [...places, ...accents(look, o, m, seed)] : places;
}

// the shrubs standing in a bed (PICTURES' accent): about one every so many square meters, each whole inside the area
// with room round it and apart from the others, the same every time
function accents(look: Look, o: Point[], m: number, seed: string): Place[] {
  const a = PICTURES[look]?.accent;
  if (!a || !(m > 0) || o.length < 3) return [];
  const n = Math.min(12, Math.floor(Math.abs(polygonArea(o)) / (m * m) / a.every));
  if (!n) return [];
  const rnd = random(seed + 'accent');
  const xs = o.map((p) => p.x);
  const ys = o.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(0.15 * m, Math.sqrt(((x1 - x0) * (y1 - y0)) / 3000));
  const spots: {x: number; y: number; e: number}[] = [];
  for (let x = x0 + step / 2; x < x1; x += step) {
    for (let y = y0 + step / 2; y < y1; y += step) if (containsPoint(o, x, y)) spots.push({x, y, e: edgeDistance(o, x, y)});
  }
  const out: Place[] = [];
  for (let k = 0; k < n * 4 && out.length < n; k++) {
    const r = ((a.size[0] + (a.size[1] - a.size[0]) * rnd()) * m) / 2;
    const free = spots.filter((c) => c.e >= r * 1.15 && out.every((q) => Math.hypot(c.x - q.cx, c.y - q.cy) >= (r + q.w / 2) * 1.6));
    if (!free.length) continue;
    const c = free[Math.floor(rnd() * free.length)];
    const variant = a.variants?.[Math.floor(rnd() * a.variants.length)];
    out.push({cx: c.x, cy: c.y, deg: 0, w: 2 * r, h: 2 * r, seed: `${seed}~a${out.length}`, look: a.look, variant});
  }
  return out;
}

function placesOf(look: Look, o: Point[], m: number, seed: string, size?: number, turn?: number): Place[] {
  const pic = PICTURES[look];
  const fit = placeThing(look, o, pic?.over ? undefined : turn);
  if (!pic || !(m > 0)) return [fit];
  const own = size && size > 0 ? size * m : undefined;
  if (pic.long) {
    const w = pic.size ? Math.min(fit.w, pic.size[1] * m) : fit.w;
    // turned by hand it keeps lying that way: never deeper than long
    const h = Math.min(pic.deep ? Math.min(fit.h, pic.deep * m) : fit.h, turn !== undefined ? w : Infinity);
    if (!own) return [{...fit, w, h}];
    const k = own / w;
    return [{...fit, w: own, h: h * k, loose: own > fit.w + 0.01 || h * k > fit.h + 0.01}];
  }
  if (!pic.size) return [own ? {...fit, w: own, h: own, loose: own > fit.w + 0.01} : fit];
  const [lo, hi] = [pic.size[0] * m, pic.size[1] * m];
  if (pic.many) {
    const rnd = random(seed + 'many');
    // trees as big as they are over the edge, bushes no bigger than fits, mostly on the small side
    const top = pic.over ? hi : Math.min(hi, fit.w * 0.9);
    const from = Math.min(lo, top);
    const each = own ? () => own : () => from + (top - from) * (pic.over ? 0.1 + rnd() * 0.4 : rnd() * 0.55);
    const spots = pack(o, each, !!pic.over, rnd, {x: fit.cx, y: fit.cy, e: fit.w / 2});
    if (spots.length > 1) {
      return spots
        .map((c, k) => ({cx: c.x, cy: c.y, deg: turn ?? 0, w: 2 * c.r, h: 2 * c.r, over: pic.over, seed: k ? `${seed}~${k}` : undefined}))
        .sort((a, b) => a.w - b.w);
    }
  }
  if (pic.over) {
    const s = own ?? Math.min(Math.max(fit.w, lo), hi);
    return [{...fit, w: s, h: s, over: true, deg: turn ?? fit.deg, foot: pic.foot ? footIn(o, fit.cx, fit.cy) : undefined}];
  }
  const s = own ?? Math.min(fit.w, hi);
  return [{...fit, w: s, h: s, loose: s > fit.w + 0.01}];
}

// a ground as a texture with this id, m: svg units per meter
function texture(look: Look, id: string, m: number) {
  const tile = PICTURES[look]?.tile;
  if (!tile) return null;
  return (
    <pattern key={id} id={id} patternUnits="userSpaceOnUse" width={tile.w * m} height={tile.h * m}>
      <rect width={tile.w * m} height={tile.h * m} fill={tile.base} />
      {tile.draw(m)}
    </pattern>
  );
}

// every ground as a texture {uid}{its name}, drawn again only for another uid or size
const GardenTextures = memo(function GardenTextures({uid, m}: {uid: string; m: number}) {
  return <>{PICTURE_KEYS.map((look) => texture(look, uid + look, m))}</>;
});

// the textures and outlines to cut things to, once per map. lawns: each mowing area's direction in radians, the area's
// lawn is {uid}lawn{its index}, every ground {uid}{its name}, the outline of thing i {uid}clip{i}. ids start with uid,
// several maps can be on one page
export function GardenDefs({uid, m, lawns, clips}: {uid: string; m: number; lawns: number[]; clips: string[]}) {
  return (
    <defs>
      {/* stripes a meter wide along the mowing direction (svg y points down, the angle counts the other way round) */}
      {lawns.map((angle, i) => (
        <pattern
          key={i}
          id={`${uid}lawn${i}`}
          patternUnits="userSpaceOnUse"
          width={2 * m}
          height={2 * m}
          patternTransform={`rotate(${(-angle * 180) / Math.PI})`}
        >
          <rect width={2 * m} height={2 * m} fill="#4a873b" />
          <rect width={2 * m} height={m} fill="#539340" />
        </pattern>
      ))}
      <GardenTextures uid={uid} m={m} />
      {clips.map((points, i) => (
        <clipPath key={i} id={`${uid}clip${i}`}>
          <polygon points={points} />
        </clipPath>
      ))}
    </defs>
  );
}

// where MapView's square of 400 shows the map: m svg units per meter, the map's corner minX, minY at padX, padY from the
// square's bottom left (svg's y points down)
export interface Fit {
  minX: number;
  minY: number;
  m: number;
  padX: number;
  padY: number;
}

export const fitKey = (f: Fit) => `${f.minX},${f.minY},${f.m},${f.padX},${f.padY}`;
export const inSquare = (f: Fit) => (p: Point): Point => ({x: (p.x - f.minX) * f.m + f.padX, y: 400 - ((p.y - f.minY) * f.m + f.padY)});

// a map's garden as MapView draws it: each mowing area's lawn by the index of its stripes (angles: their directions),
// each way's and obstacle's look, and things placed in the area's real edge (with the mower's body known, else in its
// outline) at their size (sizes: picked per area, settings.lookSizes), cut to clips[i] unless they reach over it. a pin's
// thing stands round where it is, it has no look (nothing to fill). m: svg units per meter. worked out again only for
// another map, looks, body or fit, the places only for an area that changed
export interface GardenThing {
  i: number;
  id: string;
  look: Look;
  variant?: string;
  m: number;
  places: Place[];
  // a bed's real edge (svg units), its border goes along it
  edge?: Point[];
  // a parasol folded up
  closed?: boolean;
  // a bed over the whole area, drawn as a pattern
  fill?: boolean;
  // a bed without its own soil, the ground picked for the area shows between its plants
  bare?: boolean;
}
export interface GardenThings {
  lawns: Map<string, number>;
  looks: Map<string, Look>;
  // the ground picked for what's under and round an area's picture, by area id
  grounds: Map<string, Look>;
  things: Map<string, GardenThing>;
  angles: number[];
  clips: string[];
}

// what's picked for each area's picture besides which one (settings.lookVariants, lookSizes, lookTurns, lookClosed,
// lookGrounds): its color, size (m), direction (degrees in the svg), a parasol folded up and the ground under it, by area id
export interface ThingsOwn {
  variants?: Record<string, string>;
  sizes?: Record<string, number>;
  turns?: Record<string, number>;
  closed?: Record<string, boolean>;
  grounds?: Record<string, string>;
  // the mower's mow_angle_offset (rad), on top of each area's direction or in place of it (absolute), like mower_logic
  angleOffset?: number;
  angleAbsolute?: boolean;
}

export const ownOf = (s: Pick<Settings, Exclude<LookKey, 'looks'>>): ThingsOwn => ({variants: s.lookVariants, sizes: s.lookSizes, turns: s.lookTurns, closed: s.lookClosed, grounds: s.lookGrounds});

const thingsCache = new WeakMap<object, {looks?: object; own: ThingsOwn; body: object | null; key: string; out: GardenThings}>();

// the things a cantilever parasol stands by, it reaches over them
const SEATS = ['table', 'furniture', 'lounge', 'lounger', 'bench', 'pingPong', 'grill', 'firePit', 'hotTub'];

// which way a thing that faces a way does by itself: towards the nearest table or seats within 6 m (a pin's too), else
// towards the middle of the lawn it stands in. degrees in the svg (at: map to svg), 0 without either
export function facing(a: MapArea, areas: MapArea[], looks: Record<string, string> | undefined, at: (p: Point) => Point): number {
  const from = middleOf(a.outline);
  let near: {d: number; to: Point} | null = null;
  for (const b of areas) {
    if (b === a || b.outline.length < 3 || (!hasPicture(b) && !isPin(b))) continue;
    if (!SEATS.includes(areaLook(b, looks))) continue;
    const to = middleOf(b.outline);
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    if (d < 6 && (!near || d < near.d)) near = {d, to};
  }
  const lawn = near ? null : areas.find((b) => b.properties.type === 'mow' && b.outline.length > 2 && containsPoint(b.outline, from.x, from.y));
  const to = near?.to ?? (lawn ? middleOf(lawn.outline) : null);
  if (!to) return 0;
  const [p, q] = [at(from), at(to)];
  return (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
}
// thing: the one handed out last for the area, kept while nothing of it changes so GardenThing isn't drawn again
type Placed = {key: string; body: object | null; real: string; outline: Point[]; places: Place[]; thing?: GardenThing};
const placeCache = new WeakMap<MapArea, Placed>();

export function gardenThings(
  areas: MapArea[],
  looks: Record<string, string> | undefined,
  body: MowerBody | null,
  fit: Fit,
  own: ThingsOwn = {},
): GardenThings {
  const {variants, sizes, turns, closed, grounds, angleOffset = 0, angleAbsolute = false} = own;
  const key = fitKey(fit);
  const hit = thingsCache.get(areas);
  const same = (o: ThingsOwn) =>
    o.variants === variants &&
    o.sizes === sizes &&
    o.turns === turns &&
    o.closed === closed &&
    o.grounds === grounds &&
    (o.angleOffset ?? 0) === angleOffset &&
    !!o.angleAbsolute === angleAbsolute;
  if (hit && hit.looks === looks && same(hit.own) && hit.body === body && hit.key === key) return hit.out;
  const at = inSquare(fit);
  const insides = body ? realInsides(areas, body) : null;
  const out: GardenThings = {lawns: new Map(), looks: new Map(), grounds: new Map(), things: new Map(), angles: [], clips: []};
  // the area's thing, the same one as before while nothing of it changed, and the outline it's cut to (clip i)
  const handOut = (a: MapArea, look: Look, placed: Placed) => {
    const edge = PICTURES[look].edged ? placed.outline : undefined;
    const folded = PICTURES[look].folds && closed?.[a.id] ? true : undefined;
    const fill = PICTURES[look].fill;
    const bare = fill && out.grounds.has(a.id) ? true : undefined;
    const thing: GardenThing = {i: out.clips.length, id: a.id, look, variant: variants?.[a.id], m: fit.m, places: placed.places, edge, closed: folded, fill, bare};
    const was = placed.thing;
    placed.thing = was && (Object.keys(thing) as (keyof GardenThing)[]).every((k) => was[k] === thing[k]) ? was : thing;
    out.things.set(a.id, placed.thing);
    out.clips.push(placed.outline.map((p) => `${p.x},${p.y}`).join(' '));
  };
  for (const a of areas) {
    const type = a.properties.type;
    if (type === 'mow') {
      out.lawns.set(a.id, out.angles.length);
      out.angles.push(angleAbsolute ? angleOffset : (a.properties.angle ?? autoMowAngle(a.outline)) + angleOffset);
    } else if (isPin(a)) {
      // a pin: its picture once round where it stands, as big and turned as picked (else its usual size, towards what it
      // faces or not turned), not cut to anything and without a ground of its own
      const look = areaLook(a, looks);
      if (!PIN_KEYS.includes(look) || !a.outline.length) continue;
      const pic = PICTURES[look];
      const own = sizes?.[a.id];
      const size = own && own > 0 ? own : pinSize(look);
      const deg = turns?.[a.id] ?? (pic.turn ? facing(a, areas, looks, at) : 0);
      const mid = at(pinAt(a));
      const placeKey = `pin|${look}|${size}|${deg}|${mid.x},${mid.y}|${key}`;
      let placed = placeCache.get(a);
      if (!placed || placed.key !== placeKey) {
        // a long one as deep for its length as at its usual size
        const deep = pic.long && pic.deep ? Math.min(1, pic.deep / pinSize(look)) : 1;
        const w = size * fit.m;
        const place: Place = {cx: mid.x, cy: mid.y, deg, w, h: w * deep, loose: true, over: pic.over || pic.above || undefined};
        placed = {key: placeKey, body: null, real: '', outline: a.outline.map(at), places: [place]};
        placeCache.set(a, placed);
      }
      handOut(a, look, placed);
    } else if (hasPicture(a) && a.outline.length > 2) {
      const look = areaLook(a, looks);
      out.looks.set(a.id, look);
      if (!isThing(look)) continue;
      const ground = grounds?.[a.id];
      if (ground && PICTURES[ground]?.tile) out.grounds.set(a.id, ground);
      const turn = turns?.[a.id] ?? (PICTURES[look].turn ? facing(a, areas, looks, at) : undefined);
      const placeKey = `${look}|${sizes?.[a.id] ?? ''}|${turn ?? ''}|${key}`;
      // the real edge, shrunk together with its neighbours
      const real = insides?.get(a.id) ?? a.outline;
      const realKey = real.map((p) => `${p.x},${p.y}`).join(' ');
      let placed = placeCache.get(a);
      if (!placed || placed.key !== placeKey || placed.body !== body || placed.real !== realKey) {
        const outline = real.map(at);
        placed = {key: placeKey, body, real: realKey, outline, places: placeThings(look, outline, fit.m, a.id, sizes?.[a.id], turn)};
        placeCache.set(a, placed);
      }
      if (!placed.places.length) continue;
      handOut(a, look, placed);
    }
  }
  thingsCache.set(areas, {looks, own: {variants, sizes, turns, closed, grounds, angleOffset, angleAbsolute}, body, key, out});
  return out;
}

// the pin a tap at p hits (svg units, at: map to svg): the one with its middle nearest, within reach of it or within its
// picture, a crown's or a parasol's only within reach (the lawn under it stays free). things: gardenThings', without
// one a pin is only its middle. null for none
export function pinTapped(areas: MapArea[], things: Map<string, GardenThing> | null, at: (p: Point) => Point, p: Point, reach: number) {
  let best: {id: string; d: number; r: number} | null = null;
  for (const a of areas) {
    if (!isPin(a) || !a.outline.length) continue;
    const {pl, ...mid} = ringAt(a, things, at);
    const r = pl && !pl.over ? Math.max(pl.w, pl.h) / 2 : 0;
    const d = Math.hypot(mid.x - p.x, mid.y - p.y);
    if (d > Math.max(reach, r)) continue;
    // the nearer one, the smaller one of two as near
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && r < best.r)) best = {id: a.id, d, r};
  }
  return best && {id: best.id, d: best.d};
}

// where the ring of an area's or a pin's picture goes while decorating (svg units, at: map to svg): the middle of what's
// drawn there once, else of the area. pl: what's drawn there
export function ringAt(a: MapArea, things: Map<string, GardenThing> | null, at: (p: Point) => Point): {x: number; y: number; pl?: Place} {
  const thing = things?.get(a.id);
  const pl = thing && !thing.fill && (isPin(a) || thing.places.length === 1) ? thing.places[0] : undefined;
  return pl ? {x: pl.cx, y: pl.cy, pl} : at(isPin(a) ? pinAt(a) : markIn(a.outline));
}

// what a tap at p hits while decorating: a pin (pinTapped) or an area with a picture, the smallest it's inside of (areas:
// big ones first), else the one with its ring nearest and within reach. of both the one with its middle nearer
export function pictureTapped(areas: MapArea[], look: GardenThings | null, at: (p: Point) => Point, p: Point, reach: number): {id: string; d: number; pin: boolean} | null {
  let area: {id: string; d: number; inside: boolean} | null = null;
  for (const a of areas) {
    if (isPin(a) || !look?.looks.has(a.id)) continue;
    const mid = ringAt(a, look.things, at);
    const d = Math.hypot(mid.x - p.x, mid.y - p.y);
    const inside = containsPoint(a.outline.map(at), p.x, p.y);
    if (inside || (!area?.inside && d <= Math.min(reach, area?.d ?? reach))) area = {id: a.id, d, inside};
  }
  const pin = pinTapped(areas, look?.things ?? null, at, p, reach);
  if (pin && (!area || pin.d <= area.d)) return {...pin, pin: true};
  return area && {id: area.id, d: area.d, pin: false};
}

// what an area is filled with, {uid}{this} of GardenDefs: a lawn its stripes, one not mowed meadow, a way or an obstacle
// its ground (the one picked for it under a picture). null for none
export function fillOf(a: MapArea, g: GardenThings): Look | null {
  if (a.properties.type === 'mow') {
    const lawn = g.lawns.get(a.id);
    return a.properties.mowable === false ? 'meadow' : lawn !== undefined ? `lawn${lawn}` : null;
  }
  const look = g.looks.get(a.id);
  return look ? (g.grounds.get(a.id) ?? groundOf(look)) : null;
}

// a picture as a small square: its ground, a thing drawn on top, as the area with this seed draws it in that color. drawn
// again only for another one
export const LookSwatch = memo(function LookSwatch({look, size = 44, seed, variant}: {look: Look; size?: number; seed?: string; variant?: string}) {
  const id = 'look' + useId().replace(/[^a-zA-Z0-9]/g, '');
  // a bed as 0.8 m of it, planted as densely as on the map
  const m = PICTURES[look]?.fill ? 40 : undefined;
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      <defs>
        {texture(groundOf(look), id, 40)}
        <clipPath id={id + 'c'}>
          <rect width={40} height={40} rx={7} />
        </clipPath>
      </defs>
      <rect width={40} height={40} rx={7} fill={`url(#${id})`} />
      {isThing(look) && <g clipPath={`url(#${id}c)`}>{drawThing(look, {x: 4, y: 4, w: 32, h: 32}, id + 't', {seed, variant, m})}</g>}
    </svg>
  );
});

// the pictures to pick from (keys, else all), by group, over the page like the map settings. value: the one picked,
// auto: what the area is drawn as without one, null for no auto (a pin)
export function LookPicker({
  value,
  auto,
  keys = PICTURE_KEYS,
  onPick,
  onClose,
}: {
  value?: string;
  auto: Look | null;
  keys?: readonly Look[];
  onPick: (look: Look | undefined) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();
  // drawn: what it's drawn as, auto's the area's own
  const choice = (look: Look | undefined, drawn: Look, label: string) => (
    <button key={look ?? 'auto'} className={[styles.icon, value === look ? styles.iconOn : ''].join(' ')} onClick={() => onPick(look)}>
      <LookSwatch look={drawn} />
      <span>{label}</span>
    </button>
  );
  return createPortal(
    <div className={styles.backdrop} onClick={onClose} onPointerDown={keep} onWheel={keep} onTouchStart={keep}>
      <div className={styles.panel} role="dialog" aria-modal="true" aria-label={tr('Picture on the map')} onClick={keep}>
        <div className={styles.panelHead}>
          <h2>{tr('Picture on the map')}</h2>
          <button className={styles.close} onClick={onClose} aria-label={tr('Close')}>
            ✕
          </button>
        </div>
        <div className={styles.panelBody}>
          {auto !== null && (
            <section className={styles.section}>
              <div className={styles.icons}>{choice(undefined, auto, tr('Auto ({what})', {what: tr(PICTURES[auto].label)}))}</div>
              <p className={styles.dim}>{tr('Auto goes by the name of the area.')}</p>
            </section>
          )}
          {GROUPS.map((g) => {
            const shown = keys.filter((k) => PICTURES[k]?.group === g.key);
            return shown.length ? (
              <section key={g.key} className={styles.section}>
                <h3>{tr(g.label)}</h3>
                <div className={styles.icons}>{shown.map((k) => choice(k, k, tr(PICTURES[k].label)))}</div>
              </section>
            ) : null;
          })}
        </div>
      </div>
      <RemoteStop />
    </div>,
    document.body,
  );
}
