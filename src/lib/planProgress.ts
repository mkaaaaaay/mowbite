import type {Point} from '@/hooks/useMowerMap';
import {jobOver, type MowerEvent} from './events';
import {shift} from './history';
import {isDemo, mowerKey} from './mowers';
import type {PlanPiece} from './mowPlan';

// The mower's plan for an area (mowing.plan) split at where it is: the robot state has the path it's on and the
// index of the pose in that path (current_path, current_path_index). The plan comes simplified, pose_index says which
// pose of the full path each point was.

export interface PlanPath {
  outline: boolean;
  points: Point[];
  index?: number[]; // pose index per point, rising. without it there's no telling how far the mower got
  // what the stretches of the path are (the MowBite Planner tells): an outline pass, a lane, a turn between lanes or
  // a drive between the parts, start and end are pose indices
  segments?: PlanSegment[];
}

export type SegmentType = 'perimeter' | 'lane' | 'turn' | 'transit';
export interface PlanSegment {
  type: SegmentType;
  start: number;
  end: number;
  // one of the moves at the end over what the plan leaves unmowed (mop_up)
  mopUp?: true;
}

const between = (a: Point, b: Point, t: number): Point => ({x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y)});

// a path's points cut into pieces by what they are, from its segments and pose_index. The points come simplified, a
// turn's last one can be followed by the far end of the lane: where a segment starts between two points the line is cut
// there. Stretches of a kind in a row are one piece, and the point where a piece ends starts the next so the line goes
// on. Without segments the whole path is one piece: perimeter for an outline pass, lane otherwise
export function planPieces(p: PlanPath): PlanPiece[] {
  if (!p.points.length) return [];
  if (!p.segments?.length || !p.index || p.index.length !== p.points.length) return [{type: p.outline ? 'perimeter' : 'lane', points: p.points}];
  const segs = [...p.segments].sort((a, b) => a.start - b.start);
  const pieceOf = ({type, mopUp}: PlanSegment, points: Point[]): PlanPiece => ({type, ...(mopUp && {mopUp}), points});
  const out: PlanPiece[] = [];
  const add = (s: PlanSegment, from: Point, to: Point) => {
    const last = out[out.length - 1];
    if (last && last.type === s.type && last.mopUp === s.mopUp) last.points.push(to);
    else out.push(pieceOf(s, [from, to]));
  };
  // the segment the poses are in by now
  let k = 0;
  for (let i = 1; i < p.points.length; i++) {
    const [a, b] = [p.points[i - 1], p.points[i]];
    const [first, end] = [p.index[i - 1], p.index[i]];
    let from = a;
    for (; k + 1 < segs.length && segs[k + 1].start < end; k++) {
      const {start} = segs[k + 1];
      if (start <= first) continue;
      const cut = between(a, b, (start - first) / (end - first));
      add(segs[k], from, cut);
      from = cut;
    }
    add(segs[k], from, b);
  }
  return out.length ? out : [pieceOf(segs[0], p.points)];
}

export interface PlanProgress {
  done: Point[][];
  todo: Point[][];
  doneLength: number; // m
  todoLength: number;
  unmowedLength: number; // of todoLength, what the mower leaves out for good in this job
  fraction: number; // of the length
}

