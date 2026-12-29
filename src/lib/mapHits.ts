import type {Point} from '@/hooks/useMowerMap';
import {containsPoint, distToSegment} from './geometry';
import type {ThingKey} from './mapThings';

// What of the map lies where it's tapped, by what's drawn on it.

// where a thing is on the map (m): its points (r: how far one reaches), its lines, or as an area its outlines, discs and
// lines that wide to both sides
export interface Drawn {
  key: ThingKey;
  points?: readonly (Point & {r?: number})[];
  lines?: readonly (readonly Point[])[];
  outlines?: readonly (readonly Point[])[];
  discs?: readonly (Point & {r: number})[];
  strips?: {lines: readonly (readonly Point[])[]; wide: number};
}

const MOST = 5;

export const closed = (outline: readonly Point[]): readonly Point[] => (outline.length ? [...outline, outline[0]] : outline);

const away = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);
function awayFromLine(p: Point, line: readonly Point[]): number {
  let least = line.length === 1 ? away(p, line[0]) : Infinity;
  for (let i = 1; i < line.length; i++) least = Math.min(least, distToSegment(p, line[i - 1], line[i]));
  return least;
}
const nearest = <T>(list: readonly T[] | undefined, d: (x: T) => number) => (list ?? []).reduce((least, x) => Math.min(least, d(x)), Infinity);

// in the area, or beside one too small for a finger
function inOutline(p: Point, reach: number, o: readonly Point[]): boolean {
  if (containsPoint(o as Point[], p.x, p.y)) return true;
  const size = (axis: 'x' | 'y') => Math.max(...o.map((q) => q[axis])) - Math.min(...o.map((q) => q[axis]));
  return o.length > 0 && Math.max(size('x'), size('y')) < 2 * reach && awayFromLine(p, closed(o)) <= reach;
}

// The things within reach (m) of a point: points and signs first, then lines, each the nearest first, then areas as
// they're given, the upper ones first. The uppermost area is always one of them
export function thingsAt(p: Point, reach: number, drawn: readonly Drawn[]): ThingKey[] {
  const near = (of: (d: Drawn) => number) =>
    drawn
      .map((d) => ({key: d.key, d: of(d)}))
      .filter((h) => h.d <= reach)
      .sort((a, b) => a.d - b.d)
      .map((h) => h.key);
  const points = near((d) => nearest(d.points, (q) => Math.max(0, away(p, q) - (q.r ?? 0))));
  const lines = near((d) => nearest(d.lines, (l) => awayFromLine(p, l)));
  const areas = drawn
    .filter(
      (d) =>
        d.outlines?.some((o) => inOutline(p, reach, o)) ||
        d.discs?.some((q) => away(p, q) <= q.r) ||
        (d.strips && nearest(d.strips.lines, (l) => awayFromLine(p, l)) <= d.strips.wide),
    )
    .map((d) => d.key);
  const above = [...new Set([...points, ...lines])];
  const under = [...new Set(areas)].filter((k) => !above.includes(k));
  return [...above.slice(0, MOST - Math.min(1, under.length)), ...under].slice(0, MOST);
}
