import type {TrackChunks} from '@/hooks/useMowerTrack';
import {distToSegment, placedAt} from '../geometry';
import {swathAfter, swathEnd, swathTail, type BladeCut} from '../mowerBody';

// The lawn cut round the mower: where it drove with the blade on, as a strip as wide as the blade, round at its ends

// wider on each side (m): two lanes less than twice this apart have no grass left between them, the position isn't exact
// enough to tell
const CLOSED = 0.025;

type P = {x: number; y: number};

// the square round each piece: only the last one of a trail grows, as a new piece each time
const squares = new WeakMap<readonly P[], [left: number, right: number, low: number, high: number]>();
function squareOf(piece: readonly P[]) {
  let square = squares.get(piece);
  if (!square) {
    square = [Infinity, -Infinity, Infinity, -Infinity];
    for (const {x, y} of piece) square = [Math.min(square[0], x), Math.max(square[1], x), Math.min(square[2], y), Math.max(square[3], y)];
    squares.set(piece, square);
  }
  return square;
}

// the stretches driven with the blade on that come within reach of a point
export function stretchesNear(trail: TrackChunks, at: P, reach: number): P[][] {
  const out: P[][] = [];
  let open: P[] | null = null;
  for (const piece of trail) {
    const [left, right, low, high] = squareOf(piece);
    if (at.x < left - reach || at.x > right + reach || at.y < low - reach || at.y > high + reach) {
      open = null;
      continue;
    }
    for (let i = 1; i < piece.length; i++) {
      const [a, b] = [piece[i - 1], piece[i]];
      if (!(a.b ?? true) || !(b.b ?? true) || distToSegment(at, a, b) > reach) open = null;
      else if (open) open.push(b);
      else out.push((open = [a, b]));
    }
  }
  return out;
}

// their strips as triangles, three numbers a corner: where it is on the lawn (m) and how light it's cut that way (0..1),
// the way there against the way back. null without any. before: which of the two was the light one last (rad)
export function mownBand(stretches: P[][], cut: BladeCut, before = 0): {band: Float32Array | null; main: number} {
  const lines = stretches.flatMap((points) => {
    const {strip, state} = swathAfter(points, cut, null);
    const all = [...strip, ...(state ? swathTail(state, cut).slice(strip.length ? 1 : 0) : [])];
    return all.length > 1 ? [all] : [];
  });
  // the way most of it goes, there or back
  let [c, s] = [0, 0];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [dx, dy] = [line[i].x - line[i - 1].x, line[i].y - line[i - 1].y];
      const long = Math.hypot(dx, dy) || 1;
      c += (dx * dx - dy * dy) / long;
      s += (2 * dx * dy) / long;
    }
  }
  const axis = Math.atan2(s, c) / 2;
  const main = Math.cos(axis - before) < 0 ? axis + Math.PI : axis;
  const half = cut.blade / 2 + CLOSED;
  const lightOf = (a: P, b: P) => 0.5 + 0.5 * Math.cos(Math.atan2(b.y - a.y, b.x - a.x) - main);
  const out: number[] = [];
  const round = (from: P, end: P, light: number) => {
    const rim = swathEnd(from, end, half);
    for (let i = 1; i < rim.length; i++) for (const q of [end, rim[i - 1], rim[i]]) out.push(q.x, q.y, light);
  };
  for (const line of lines) {
    const [first, second, before, end] = [line[0], line[1], line[line.length - 2], line[line.length - 1]];
    round(second, first, lightOf(first, second));
    let last: number[][] | null = null;
    line.forEach((p, i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const way = Math.atan2(b.y - a.y, b.x - a.x);
      const light = lightOf(a, b);
      const beside = placedAt(p.x, p.y, way);
      const sides = [half, -half].map((left) => {
        const q = beside(0, left);
        return [q.x, q.y, light];
      });
      if (last) out.push(...last[0], ...last[1], ...sides[0], ...sides[0], ...last[1], ...sides[1]);
      last = sides;
    });
    round(before, end, lightOf(before, end));
  }
  return out.length ? {band: new Float32Array(out), main} : {band: null, main: before};
}

// the same from one time to the next: the light ones stay the light ones
export function steadyBand() {
  let main = 0;
  return (stretches: P[][], cut: BladeCut) => {
    const next = mownBand(stretches, cut, main);
    main = next.main;
    return next.band;
  };
}
