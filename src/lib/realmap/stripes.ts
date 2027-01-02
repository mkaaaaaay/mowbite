import type {GardenThings} from '@/components/gardenLook';
import type {MapArea, Point} from '@/hooks/useMowerMap';
import type {PastJob} from '@/hooks/useMowHistory';
import {containsPoint} from '@/lib/geometry';
import {joinedOutlines, standing} from '@/lib/mowerBody';
import {nearestEdge} from '@/lib/mowDirection';
import {length} from '@/lib/planProgress';
import {simplifyLine} from '@/lib/plannerGeometry';
import type {Stripes} from './world';

// The stripes a lawn is mown in, out of the lines the mower drives on it: the plan's or a track's. They only decide how the
// cut lawn looks, where it's cut is the track's matter

type Line = readonly Point[];

// what the outline passes go along: the lawns' edges, those that touch as one, and round the obstacles
export const edgesOf = (areas: readonly MapArea[]): Point[][] => [
  ...joinedOutlines(areas.filter((a) => a.properties.type === 'mow' && a.outline.length > 2).map((a) => a.outline)),
  ...areas.filter((a) => a.properties.type !== 'mow' && a.outline.length > 2 && standing(a)).map((a) => a.outline),
];
export function edgeAt(p: Point, edges: readonly Point[][]) {
  let best = {dist: Infinity, dir: 0};
  for (const o of edges) {
    const e = nearestEdge(p, o);
    if (e.dist < best.dist) best = e;
  }
  return best;
}

// lines are looked at this often along them (m), more seldom when there are more of them than that
const EVERY = 0.3;
const MOST = 1500;
// this many blades from the edge there are lanes, no passes along it (nearer it on a small lawn)
const INSIDE = [5, 2.5];
// what has to be there to tell (m)
const ENOUGH = 6;
// lanes this near the usual way count, and passes this near the edge's (rad)
const LANE_NEAR = 0.07;
const ALONG = 0.2;
// how far apart lanes are, in blades
const APART = [0.6, 1.02];
const USUAL_APART = 0.9;
const PASSES = 6;

// how far a way is off another, both ways are the same (rad)
export const offWay = (a: number, b: number) => Math.abs(Math.asin(Math.sin(a - b)));

// where values repeat each step: how far on, and how well they do (0..1)
function phaseOf(values: readonly {v: number; long: number}[], step: number) {
  let [c, s, all] = [0, 0, 0];
  for (const {v, long} of values) {
    const a = (2 * Math.PI * v) / step;
    c += Math.cos(a) * long;
    s += Math.sin(a) * long;
    all += long;
  }
  const at = (Math.atan2(s, c) / (2 * Math.PI)) * step;
  return {at: (at + step) % step, sure: all ? Math.hypot(c, s) / all : 0};
}

interface Bit extends Point {
  way: number;
  long: number;
  dist: number;
  dir: number;
}

