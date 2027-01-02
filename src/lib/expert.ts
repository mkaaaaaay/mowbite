import type {MowerState} from '@/hooks/useMowerState';
import {addOsHistory, type OsHistory, type Sample} from '@/hooks/useSensorHistory';
import {agoText} from './auth/ui';
import {localDay} from './dates';
import {fmt, tr} from './i18n';
import {meterGrid} from './mapGrid';
import {RPC} from './openmower';
import {callRpc} from './rpc';
import {CAPACITY, rpcLogLines, type RpcLogLine} from './roslog';
import {unitText} from './sensorLimits';

// What the expert page shows of a mower with MowBite OS as it comes: its log, where it is and all of its sensors. The position tells
// where the garden is, it stays on the page

// the log and the sensors are asked for again this long after an answer
export const POLL_MS = 3000;

export const EXPERT_TABS = ['log', 'position', 'sensors'] as const;
export type ExpertTab = (typeof EXPERT_TABS)[number];
// the parts of the page a mower has something for, none on OpenMower
export function expertTabs(os: boolean, methods: ReadonlySet<string> | null, pose: Partial<MowerState['pose']> | undefined): ExpertTab[] {
  if (!os) return [];
  return [
    ...(methods?.has(RPC.logs) ? (['log'] as const) : []),
    ...(typeof pose?.heading_valid === 'number' ? (['position'] as const) : []),
    ...(methods?.has(RPC.sensorsList) ? (['sensors'] as const) : []),
  ];
}

// how long ago in seconds, from two minutes on as elsewhere
export const ago = (s: number, digits = 0): string => (s < 120 ? tr('{n} s ago', {n: fmt(s, digits)}) : agoText(0, s));

// the nodes log side by side, a line can come in after a newer one of another node: asked again from this long before the newest
const OVERLAP_S = 2;
export const lineKey = (l: RpcLogLine) => `${l.t} ${l.node} ${l.msg}`;
// the log known with what the mower logged since, each line once and the oldest first. a line known stays the same object
export async function moreLog(known: readonly RpcLogLine[]): Promise<readonly RpcLogLine[]> {
  const newest = known[known.length - 1]?.t;
  const lines = rpcLogLines(await callRpc(RPC.logs, {limit: CAPACITY, ...(newest !== undefined && {since: newest - OVERLAP_S})}));
  const seen = new Set(known.map(lineKey));
  const more = lines.filter((l) => !seen.has(lineKey(l)) && seen.add(lineKey(l)));
  return more.length ? [...known, ...more].sort((a, b) => a.t - b.t).slice(-CAPACITY) : known;
}

export interface LogFilter {
  level: 'all' | 'warnings' | 'errors';
  // null: all of them
  node: string | null;
  text: string;
}
export function filterLog(lines: readonly RpcLogLine[], f: LogFilter): RpcLogLine[] {
  const text = f.text.trim().toLowerCase();
  return lines.filter(
    (l) =>
      (f.level === 'all' || (l.level === 'WARN') === (f.level === 'warnings')) &&
      (f.node === null || l.node === f.node) &&
      (!text || `${l.node} ${l.msg}`.toLowerCase().includes(text)),
  );
}
export const logNodes = (lines: readonly RpcLogLine[], picked: string | null = null): string[] => [...new Set([...lines.map((l) => l.node), picked ?? ''])].filter(Boolean).sort();

// to paste somewhere: "2026-12-24 16:24:58 WARN mowbite_ntrip: text", in this device's time
export const logText = (lines: readonly RpcLogLine[]): string =>
  lines
    .map((l) => {
      const d = new Date(l.t * 1000);
      return `${localDay(d)} ${d.toTimeString().slice(0, 8)} ${l.level} ${l.node ? `${l.node}: ` : ''}${l.msg}`;
    })
    .join('\n');

// a heading as a compass has it, whole degrees from north over east. the mower counts from east, the other way round
export const compassOf = (heading: number): number => ((Math.round(90 - (heading * 180) / Math.PI) % 360) + 360) % 360;

export interface Fix {
  x: number;
  y: number;
  // unix s
  t: number;
}
const TRAIL_S = 300;
const TRAIL_STEP = 0.03; // m
// the way driven in the last five minutes with one more position, its last point stays while the mower stands
export function addFix(trail: readonly Fix[], fix: Fix): readonly Fix[] {
  const last = trail[trail.length - 1];
  const moved = !last || Math.hypot(fix.x - last.x, fix.y - last.y) >= TRAIL_STEP;
  const from = trail.findIndex((f) => f === last || fix.t - f.t <= TRAIL_S);
  if (!moved) return from > 0 ? trail.slice(from) : trail;
  return [...trail.slice(Math.max(0, from)), {x: fix.x, y: fix.y, t: fix.t}];
}