export const length = (pts: Point[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

// pieces of the plan the mower left out (robot state left_out) and the one it mows again now (retry): they count as
// not mowed, a retry piece from the pose it got to
export interface LeftOutPiece {
  path: number;
  first: number;
  last: number;
  retry?: boolean; // false: it stays unmowed in this job, else it's mowed at the end
}
export interface RetryPiece extends LeftOutPiece {
  index: number;
}

// the point of the path at a pose, between the two points whose poses it lies between
function pointAt(p: PlanPath, pose: number): Point {
  const index = p.index!;
  let k = 0;
  while (k + 1 < index.length && index[k + 1] <= pose) k++;
  const a = p.points[k];
  const b = p.points[k + 1];
  if (!b || index[k + 1] <= index[k]) return a;
  const t = Math.min(1, Math.max(0, (pose - index[k]) / (index[k + 1] - index[k])));
  return between(a, b, t);
}

// the stretch of a path from one pose to another
function stretch(p: PlanPath, from: number, to: number): Point[] {
  const index = p.index!;
  const inside = p.points.filter((_, i) => index[i] > from && index[i] < to);
  return [pointAt(p, from), ...inside, pointAt(p, to)];
}

// a path with pieces left out: what lies before `reached` and outside the pieces is done, the rest is still to do
function splitLeftOut(p: PlanPath, reached: number, out: [number, number][], done: Point[][], todo: Point[][]) {
  const index = p.index!;
  const lo = index[0];
  const hi = index[index.length - 1];
  const cuts = [...new Set([lo, hi, reached, ...out.flat()].filter((v) => v >= lo && v <= hi))].sort((a, b) => a - b);
  let run: {isDone: boolean; points: Point[]} | null = null;
  const end = () => run && (run.isDone ? done : todo).push(run.points);
  for (let i = 1; i < cuts.length; i++) {
    const mid = (cuts[i - 1] + cuts[i]) / 2;
    const isDone = mid <= reached && !out.some(([a, b]) => mid >= a && mid <= b);
    const pts = stretch(p, cuts[i - 1], cuts[i]);
    if (run && run.isDone === isDone) run.points.push(...pts.slice(1));
    else {
      end();
      run = {isDone, points: pts};
    }
  }
  end();
}

export function splitPlan(paths: PlanPath[], path: number, pose: number, leftOut: LeftOutPiece[] = [], retry?: RetryPiece | null): PlanProgress | null {
  if (paths.some((p) => !p.index)) return null;
  const done: Point[][] = [];
  const todo: Point[][] = [];
  paths.forEach((p, i) => {
    // the part of a piece mowed again so far counts as done
    const out = leftOut
      .filter((l) => l.path === i)
      .map((l): [number, number] => [retry && retry.path === i && retry.first === l.first && retry.last === l.last ? retry.index : l.first, l.last])
      .filter(([a, b]) => b > a);
    if (out.length) return splitLeftOut(p, i < path ? Infinity : i > path ? -Infinity : pose, out, done, todo);
    if (i < path) done.push(p.points);
    else if (i > path) todo.push(p.points);
    else {
      // the point between the two poses it's between
      const index = p.index!;
      let k = 0;
      while (k + 1 < index.length && index[k + 1] <= pose) k++;
      const at = pointAt(p, pose);
      done.push([...p.points.slice(0, k + 1), at]);
      todo.push([at, ...p.points.slice(k + 1)]);
    }
  });
  const doneLength = done.reduce((s, p) => s + length(p), 0);
  const todoLength = todo.reduce((s, p) => s + length(p), 0);
  const unmowedLength = leftOut
    .filter((l) => l.retry === false && paths[l.path])
    .reduce((s, l) => s + length(stretch(paths[l.path], l.first, l.last)), 0);
  const all = doneLength + todoLength;
  return {done, todo, doneLength, todoLength, unmowedLength, fraction: all > 0 ? doneLength / all : 0};
}

// the events of the job going on: the day's own and, going on from days before (past midnight, or again after a
// break), theirs in front. running: the job the mower says it's on, only its events then (the day's list is behind
// for a moment when a job has just started); not known, the newest job of the day's list
export function withDaysBefore(before: MowerEvent[], today: MowerEvent[], running?: string | null): MowerEvent[] {
  const job = running || today.filter((e) => e.job_id).pop()?.job_id;
  const ids = new Set(today.map((e) => e.id));
  const earlier = job ? before.filter((e) => e.job_id === job && !ids.has(e.id)) : [];
  const all = earlier.length ? [...earlier, ...today] : today;
  return running ? all.filter((e) => e.job_id === running) : all;
}

// the days before today a job going on can have events on, in time order: back to the one a job last ended on (days
// without any in between, e.g. rain), a week at most
const JOB_DAYS = 7;
export async function jobDays(today: string, load: (day: string) => Promise<MowerEvent[]>): Promise<MowerEvent[]> {
  const days: MowerEvent[][] = [];
  for (let back = 1; back <= JOB_DAYS && !days[0]?.some(jobOver); back++) days.unshift(await load(shift(today, -back)));
  return days.flat();
}

// how long the blades ran in the area during this job, from the event history, so every device comes to the same
// time. a job resumed after a break has the earlier part in it too, like the done part of the plan has
export function bladeSeconds(events: MowerEvent[], areaId: string, now: number): number {
  const job = events.filter((e) => e.type === 'AREA' && e.area_id === areaId).pop()?.job_id;
  if (!job) return 0;
  const own = events.filter((e) => e.job_id === job);
  let area: string | undefined;
  let on: number | null = null;
  let total = 0;
  // the last event that says its session
  let last: MowerEvent | undefined;
  // OpenMower can give the next job the id of one that ended
  for (const e of own.slice(own.findLastIndex(jobOver) + 1)) {
    // another session without the blades off: the mower was switched off with them running
    const restarted = last && e.session_id && e.session_id !== last.session_id ? last : undefined;
    if (restarted || e.type === 'AREA' || (e.type === 'BLADES' && !e.enabled)) {
      if (on !== null && area === areaId) total += (restarted ?? e).t - on;
      on = null;
    }
    if (e.type === 'AREA') area = e.area_id;
    // (it can say on again while they run)
    if (e.type === 'BLADES' && e.enabled) on ??= e.t;
    if (e.session_id) last = e;
  }
  if (on !== null && area === areaId) total += now - on;
  return total;
}

// how fast the plan gets done (m of plan per second of blades running, turns included). the last one is kept on this
// device for each mower (the demo's not), the editor uses it for how long an area takes
const RATE_KEY = 'mowRate';

export function savedRate(): number | null {
  if (isDemo()) return null;
  try {
    const v = Number(localStorage.getItem(mowerKey(RATE_KEY)));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

export function saveRate(rate: number) {
  if (isDemo()) return;
  try {
    localStorage.setItem(mowerKey(RATE_KEY), String(rate));
  } catch {}
}