// null where the lines don't tell. passes: how many are set, for when they don't show
export function stripesFrom(lines: readonly Line[], edges: readonly Point[][], blade: number, passes: number): Stripes | null {
  const straight = lines.flatMap((line) => {
    const s = simplifyLine([...line], 0.015);
    return s.slice(1).map((b, i) => ({a: s[i], b, long: Math.hypot(b.x - s[i].x, b.y - s[i].y)}));
  });
  const long = straight.reduce((sum, s) => sum + s.long, 0);
  const every = Math.max(EVERY, long / MOST);
  const bits: Bit[] = [];
  for (const {a, b, long} of straight) {
    if (long < 0.05) continue;
    const n = Math.max(1, Math.round(long / every));
    const way = Math.atan2(b.y - a.y, b.x - a.x);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const p = {x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f};
      bits.push({...p, way, long: long / n, ...edgeAt(p, edges)});
    }
  }
  const sum = (all: readonly Bit[]) => all.reduce((s, b) => s + b.long, 0);
  const inside = INSIDE.map((far) => bits.filter((b) => b.dist > far * blade)).find((all) => sum(all) > ENOUGH);
  if (!inside) return null;

  // the way most of it goes
  const ways = new Array<number>(180).fill(0);
  const degree = (way: number) => ((Math.floor((way * 180) / Math.PI) % 180) + 180) % 180;
  for (const b of inside) ways[degree(b.way)] += b.long;
  const near = ways.map((v, i) => ways[(i + 179) % 180] + v + ways[(i + 1) % 180]);
  const most = ((near.indexOf(Math.max(...near)) + 0.5) * Math.PI) / 180;
  const lanes = inside.filter((b) => offWay(b.way, most) < LANE_NEAR);
  if (sum(lanes) < ENOUGH) return null;
  const angle = most + lanes.reduce((s, b) => s + Math.asin(Math.sin(b.way - most)) * Math.sign(Math.cos(b.way - most)) * b.long, 0) / sum(lanes);

  // how far apart, and where they lie
  const across = lanes.map((b) => ({v: -Math.sin(angle) * b.x + Math.cos(angle) * b.y, long: b.long}));
  const [low, high] = across.reduce(([l, h], {v}) => [Math.min(l, v), Math.max(h, v)], [Infinity, -Infinity]);
  const fine = blade ** 2 / Math.max(high - low, blade) / 8;
  let best = {step: blade * USUAL_APART, ...phaseOf(across, blade * USUAL_APART)};
  if (high - low > 3 * blade) {
    for (let step = blade * APART[0]; step <= blade * APART[1]; step += Math.max(fine, blade / 400)) {
      const p = phaseOf(across, step);
      if (p.sure > best.sure + 0.02) best = {step, ...p};
    }
  }

  // the passes along the edge: as many as go most of the way round
  const {step: lane} = best;
  const along = bits.filter((b) => b.dist < (PASSES + 1) * lane && offWay(b.way, b.dir) < ALONG).map((b) => ({v: b.dist, long: b.long}));
  const first = phaseOf(along.filter((b) => b.v < 3 * lane), lane);
  const roundsAt = first.sure > 0.3 ? first.at : lane / 2;
  const round = edges.reduce((s, o) => s + length([...o, o[0]]), 0);
  let rounds = 0;
  while (rounds < PASSES && along.reduce((s, {v, long}) => s + (Math.abs(v - roundsAt - rounds * lane) < lane / 2 ? long : 0), 0) > round * 0.4) rounds++;
  return {lane, angle, at: best.at, rounds: rounds || passes, roundsAt};
}

const rounded = (s: Stripes): Stripes => ({
  ...s,
  lane: Math.round(s.lane * 1000) / 1000,
  angle: Math.round(s.angle * 200) / 200,
  at: Math.round(s.at * 100) / 100,
  roundsAt: Math.round(s.roundsAt * 100) / 100,
});
// a line driven on this area, by its middle point
const liesIn = (outline: Point[]) => (l: Point[]) => l.length > 1 && containsPoint(outline, l[l.length >> 1].x, l[l.length >> 1].y);
const bladeLines = (job: PastJob): Point[][] => job.segments.filter((s) => s.attributes.blades).map((s) => s.points.map(([x, y]) => ({x, y})));

// every lawn's stripes by its id: as the plan goes, else as the mower drove, this time or the last, else the area's angle.
// passes: how many are set
export function stripesOf(areas: readonly MapArea[], {edges, look, plan, driven, jobs, blade, passes}: {
  edges: readonly Point[][];
  look: GardenThings | undefined;
  plan?: {areaId?: string; lines: Point[][]} | null;
  driven?: Point[][];
  jobs: readonly PastJob[] | null | undefined;
  blade: number;
  passes: number;
}): Record<string, Stripes> {
  const out: Record<string, Stripes> = {};
  for (const area of areas) {
    if (area.properties.type !== 'mow') continue;
    const set = area.properties.outline_count ?? passes;
    const of = (lines: Point[][]) => (lines.length ? stripesFrom(lines, edges, blade, set) : null);
    let s = plan?.areaId === area.id ? of(plan.lines) : null;
    s ??= of((driven ?? []).filter(liesIn(area.outline)));
    for (const job of [...(jobs ?? [])].sort((a, b) => b.timestamp - a.timestamp)) s ??= of(bladeLines(job).filter(liesIn(area.outline)));
    const lane = blade * USUAL_APART;
    out[area.id] = rounded(s ?? {lane, angle: look?.angles[look.lawns.get(area.id) ?? 0] ?? 0, at: 0, rounds: set, roundsAt: lane / 2});
  }
  return out;
}
