import type {Point} from '@/hooks/useMowerMap';
import type {TrackChunks} from '@/hooks/useMowerTrack';
import {edgeAt, offWay} from './stripes';
import {LINE, type Stripes} from './world';

// The lines on the realistic map: with every drive as bright as the next they'd be a tangle. The lanes and the passes along
// the edge are clear, turns and drives across faint, of the plan what comes next stands out

type Line = Point[];
export interface Drawn {
  lanes: Line[];
  turns: Line[];
  // driven without the blades
  off: Line[];
}
export interface Lawn {
  edges: readonly Point[][];
  stripes: (p: Point) => Stripes | null;
}

// how far along to both sides a point's way is looked at, and how far around the most of them counts (m)
const LOOK = 0.25;
const AROUND = 0.35;
// the trail has only the ends of what's straight: looked at this often (m)
const EVERY = 0.1;
const STRAIGHT = 0.95;
const BENT = 0.86;

// for each point: is it on a lane or on a pass along the edge
function lanesOf(line: readonly (Point & {b?: boolean})[], {edges, stripes}: Lawn): boolean[] {
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
  // how far from the edge each point is, told when it's asked for
  const dists: number[] = [];
  const dist = (k: number) => (dists[k] ??= edgeAt(line[k], edges).dist);
  const lane = line.map((p, i) => {
    let [a, b] = [i, i];
    while (a > 0 && at[i] - at[a] < LOOK) a--;
    while (b < line.length - 1 && at[b] - at[i] < LOOK) b++;
    const s = stripes(p);
    const [dx, dy, driven] = [line[b].x - line[a].x, line[b].y - line[a].y, at[b] - at[a]];
    const chord = Math.hypot(dx, dy);
    if (!s || !driven || chord < BENT * driven) return false;
    const way = Math.atan2(dy, dx);
    if (chord > STRAIGHT * driven && offWay(way, s.angle) < 0.14) return true;
    // (round a corner too: it keeps its distance)
    return dist(i) < s.roundsAt + s.rounds * s.lane && Math.abs(dist(b) - dist(a)) < 0.16 * chord;
  });
  return lane.map((_, i) => {
    let [yes, all] = [0, 0];
    for (const step of [-1, 1]) for (let k = step < 0 ? i : i + 1; k >= 0 && k < line.length && Math.abs(at[k] - at[i]) < AROUND; k += step) {
      all++;
      if (lane[k]) yes++;
    }
    return yes * 2 >= all;
  });
}

type Trail = TrackChunks[number];
// the line with points in between where its own are far apart, each as the one before it
function evenly(line: Trail): Trail[number][] {
  return line.flatMap((a, i) => {
    const b = line[i + 1];
    const n = b ? Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / EVERY) : 1;
    return [a, ...Array.from({length: Math.max(0, n - 1)}, (_, k) => ({...a, x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n}))];
  });
}

type Kind = keyof Drawn;
interface Told {
  points: Trail[number][];
  kind: Kind[];
}
// looked at in parts of so many points, with some more to both sides: of a piece that grows only the end is told apart
// again. known by the last point looked at
const PART = 8;
const BESIDE = 6;
const parts = new WeakMap<object, {lawn: Lawn; from: object; told: Told}>();
function toldOf(piece: Trail, at: number, lawn: Lawn): Told {
  const from = piece[at];
  const to = piece[Math.min(at + PART, piece.length - 1)];
  const seen = piece.slice(Math.max(0, at - BESIDE), at + PART + BESIDE + 1);
  const last = seen[seen.length - 1];
  const known = parts.get(last);
  if (known?.lawn === lawn && known.from === from) return known.told;
  const all = evenly(seen);
  const lanes = lanesOf(all, lawn);
  const [a, b] = [all.indexOf(from), all.indexOf(to) + 1];
  const told = {points: all.slice(a, b), kind: all.slice(a, b).map((p, i): Kind => (p.b === false ? 'off' : lanes[a + i] ? 'lanes' : 'turns'))};
  parts.set(last, {lawn, from, told});
  return told;
}

