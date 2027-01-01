import type {Point} from '@/hooks/useMowerMap';

export const isPoint = (p?: Point | null): p is Point => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

// points around something that faces a way, each m ahead and m left of its middle
export type Outline = [number, number][];

// a contour around the mower as points of the map, for the mower at x, y facing heading (rad, ccw)
export function outlineAt(o: Outline, x: number, y: number, heading: number): Point[] {
  const at = placedAt(x, y, heading);
  return o.map(([ahead, left]) => at(ahead, left));
}

// a point ahead and left of the mower at x, y facing heading (rad, ccw) as a point of the map
export const placedAt = (x: number, y: number, heading: number) => {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return (ahead: number, left: number) => ({x: x + c * ahead - s * left, y: y + s * ahead + c * left});
};

// the middle of its points
export const middleOf = (o: readonly Point[]): Point => ({x: o.reduce((s, p) => s + p.x, 0) / o.length, y: o.reduce((s, p) => s + p.y, 0) / o.length});

// a point in the outline to put a mark on: its middle, for a bent one with that outside the middle of its widest part level
// with it
export function markIn(o: readonly Point[]): Point {
  const mid = middleOf(o);
  if (containsPoint(o, mid.x, mid.y)) return mid;
  const xs = o
    .flatMap((a, i) => {
      const b = o[(i + 1) % o.length];
      return a.y > mid.y !== b.y > mid.y ? [a.x + ((mid.y - a.y) / (b.y - a.y)) * (b.x - a.x)] : [];
    })
    .sort((a, b) => a - b);
  let [x, widest] = [mid.x, 0];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > widest) [x, widest] = [(xs[i] + xs[i + 1]) / 2, xs[i + 1] - xs[i]];
  return {x, y: mid.y};
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function polygonArea(o: Point[]): number {
  let sum = 0;
  for (let i = 0; i < o.length; i++) {
    const a = o[i];
    const b = o[(i + 1) % o.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum / 2);
}

export function containsPoint(o: readonly Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    if (o[i].y > y !== o[j].y > y && x < ((o[j].x - o[i].x) * (y - o[i].y)) / (o[j].y - o[i].y) + o[i].x) {
      inside = !inside;
    }
  }
  return inside;
}

// how much of outline a lies inside outline b, by its points (0..1)
export function shareInside(a: Point[], b: Point[]): number {
  if (!a.length) return 0;
  return a.filter((p) => containsPoint(b, p.x, p.y)).length / a.length;
}

// recording an outline: the mower went round and is back where the line started, so it can be closed. it has to
// have been away (at least away m from the start, length m driven) and be within near m of the start now
export function backAtStart(line: Point[], at: Point, near = 0.35, away = 1, length = 2.5): boolean {
  if (line.length < 3) return false;
  const start = line[0];
  const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  if (dist(at, start) > near) return false;
  let driven = 0;
  let far = 0;
  for (let i = 1; i < line.length; i++) {
    driven += dist(line[i - 1], line[i]);
    far = Math.max(far, dist(line[i], start));
  }
  return driven >= length && far >= away;
}

// the smallest convex ring around the points, counter-clockwise
export function convexHull(points: Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