// the way driven while the page is open, kept nowhere else
export function createTrail() {
  let trail: readonly Fix[] = [];
  const listeners = new Set<() => void>();
  return {
    get: () => trail,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    add(fix: Fix) {
      const next = addFix(trail, fix);
      if (next === trail) return;
      trail = next;
      listeners.forEach((l) => l());
    },
  };
}
export type Trail = ReturnType<typeof createTrail>;

// the box the trail is drawn in, in svg units
export const TRAIL_BOX = {width: 374, height: 220};
const PAD = 24;
// as large as it gets, units per metre
const LARGEST = 34;
const RECENT_S = 60;
// two positions further apart weren't driven in one go: the page wasn't seen for a while, or the position jumped
const APART = 2; // m
// a trail of at least one position in that box, whole metres around it, in lines of its last minute and of before. the grid
// goes on beside the box, for a drawing wider than that
export function trailView(trail: readonly Fix[]) {
  const span = (all: number[]): [number, number] => [Math.floor(Math.min(...all)), Math.ceil(Math.max(...all))];
  const [left, right] = span(trail.map((f) => f.x));
  const [bottom, top] = span(trail.map((f) => f.y));
  const {width, height} = TRAIL_BOX;
  const scale = Math.min(LARGEST, (width - 2 * PAD) / (right - left), (height - 2 * PAD) / (top - bottom));
  const at = (p: {x: number; y: number}): [number, number] => [width / 2 + (p.x - (left + right) / 2) * scale, height / 2 - (p.y - (bottom + top) / 2) * scale];
  const lines: {recent: boolean; points: Fix[]}[] = [];
  const newest = trail[trail.length - 1].t;
  trail.forEach((f, i) => {
    const before = trail[i - 1];
    const recent = newest - f.t < RECENT_S;
    const line = lines[lines.length - 1];
    if (!before || Math.hypot(f.x - before.x, f.y - before.y) > APART) lines.push({recent, points: [f]});
    else if (line.recent === recent) line.points.push(f);
    else lines.push({recent, points: [before, f]});
  });
  const [mx, my] = [(left + right) / 2, (bottom + top) / 2];
  const [w, h] = [(1.5 * width) / scale, height / 2 / scale];
  const grid = meterGrid({left: mx - w, right: mx + w, bottom: my - h, top: my + h}, scale);
  return {at, lines, step: grid.step, xs: grid.xs.map((x) => at({x, y: 0})[0]), ys: grid.ys.map((y) => at({x: 0, y})[1])};
}

export interface RawSensor {
  // the mower's own id of it
  id: string;
  name: string;
  // as the mower has it, null before one came
  value: number | string | null;
  unit: string;
  text: boolean;
  // when the value came, unix s
  stamp: number | null;
}
// the mower's names the app has other words for
export const SENSOR_NAMES: Record<string, string> = {Acceleration: 'G-force', 'Strongest Shock': 'Strongest jolt'};
export async function loadSensors(): Promise<RawSensor[]> {
  const list = await callRpc<{sensor_id: string; sensor_name: string; value_type: string; value: number | string | null; unit: string; stamp: number | null}[]>(RPC.sensorsList, {});
  return list.map((s) => ({id: s.sensor_id, name: SENSOR_NAMES[s.sensor_name] ?? s.sensor_name, value: s.value, unit: s.unit, text: s.value_type === 'STRING', stamp: s.stamp}));
}
// the decimals a value is shown with, by the mower's unit
const DIGITS: Record<string, number> = {rpm: 0, 'deg.C': 1, s: 1, m: 3};
export const digitsOf = (unit: string): number => DIGITS[unit] ?? 2;
export const valueText = (value: number | string, unit: string): string =>
  typeof value === 'string' ? value : `${fmt(value, digitsOf(unit))}${unit && `\u00a0${unit === 'rpm' ? tr('rpm') : unitText(unit)}`}`;
// the last 48 h of one of them, the mean with the lowest and the highest per step
export async function loadSensorDay(id: string): Promise<Sample[]> {
  const h = await callRpc<OsHistory>(RPC.sensorsHistory, {client: 'app', sensor_ids: [id]}, 20_000);
  return Object.values(addOsHistory({}, 0, h, Date.now()))[0] ?? [];
}