const kept = new WeakMap<object, {lawn: Lawn; drawn: Drawn}>();
// a piece of the trail in its kinds of line. a piece that's done is worked out once
export function drawnOf(piece: Trail, lawn: Lawn): Drawn {
  const known = kept.get(piece);
  if (known?.lawn === lawn) return known.drawn;
  const points: Trail[number][] = [];
  const kind: Kind[] = [];
  for (let from = 0; from < piece.length - (from && 1); from += PART) {
    const told = toldOf(piece, from, lawn);
    // (each begins with the last point of the one before)
    points.splice(-1, 1, ...told.points);
    kind.splice(-1, 1, ...told.kind);
  }
  const own = new Set<object>(piece);
  const drawn: Drawn = {lanes: [], turns: [], off: []};
  for (let from = 0, i = 1; i <= points.length; i++) {
    if (i < points.length && kind[i] === kind[from]) continue;
    // with the next point, so they join up
    const line = points.slice(from, i + 1).filter((p, k, all) => !k || k === all.length - 1 || own.has(p));
    if (line.length > 1) drawn[kind[from]].push(line);
    from = i;
  }
  kept.set(piece, {lawn, drawn});
  return drawn;
}

// a line cut off after so many meters: the part before, the part after
export function cutAt(line: readonly Point[], far: number): [Line, Line] {
  for (let i = 1, left = far; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long > left) {
      const at = {x: a.x + ((b.x - a.x) * left) / long, y: a.y + ((b.y - a.y) * left) / long};
      return [[...line.slice(0, i), at], [at, ...line.slice(i)]];
    }
    left -= long;
  }
  return [[...line], []];
}
// a line in pieces with these many meters each, without what's left
export function pieces(line: readonly Point[], long: readonly number[]): Line[] {
  let rest: readonly Point[] = line;
  return long.map((far) => {
    const [piece, after] = cutAt(rest, far);
    rest = after;
    return piece;
  }).filter((p) => p.length > 1);
}
// the end of the trail as one line from the mower back
export function lately(trail: TrackChunks, far: number): Line {
  const back = trail.slice(-2).flatMap((piece, i) => (i ? piece.slice(1) : piece)).reverse();
  return back.length > 1 ? cutAt(back, far)[0] : [];
}

// where the lawn is cut, in squares of this size (m)
const SQUARE = 0.1;
const key = (x: number, y: number) => Math.round(x / SQUARE) * 100003 + Math.round(y / SQUARE);
export type Squares = Pick<ReadonlySet<number>, 'has'>;
// lines: as lib/realmap/cut has them, the ones grown tall again don't count
export function cutSquares(lines: Float32Array, blade: number): Squares {
  const out = new Set<number>();
  const r = Math.max(0, blade / 2 - SQUARE / 4);
  for (let i = 0; i < lines.length; i += LINE) {
    const [ax, ay, bx, by, fresh] = lines.subarray(i, i + LINE);
    if (fresh < 0.5) continue;
    const long = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = long ? [(-(by - ay) / long) * r, ((bx - ax) / long) * r] : [0, 0];
    const n = Math.ceil(long / SQUARE) || 1;
    for (let k = 0; k <= n; k++) {
      const [x, y] = [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n];
      out.add(key(x, y)).add(key(x + nx, y + ny)).add(key(x - nx, y - ny));
    }
  }
  return out;
}
// the parts of a line over grass that's still tall
export function uncut(line: readonly Point[], cut: Squares): Line[] {
  const out: Line[] = [];
  let on: Line = [];
  const done = () => {
    if (on.length > 1) out.push(on);
    on = [];
  };
  line.forEach((b, i) => {
    const a = line[i - 1] ?? b;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (2 * SQUARE)));
    for (let k = i ? 1 : n; k <= n; k++) {
      const p = {x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n};
      if (cut.has(key(p.x, p.y))) done();
      // (only the line's own points and where it begins, not one every step)
      else if (k === n || !on.length) on.push(p);
      else if (cut.has(key(a.x + ((b.x - a.x) * (k + 1)) / n, a.y + ((b.y - a.y) * (k + 1)) / n))) on.push(p);
    }
  });
  done();
  return out;
}
