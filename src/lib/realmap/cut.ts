import type {Point} from '@/hooks/useMowerMap';
import type {TrackChunks} from '@/hooks/useMowerTrack';
import type {PastJob} from '@/hooks/useMowHistory';
import {swathLine, type BladeCut} from '@/lib/mowerBody';
import {simplifyLine} from '@/lib/plannerGeometry';
import {LINE, lineBox, type Box} from './world';

// Where the lawn is cut, for the realistic map: the middle of the strips the blade cut as lines, each with how fresh the cut
// is. The strips are as wide as the blade, only the wobble of the position is taken out of them

// how far along the track to both sides a point is evened out (m), not past a corner sharper than this (cos)
const EVEN = [0.07, 0.14];
const CORNER = 0.35;
// how close to the strip its line stays (m)
const WITHIN = 0.006;

// the wobble taken out of a line, its corners stay
export function evened(line: readonly Point[]): Point[] {
  const corner = line.map((p, i) => {
    if (!i || i === line.length - 1) return true;
    const [a, b] = [line[i - 1], line[i + 1]];
    const [ux, uy, vx, vy] = [p.x - a.x, p.y - a.y, b.x - p.x, b.y - p.y];
    return ux * vx + uy * vy < CORNER * Math.hypot(ux, uy) * Math.hypot(vx, vy);
  });
  // the point so far along the line from i, the way step goes, no further than the next corner
  const along = (i: number, step: 1 | -1, far: number): Point => {
    let left = far;
    for (let k = i; ; k += step) {
      if (k !== i && corner[k]) return line[k];
      const [a, b] = [line[k], line[k + step]];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long >= left) return {x: a.x + ((b.x - a.x) * left) / long, y: a.y + ((b.y - a.y) * left) / long};
      left -= long;
    }
  };
  return line.map((p, i) => {
    if (corner[i]) return p;
    const near = EVEN.flatMap((far, k) => [-1, 1].map((step) => ({q: along(i, step as 1 | -1, far), w: k ? 0.15 : 0.5})));
    const all = 1 + near.reduce((sum, {w}) => sum + w, 0);
    // as far to one side as to the other, the line doesn't creep along itself
    return {x: (p.x + near.reduce((sum, {q, w}) => sum + q.x * w, 0)) / all, y: (p.y + near.reduce((sum, {q, w}) => sum + q.y * w, 0)) / all};
  });
}

function linesOf(points: readonly Point[], cut: BladeCut, fresh: number, out: number[]) {
  if (points.length < 2) return;
  const all = simplifyLine(swathLine(evened(points), cut), WITHIN);
  for (let i = 1; i < all.length; i++) out.push(all[i - 1].x, all[i - 1].y, all[i].x, all[i].y, fresh);
}

const kept = new WeakMap<readonly Point[], {key: string; lines: number[]}>();
const keyOf = (cut: BladeCut) => `${cut.blade},${cut.bladeAhead},${cut.bladeOffset}`;

// the live trail, where the blade was on. pieces of it that are done are worked out once
export function trailCut(trail: TrackChunks, cut: BladeCut): Float32Array {
  const key = keyOf(cut);
  const all = trail.map((piece) => {
    const known = kept.get(piece);
    if (known?.key === key) return known.lines;
    const lines: number[] = [];
    let from = 0;
    for (let i = 0; i <= piece.length; i++) {
      if (i < piece.length && (piece[i].b ?? true)) continue;
      linesOf(piece.slice(from, i), cut, 1, lines);
      from = i + 1;
    }
    kept.set(piece, {key, lines});
    return lines;
  });
  return new Float32Array(all.flat());
}

// a run mown before
export type Mown = Pick<PastJob, 'segments'> & {fresh: number};
export function runsCut(runs: readonly Mown[], cut: BladeCut): Float32Array {
  const lines: number[] = [];
  for (const {segments, fresh} of runs)
    for (const s of segments) if (s.attributes.blades) linesOf(s.points.map(([x, y]) => ({x, y})), cut, fresh, lines);
  return new Float32Array(lines);
}

// the lines two of them don't share, null when there are none: a trail that grew only at its end
export function changed(before: Float32Array, after: Float32Array): Float32Array[] | null {
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  if (same === before.length && same === after.length) return null;
  const from = same - (same % LINE);
  return [before.subarray(from), after.subarray(from)];
}

// the box round the part of line i that lies in another box, null when it goes past it
export function boxWithin(lines: Float32Array, i: number, [left, low, right, high]: Box): Box | null {
  const [ax, ay, bx, by] = lines.subarray(i, i + 4);
  let [from, to] = [0, 1];
  for (const [a, d, least, most] of [[ax, bx - ax, left, right], [ay, by - ay, low, high]]) {
    if (!d) {
      if (a < least || a > most) return null;
      continue;
    }
    const [p, q] = [(least - a) / d, (most - a) / d];
    from = Math.max(from, Math.min(p, q));
    to = Math.min(to, Math.max(p, q));
  }
  if (from > to) return null;
  return lineBox([ax + (bx - ax) * from, ay + (by - ay) * from, ax + (bx - ax) * to, ay + (by - ay) * to], 0);
}
