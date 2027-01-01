import type {AlarmSettings} from '../alarm';
import type {MapArea, MowerMap, Point} from '@/hooks/useMowerMap';
import {openParts, type FrameAnswer} from '../frameOpen';
import {sha256Js} from '../sha256';
import {MANUAL, MANUAL_MOWING, MANUAL_REFUSED} from '../manualMowing';
import {linkStripes, mowPlan, ownCount} from '../mowPlan';
import {autoMowAngle} from '../mowStripes';
import {BLADE_AWAY_MS} from '../blade';
import {ACTION, CALIBRATING, DOCK_TEST_RUNS, FAR_FROM_DOCK_M, MOWBITE_OS, omActionId, OWN_LOGIC, PARAM, RPC, TOPIC} from '../openmower';
import {EMERGENCY_BITS} from '../reasonTexts';
import type {RemoteAccess} from '../remoteRules';
import {closedRings, openRing, openRings} from '../rings';
import {CALIB_NEED, calibCounts, calibResultOf} from './calib';
import {DEMO_PARAMS, DEMO_SENSORS, demoMap} from './garden';
import type {DemoLogin, demoLogin} from './auth';
import {demoBackups} from './backups';
import {demoCameras} from './camera';
import {demoCrashes, demoEventsAnswer} from './crashes';
import {demoTalk} from './talk';
import {demoFlags, demoOn, demoTron} from './flags';
import {demoHost} from './host';
import {demoGeometry, platformSizes} from './geometry';
import {demoLights} from './light';
import {demoLive, type Hand} from './live';
import {demoNtrip} from './ntrip';
import {demoSetup} from './setup';
import {demoPlanner} from './planner';
import {demoSounds} from './sound';
import {demoIncidents} from './incidents';
import {demoObstacles} from './obstacles';
import {demoOsCalib} from './osCalib';
import {demoSensorInfos, demoSensorMethods, osSensorValues} from './osSensors';
import {demoSoundParams, onDemoSoundRestart} from './openMowerSounds';
import {osApi, systemStats} from './system';
import {demoUpdates} from './update';

// The demo mower: what OpenMower would send and answer, made up here so the app can be looked at without a mower.
// It drives the plan of its garden at a mower's pace, takes the commands (start, pause, home, skip), keeps its
// events and tracks like the real history does and takes a map saved in the editor. In recording mode it drives with
// the stick and records areas, obstacles and its station like OpenMower's area recording. Nothing leaves the device and
// nothing is kept, a reload starts it again in the middle of a mow.

const SPEED = 0.45; // m/s
const TICK_MS = 200;
// how far the mower backs out of the station
const UNDOCK = 1.4;
// the mow it's in the middle of when the demo opens started this long ago
const STARTED_AGO = 9 * 60;
// battery per second: about 100 min of mowing, an hour to charge
const DRAIN = 1 / 6000;
const CHARGE = 1 / 3600;
// mower_logic's windows: the highest battery voltage over 20 s, the pause after a navigation error until it goes on
const BATTERY_WINDOW = 20;
const NAV_ERROR_PAUSE = 3;
// the emergency stop's reasons as OpenMower's bits; the ones mower_logic latches itself it also tells as an event
const bitOf = (name: string) => {
  const i = EMERGENCY_BITS.indexOf(name);
  return i < 0 ? 0 : 1 << i;
};
const OWN_BITS = bitOf('HIGH_LEVEL') | bitOf('MOWER_RPM_TIMEOUT');
// a number as mower_logic writes it into a reason (an ostream's six digits)
const g = (v: number) => String(Number(v.toPrecision(6)));

type State = 'IDLE' | 'UNDOCKING' | 'MOWING' | 'PAUSED' | 'DOCKING' | 'AREA_RECORDING' | typeof MANUAL_MOWING;

// what goes on around the mower. the demo leaves it as it is, a test sets it (World.set). undefined is the demo's own
export interface Surroundings {
  // the battery's charge 0..1, below 0 under battery_empty_voltage; per second while mowing and on the station
  battery?: number;
  drain?: number;
  charge?: number;
  rain?: boolean;
  // the receiver's accuracy in m, null without a fix
  accuracy?: number | null;
  // the mow motor held at this temperature (°C)
  motorTemp?: number | null;
  // the next dockings that fail, in front of the station (approach) or on it (dock)
  dockFails?: {count: number; at: 'approach' | 'dock'};
  // the next start of the blade doesn't reach its rpm
  spinupFails?: boolean;
  // the next path can't be followed
  navError?: boolean;
  // how the mower is held, for the setup's motion sensor
  hand?: Hand;
}

export interface WorldOptions {
  now?: number;
  timer?: boolean;
  // in the middle of a mow with the days before in its history (the demo), or in the station with nothing behind it
  start?: 'mowing' | 'docked';
  // every event also on events/json as it happens, like OpenMower (the demo only sends those in ALWAYS_LIVE there)
  liveEvents?: boolean;
  // m/s along the plan, and how often its timer moves it on and sends the position (ms)
  speed?: number;
  tickMs?: number;
  map?: MowerMap;
  params?: Record<string, number | boolean>;
  // MowBite OS's login, brought by the demo in the browser (lib/demo/client): its part needs what the mock mower has not
  login?: typeof demoLogin;
  // a mower with its contacts at the back (the Tron): backs into the station and drives out forward
  backsIn?: () => boolean;
}
type EventPart = {type: string} & Record<string, unknown>;

// mowing by hand on MowBite OS's Tron as its configuration has it: how long the blade waits for its device to say it's
// there and for a drive, how fast it drives while the blade turns (forward as without it, back slower)
const HAND = {lease_s: 2, idle_s: 30, max_forward: 0.55, max_reverse: 0.12};
// sent on events/json as they happen without liveEvents too
const ALWAYS_LIVE = new Set(
  'EMERGENCY_RESET_REFUSED DOCKING_TEST_RUN CALIBRATION CALIBRATED CALIBRATION_FAILED CALIBRATION_REFUSED AUTH_WINDOW_REQUESTED AUTH_REQUEST_EXPIRED AUTH_WINDOW_OPENED AUTH_WINDOW_CLOSED AUTH_PASSWORD_SET AUTH_DISARMED AUTH_DEVICE_ADDED AUTH_DEVICE_REVOKED'.split(' '),
);

export interface Leg {
  pts: Point[];
  // distance along the leg at each point
  cum: number[];
  len: number;
  state: 'UNDOCKING' | 'MOWING' | 'DOCKING';
  blades: boolean;
  // the mowing area (counted like current_area) and the path of its plan, -1 outside of one
  area: number;
  path: number;
  // the way to a path, the path itself has the pose index
  approach?: boolean;
  // straight into the station or out of it, one of the two backing up
  station?: 'in' | 'out';
  // logged when the mower gets to it
  events?: EventPart[];
}

export interface Path {
  outline: boolean;
  points: Point[];
}

// the stick's command as OpenMower takes it on "teleop": bson {vx, vz} (lib/teleop), m/s forward and rad/s
export function twistOf(b: Uint8Array): {vx: number; vz: number} | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Record<string, number> = {};
  let o = 4;
  while (o < b.length && b[o] !== 0) {
    const type = b[o++];
    let key = '';
    while (o < b.length && b[o] !== 0) key += String.fromCharCode(b[o++]);
    o++;
    if (type !== 0x01 || o + 8 > b.length) return null;
    out[key] = v.getFloat64(o, true);
    o += 8;
  }
  return typeof out.vx === 'number' && typeof out.vz === 'number' ? {vx: out.vx, vz: out.vz} : null;
}

// recording mode: the outline once its line was stopped, the obstacles recorded in it after, the line being recorded,
// the first pose of the station once taken (in front of it), points set along the way by themselves, the blade by hand
interface Recording {
  outline: Point[] | null;
  obstacles: Point[][];
  line: Point[] | null;
  dockFrom: Point | null;
  auto: boolean;
  blade: boolean;
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// the count of mowers of MowBite OS (count.*, window.mowbiteDemoCount), on from the start
function demoCount(): Record<string, (params: unknown) => unknown> {
  let enabled = true;
  return {
    [RPC.countGet]: () => ({enabled}),
    [RPC.countSet]: (params) => {
      const v = (params as {enabled?: unknown} | null)?.enabled;
      if (typeof v !== 'boolean') throw Object.assign(new Error('enabled: true or false'), {code: -32602, data: {field: 'enabled', reason: 'type'}});
      enabled = v;
      return {enabled};
    },
  };
}

// the theft alarm of MowBite OS (alarm.*), on as window.mowbiteDemoAlarm says (moved or taken), else none
// window.mowbiteDemoAlarmSettings: what is set at first. watch: where it stands, null while it works
function demoAlarm(watch: () => 'dock' | 'garden' | null): Record<string, (params: unknown) => unknown> {
  let set: AlarmSettings = {
    ...{enabled: true, dock: true, dock_lift: true, garden: true, garden_minutes: 5, distance: 2, pause_minutes: 60, siren: false, siren_seconds: 60},
    hours: {mode: 'always', from: '22:00', to: '07:00'},
    ...(demoFlags().mowbiteDemoAlarmSettings as Partial<AlarmSettings> | undefined),
  };
  let pausedTo = 0;
  const flag = demoFlags().mowbiteDemoAlarm;
  let state = flag === 'moved' || flag === 'taken' ? flag : 'none';
  const since = Math.floor(Date.now() / 1000) - 300;
  return {
    // taken as from api 95 with its reason and limit, moved as from api 94 without
    [RPC.alarmGet]: () => ({
      state,
      since: state === 'none' ? null : since,
      position: state === 'none' ? null : {lat: 52.52, lon: 13.405, accuracy: 0.02, t: since + 60},
      ...(state === 'taken' && {reason: 'FAR_FROM_DOCK', distance: 31.5, limit: FAR_FROM_DOCK_M}),
      watch: set.enabled && pausedTo * 1000 < Date.now() && set[watch() ?? 'dock'] ? (watch() ?? 'none') : 'none',
      paused_until: pausedTo * 1000 > Date.now() ? pausedTo : null,
    }),
    [RPC.alarmPause]: (params) => {
      const seconds = (params as {seconds?: number}).seconds ?? set.pause_minutes * 60;
      pausedTo = seconds ? Math.floor(Date.now() / 1000) + seconds : 0;
      if (seconds) state = 'none';
      return {seconds, paused_until: pausedTo || null};
    },
    [RPC.alarmSettingsGet]: () => set,
    [RPC.alarmSettingsSet]: (params) => {
      const change = {...(params as Partial<AlarmSettings> & {client?: string})};
      delete change.client;
      if (change.distance !== undefined && !(change.distance >= 1 && change.distance <= 30))
        throw Object.assign(new Error('distance: 1 to 30'), {code: -32602, data: {field: 'distance', reason: 'range'}});
      if (demoFlags().mowbiteDemoAlarmHeld) throw Object.assign(new Error('an update holds the mower'), {code: -32004, data: {reason: 'HOLD', until: Math.floor(Date.now() / 1000) + 600}});
      set = {...set, ...change};
      if (!set.enabled) pausedTo = 0;
      return set;
    },
    [RPC.alarmClear]: () => {
      const cleared = state !== 'none';
      state = 'none';
      return {cleared};
    },
  };
}

// what docking by the position of MowBite OS learned at the station and its last tries (docking.*)
function demoDocking(): Record<string, (params: unknown) => unknown> {
  let samples = {station: 4, contact: 4, odometry: 3};
  const t = Math.floor(Date.now() / 1000) - 86400;
  const tries = [
    {t, job_id: null, try: 1, guide: 'position', result: 'retry', reason: 'NO_DOCK_CONTACT', rtk: {approach: 'fixed', gate: 'fixed'}, nudges: 1, realigns: ['gate'], redock: false},
    {t: t + 60, job_id: null, try: 2, guide: 'position', result: 'docked', reason: null, rtk: {approach: 'fixed', gate: 'fixed'}, nudges: 0, realigns: [], redock: false},
  ];
  return {
    [RPC.dockingLearned]: () => {
      const station = samples.station >= 3 ? {along: 0.03, across: -0.012, heading: 1.2} : null;
      return {
        active: true,
        station,
        station_median: station,
        contact_along: samples.contact >= 3 ? 0.05 : null,
        odometry_offset: samples.odometry >= 3 ? 0.02 : null,
        samples,
        limits: {along: 0.05, across: 0.03, heading: 3, contact_margin: 0.03, odometry: 0.02},
      };
    },
    [RPC.dockingHistory]: () => ({tries}),
    [RPC.dockingLearnedReset]: () => {
      samples = {station: 0, contact: 0, odometry: 0};
      return {};
    },
  };
}

// the way back to OpenMower (openmower.*), offered as window.mowbiteDemoBack says (ready or failed)
function demoBack(): Record<string, (params: unknown) => unknown> {
  const flag = demoFlags().mowbiteDemoBack;
  if (flag !== 'ready' && flag !== 'failed') return {};
  let state: string = flag;
  const now = () => Math.floor(Date.now() / 1000);
  return {
    [RPC.openmowerStatus]: () => ({
      state,
      reason: state === 'failed' ? 'not_docked' : null,
      progress: state === 'running' ? {step: 'back', percent: 40, since: now() - 20} : null,
      t: state === 'ready' ? null : now() - 60,
      last_back: {t: now() - 30 * 86400, map: 'os'},
    }),
    [RPC.openmowerBack]: () => {
      state = 'running';
      return {accepted: true};
    },
  };
}

function leg(pts: Point[], state: Leg['state'], blades: boolean, area: number, path: number, more: Partial<Leg> = {}): Leg {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return {pts, cum, len: cum[cum.length - 1], state, blades, area, path, ...more};
}

const undockLeg = (d: {at: Point; out: Point}) => leg([d.at, d.out], 'UNDOCKING', false, -1, -1, {station: 'out', events: [{type: 'STATE', state: 'UNDOCKING'}]});
const dockLeg = (from: Point, d: {at: Point}, events?: EventPart[]) => leg([from, d.at], 'DOCKING', false, -1, -1, {station: 'in', events});

function pointAt(l: Leg, d: number, backsIn = false): {p: Point; heading: number} {
  let i = 1;
  while (i < l.pts.length - 1 && l.cum[i] < d) i++;
  const a = l.pts[i - 1];
  const b = l.pts[i] ?? a;
  const seg = l.cum[i] - l.cum[i - 1] || 1;
  const t = Math.min(1, Math.max(0, (d - l.cum[i - 1]) / seg));
  const heading = Math.atan2(b.y - a.y, b.x - a.x) + (l.station === (backsIn ? 'in' : 'out') ? Math.PI : 0);
  return {p: {x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y)}, heading};
}

const inside = (p: Point, ring: Point[]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};

// whether the straight way from a to b crosses an edge of the ring
function crosses(a: Point, b: Point, ring: Point[]): boolean {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (let i = 0; i < ring.length; i++) {
    const c = ring[i];
    const d = ring[(i + 1) % ring.length];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

const ringArea = (r: Point[]) => Math.abs(r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0)) / 2;

// from the end of one path to the start of the next: straight when nothing is in the way, else along the outer
// outline pass, the shorter way round
function hop(a: Point, b: Point, pass: Point[] | undefined, blocks: Point[][]): Point[] {
  if (!pass || !blocks.some((r) => crosses(a, b, r))) return [a, b];
  const nearest = (p: Point) => pass.reduce((best, q, i) => (dist(p, q) < dist(p, pass[best]) ? i : best), 0);
  const from = nearest(a);
  const to = nearest(b);
  const n = pass.length;
  const walk = (step: number) => {
    const out: Point[] = [];
    for (let i = from; ; i = (i + step + n) % n) {
      out.push(pass[i]);
      if (i === to) return out;
    }
  };
  const length = (pts: Point[]) => pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1], p) : 0), 0);
  const [one, other] = [walk(1), walk(-1)];
  return [a, ...(length(one) <= length(other) ? one : other), b];
}

// a way across the garden led around the obstacles it would cross: along each one's outline, a bit off it, the
// shorter way round
function clear(way: Point[], obstacles: Point[][]): Point[] {
  const out = [way[0]];
  for (let i = 1; i < way.length; i++) {
    const [a, b] = [way[i - 1], way[i]];
    const hit = obstacles.filter((o) => crosses(a, b, o)).sort((p, q) => dist(a, p[0]) - dist(a, q[0]));
    for (const o of hit) {
      const c = {x: o.reduce((s, p) => s + p.x, 0) / o.length, y: o.reduce((s, p) => s + p.y, 0) / o.length};
      const grown = o.map((p) => {
        const d = dist(c, p) || 1;
        return {x: p.x + ((p.x - c.x) / d) * 0.3, y: p.y + ((p.y - c.y) / d) * 0.3};
      });
      out.push(...hop(out[out.length - 1], b, grown, [o]).slice(1, -1));
    }
    out.push(b);
  }
  return out;
}

const obstaclesOf = (map: MowerMap) =>
  map.areas.filter((a) => a.properties.type === 'obstacle' && a.properties.active !== false && a.outline.length > 2).map((a) => a.outline);

// the direction an area is mowed in, like mower_logic works it out: its own angle (or its outline's) plus the offset
// (degrees), or the offset alone when that's absolute
export function plannedAngle({outline, properties: {angle}}: Pick<MapArea, 'outline' | 'properties'>, params: Record<string, number | boolean> = DEMO_PARAMS): number {
  const offset = (((params[PARAM.mowAngleOffset] as number) ?? 0) * Math.PI) / 180;
  return params[PARAM.mowAngleOffsetIsAbsolute] ? offset : (angle ?? autoMowAngle(outline)) + offset;
}

// the paths of an area in the order they're driven: the outline passes, then the blocks of lanes, the nearest next
export function areaPaths(
  area: Pick<MapArea, 'outline' | 'properties'>,
  obstacles: Point[][],
  params: Record<string, number | boolean> = DEMO_PARAMS,
): Path[] {
  const p = area.properties;
  const tool = params[PARAM.toolWidth] as number;
  const angle = plannedAngle(area, params);
  const plan = mowPlan({
    outline: area.outline,
    holes: obstacles,
    outlineOffset: p.outline_offset ?? (params['/mower_logic/outline_offset'] as number),
    outlineCount: ownCount(p.outline_count) ?? (params[PARAM.outlineCount] as number),
    overlapCount: ownCount(p.outline_overlap_count) ?? (params['/mower_logic/outline_overlap_count'] as number),
    toolWidth: tool,
    angle,
  });
  const paths: Path[] = plan.loops.filter((l) => l.length > 2).map((l) => ({outline: true, points: [...l, l[0]]}));
  const chains = linkStripes(plan.stripes, angle, tool);
  let at = paths.length ? paths[paths.length - 1].points[0] : area.outline[0];
  while (chains.length) {
    let best = 0;
    let flip = false;
    let d = Infinity;
    chains.forEach((c, i) => {
      const d0 = dist(at, c[0]);
      const d1 = dist(at, c[c.length - 1]);
      if (d0 < d) [d, best, flip] = [d0, i, false];
      if (d1 < d) [d, best, flip] = [d1, i, true];
    });
    const [c] = chains.splice(best, 1);
    const points = flip ? [...c].reverse() : c;
    paths.push({outline: false, points});
    at = points[points.length - 1];
  }
  return paths;
}

// centimeters along the path, like the pose index of a planned path it only has to rise
export function poseIndex(points: Point[]): number[] {
  const out = [0];
  let d = 0;
  for (let i = 1; i < points.length; i++) {
    d += dist(points[i - 1], points[i]);
    out.push(Math.max(out[i - 1] + 1, Math.round(d * 100)));
  }
  return out;
}

// from one area to another through the navigation areas lying on the way, not straight across the beds
function via(from: Point, to: Point, map: MowerMap): Point[] {
  const direct = dist(from, to);
  const docks = map.docking_stations.map((d) => d.position);
  return map.areas
    .filter((a) => a.properties.type === 'nav' && a.properties.active !== false && a.outline.length > 2)
    .filter((a) => !inside(from, a.outline) && !inside(to, a.outline) && !docks.some((d) => inside(d, a.outline)))
    .map((a) => ({x: a.outline.reduce((s, p) => s + p.x, 0) / a.outline.length, y: a.outline.reduce((s, p) => s + p.y, 0) / a.outline.length}))
    .filter((c) => dist(from, c) + dist(c, to) < direct * 1.35)
    .sort((a, b) => dist(from, a) - dist(from, b));
}

const dockOf = (map: MowerMap) => {
  const dock = map.docking_stations[0];
  if (!dock) return null;
  const out = {x: dock.position.x - UNDOCK * Math.cos(dock.heading), y: dock.position.y - UNDOCK * Math.sin(dock.heading)};
  return {at: dock.position, heading: dock.heading, out};
};

// a whole job: out of the station, every mowing area that's switched on, and back in
export function buildRoute(map: MowerMap, params: Record<string, number | boolean> = DEMO_PARAMS): Leg[] {
  const dock = dockOf(map);
  if (!dock) return [];
  const legs = [undockLeg(dock)];
  const obstacles = obstaclesOf(map);
  let at = dock.out;
  let first = true;
  map.areas
    .filter((a) => a.properties.type === 'mow')
    .forEach((area, i) => {
      if (area.properties.active === false || area.properties.mowable === false || area.outline.length < 3) return;
      const paths = areaPaths(area, obstacles, params);
      if (!paths.length) return;
      const events: EventPart[] = first ? [{type: 'UNDOCKED'}, {type: 'STATE', state: 'MOWING'}] : [{type: 'BLADES', enabled: false}];
      events.push({type: 'AREA', area_id: area.id, area_name: area.properties.name ?? ''});
      // the outer outline pass without its closing point, the way round for hop()
      const pass = paths
        .filter((p) => p.outline)
        .map((p) => p.points.slice(0, -1))
        .sort((p, q) => ringArea(q) - ringArea(p))[0];
      const blocks = [area.outline, ...obstacles];
      paths.forEach((p, k) => {
        const start = p.points[0];
        const way = clear(k ? hop(at, start, pass, blocks) : [at, ...via(at, start, map), start], obstacles);
        legs.push(leg(way, 'MOWING', k > 0, i, k, {approach: true, events: k ? undefined : events}));
        legs.push(leg(p.points, 'MOWING', true, i, k, {events: k ? undefined : [{type: 'BLADES', enabled: true}]}));
        at = p.points[p.points.length - 1];
      });
      first = false;
    });
  if (first) return [];
  return [...legs, ...homeLegs(at, map, [{type: 'JOB_COMPLETE'}, {type: 'STATE', state: 'DOCKING'}, {type: 'BLADES', enabled: false}])];
}

function homeLegs(from: Point, map: MowerMap, events: EventPart[]): Leg[] {
  const dock = dockOf(map);
  if (!dock) return [];
  const way = clear([from, ...via(from, dock.out, map), dock.out], obstaclesOf(map));
  return [leg(way, 'DOCKING', false, -1, -1, {events}), dockLeg(dock.out, dock)];
}

interface Run {
  legs: Leg[];
  at: number;
  d: number;
  entered?: boolean;
}

interface Hooks {
  // t: unix seconds
  enter(l: Leg, t: number): void;
  // tip: where the mower is right now, between two points of the leg; t: when it's there, unix seconds
  point(p: Point, l: Leg, tip: boolean, t: number): void;
}

// moves a run on by so many meters, true once it's through
function advance(run: Run, meters: number, t: number, hooks: Hooks, speed = SPEED): boolean {
  let left = meters;
  while (run.at < run.legs.length) {
    const l = run.legs[run.at];
    // when it's at d along this leg
    const when = (d: number) => t + (meters - left + d - run.d) / speed;
    if (!run.entered) {
      run.entered = true;
      hooks.enter(l, when(run.d));
      hooks.point(l.pts[0], l, false, when(run.d));
    }
    const to = Math.min(l.len, run.d + left);
    for (let i = 1; i < l.pts.length; i++) if (l.cum[i] > run.d && l.cum[i] <= to) hooks.point(l.pts[i], l, false, when(l.cum[i]));
    if (to < l.len) {
      hooks.point(pointAt(l, to).p, l, true, when(to));
      left -= to - run.d;
      run.d = to;
      return false;
    }
    left -= to - run.d;
    run.d = to;
    run.at++;
    run.d = 0;
    run.entered = false;
  }
  return true;
}

interface Segment {
  attributes: {blades: boolean; job_id: string; session_id: string};
  started_at: number;
  points: [number, number][];
  tip?: boolean;
}

interface DemoEvent {
  id: string;
  type: string;
  t: number;
  [key: string]: unknown;
}

export interface World {
  // what a new subscriber of a topic gets right away
  retained(topic: string): [string, string][];
  // the stick's commands (teleop) come as bytes, everything else as text
  // replyTo: where an answer on the app's own branch goes, as the request names it
  published(topic: string, message: string | Uint8Array, replyTo?: string): void;
  tick(now?: number): void;
  // seconds driven at once, as if they had passed already (for the click tests, e2e/)
  ahead(seconds: number): void;
  // the stick's last command as it came, in m/s and rad/s (for the click tests)
  stick(): {vx: number; vz: number};
  // the emergency stop latched like a bumper or the lift does it, until it's reset (for the click tests). reasons: the
  // names its line in the ros log gives, besides LATCH
  emergency(reasons?: string[]): void;
  // a reset turned down the way MowBite OS does it, EMERGENCY_RESET_REFUSED with these fields, until it's null again
  refuseReset(why: Record<string, unknown> | null): void;
  // the cameras' process coming up or going while the mower runs, told like MowBite OS does (METHODS_CHANGED)
  cameras(on: boolean): void;
  // what goes on around it from now on, merged into what was set before
  set(change: Surroundings): void;
  // pushed aside by so many meters, like a jump of the position or carried off the station
  displace(dx: number, dy: number): void;
  // MowBite OS's login, with window.mowbiteDemoLogin (lib/demo/auth)
  login?: DemoLogin;
  // its way from away changed, as by the owner on the page to sign in, with window.mowbiteDemoRemote (lib/demo/host)
  remote?(change: Partial<RemoteAccess>): void;
  inspect(): Inspection;
  stop(): void;
}

// how the mower stands, for whatever speaks for it (a mock mower answering for MowBite OS)
export interface Inspection {
  state: State;
  sub_state: string;
  // idle on the station's contacts, idle somewhere else
  docked: boolean;
  away: boolean;
  job: string | null;
  // the number sizes by key
  sizes: Record<string, number>;
  // the emergency stop's reasons as OpenMower's bits, 0 when it isn't latched
  emergency: number;
  battery: number;
  battery_voltage: number;
  charging: boolean;
  gps: boolean;
  // the blade turning
  blade: boolean;
  surroundings: Surroundings;
}

// when the mower was mowing, unix seconds, for the sensor history of the container (lib/demo/api)
export interface Mow {
  start: number;
  end: number;
  // started by the schedule
  planned?: boolean;
}
let mows: Mow[] = [];
export const demoMows = () => mows;

const dayStart = (now: number, daysAgo: number, hour: number, minute = 0) => {
  const d = new Date(now);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.getTime() / 1000;
};

// the demo's schedule (lib/demo/api): its starts of the week before today are the mows in the history
export const DEMO_PLAN = {days: [1, 3, 5], hour: 10, minute: 0};
const plannedDaysAgo = (now: number) =>
  [7, 6, 5, 4, 3, 2, 1].filter((ago) => DEMO_PLAN.days.includes(((new Date(dayStart(now, ago, 12) * 1000).getDay() + 6) % 7) + 1));

export function createWorld(deliver: (topic: string, text: string) => void, opts: WorldOptions = {}): World {
  let map = opts.map ?? demoMap();
  // MowBite OS's parts of an unsettled frame for the click tests (window.mowbiteDemoFrame): the first two areas and the
  // dock, converting moves them 1.6 m
  const frameOn = demoOn('Frame');
  if (frameOn) {
    const by = (o: Point[]) => o.map((p) => ({x: p.x + 1.5, y: p.y - 0.5}));
    const docks = map.docking_stations.map((d) => ({...d, frame_open: {moved_m: 1.58, hint: null, position: by([d.position])[0], heading: d.heading}}));
    map = {...map, frame: 'utm', areas: map.areas.map((a, i) => (i < 2 ? {...a, frame_open: {moved_m: 1.58, hint: null, points: by(a.outline)}} : a)), docking_stations: docks};
  }
  // MowBite OS's recording.undo for the click tests, switched on before the page loads (window.mowbiteDemoUndo)
  const undoOn = demoOn('Undo');
  // changed by params.set, like the ros params until the mower restarts
  const ros: Record<string, number | boolean> = {...DEMO_PARAMS, ...(demoOn('Os') && {'/mower_logic/docking_learning': true, '/mower_logic/auto_continue': 1}), ...opts.params};
  // params/json: those, and on OpenMower its sounds as it started with them
  const rosParams = () => JSON.stringify(demoOn('Os') ? ros : {...ros, ...demoSoundParams()});
  onDemoSoundRestart(() => deliver(TOPIC.params, rosParams()));
  let last = opts.now ?? Date.now();
  // MowBite OS's obstacle sensors and what they saw, with their two settings (window.mowbiteDemoObstacles)
  // (the job of a time: the last one started by then while it mowed)
  const jobAt = (s: number) => (mows.some((m) => m.start <= s && s < m.end) ? (jobs.find((j) => j.timestamp <= s)?.job_id ?? null) : null);
  const live = demoOn('Live') ? demoLive(deliver) : null;
  const obstacles = demoOn('Obstacles') ? demoObstacles(deliver, () => last / 1000, (name) => Number(ros[`/mower_logic/${name}`]), jobAt) : null;
  if (obstacles) Object.assign(ros, obstacles.params, opts.params);
  let around: Surroundings = {};
  const speed = opts.speed ?? SPEED;
  let job: {id: string; session: string; run: Run; piece?: {path: number; first: number; last: number; mowed: boolean}} | null = null;
  // a way driven in between: home when sent there, back to where a job stopped
  let detour: {id: string; session: string; run: Run; then: 'idle' | 'resume'} | null = null;
  let parked = true;
  // idle somewhere else than on the station: undocking or docking gave up, or carried off it
  let away = false;
  // the short way out of its dock before it goes off (undocking.start)
  let leaving: 'leaving' | 'left' | null = null;
  let paused = false;
  // a navigation error pauses it until then (ms), then it goes on by itself
  let pausedUntil = 0;
  // a skip asked for while paused, done once it goes on: true the whole area, false the path
  let skipLater: boolean | null = null;
  // the emergency stop as OpenMower's bits (LATCH and the ones named), 0 when it isn't latched: the wheels and the
  // blade stand until it's reset, unless that's turned down
  let latchedBits = 0;
  // MowBite OS's setup program, its inputs seen through the stop
  const release = () => {
    latchedBits = 0;
  };
  // (back as the mower chosen: its state and its actions come; the drivers as the host has them, on without one)
  const setup = demoOn('Setup')
    ? demoSetup(
        deliver,
        (reason) => !!(latchedBits & bitOf(reason)),
        release,
        demoOn('Assign'),
        () => {
          send.state();
          send.actions();
        },
        demoOn('Calibration'),
        {hand: () => around.hand ?? {}, state: () => state(), docked: () => powered(), drivers: () => host?.hardware() ?? true, driversOn: () => host?.switchHardware(true), sized: (key) => !!geometry?.confirmed(key), updated: () => !!updates && !updates.open()},
      )
    : null;
  let refusal: Record<string, unknown> | null = null;
  // mower_logic's checks: the highest voltage of the window and when it began, rain seen all through the window, when
  // the fix was last good and whether it's gone for longer than gps_timeout, the fully charged said once a stay
  let maxVoltage = 0;
  let voltageCheck = last;
  let rainAll = true;
  let rainCheck = last;
  let lastGoodGps = last;
  let gpsLost = false;
  let fullSaid = true;
  // undocking waits at its end this long for a fix (ms), the dockings that failed in a row
  let gpsWait = 0;
  let dockTries = 0;
  // MowBite OS's docking test (mowbiteDemoDockTest): the run it's at and how many it has
  const dockTestOn = demoOn('DockTest');
  let dockTest: {run: number; of: number} | null = null;
  // MowBite OS's calibration drive (mowbiteDemoCalibration), set up once the mower can speak
  let osCalib: ReturnType<typeof demoOsCalib> | null = null;
  // the ros warnings logs.recent hands out: why the emergency stop came
  const rosLog: {t: number; level: string; node: string; msg: string}[] = [];
  let battery = 1;
  let pose = {x: 0, y: 0, heading: 0};
  const temps = {esc: 30, motor: 24};
  const log: DemoEvent[] = [];
  const tracks = new Map<string, Segment[]>();
  const jobs: {job_id: string; timestamp: number}[] = [];
  const plans = new Map<string, Path[]>();
  let ids = 0;
  // when the state went out last: once a second, and when it changes
  let stateSent = -Infinity;
  mows = [];
  let rec: Recording | null = null;
  // mowing by hand as a mode (lib/manualMowing), null outside of it: the blade while a device holds it, with when that
  // one last said it's there and when it last drove
  let manual: {held: {token: string; onAt: number; aliveAt: number; movedAt: number} | null} | null = null;
  let tokens = 0;
  // the stick's last command and when it came: the wheels stop a second after the last one, like on the xcore
  let stick = {vx: 0, vz: 0, at: -Infinity};
  let recorded = 0;
  // a calibration recorded like the MowBite Planner does it (planner.calib.*): counted from how the mower moves, worked
  // out a few seconds after it ends. job: a mow ran while recording (its end ends a recording of a mow)
  let calib: {mode: 'joystick' | 'mow'; counts: ReturnType<typeof calibCounts>; phase: 'recording' | 'evaluating' | 'done'; at: number; job: boolean} | null = null;
  let calibResult: ReturnType<typeof calibResultOf> | null = null;
  let calibSaid: string | null = null;

  const dock = () => dockOf(map);
  const backsIn = () => !!opts.backsIn?.();
  // how it stands on the station: the station's heading is the way onto its contacts
  const dockedHeading = (d: {heading: number}) => d.heading + (backsIn() ? Math.PI : 0);
  // where the station really stands: in recording mode it charges there, also once the map's station is moved or gone
  const seat = dockOf(map)?.at ?? {x: 0, y: 0};
  // on the station's contacts: parked there, or recording or mowing by hand on it
  const onContacts = () => (!manual && parked && !away) || (!!(rec || manual) && dist(pose, seat) < 0.05);
  // window.mowbiteDemoDockDead: the dock has no power
  const powered = () => onContacts() && !demoFlags().mowbiteDemoDockDead;
  // the battery voltage the way mower_logic counts the charge: empty at battery_empty_voltage, full at
  // battery_full_voltage. those are the limits of the battery's sensor (min, max, critical low), as OpenMower gives them
  const vSensor = DEMO_SENSORS.find((s) => s.sensor_id === 'om_v_battery')!;
  const voltageOf = (b: number) => vSensor.min_value + (vSensor.max_value - vSensor.min_value) * b;
  const voltage = () => voltageOf(battery);
  const lowest = (vSensor.lower_critical_value - 0.5 - vSensor.min_value) / (vSensor.max_value - vSensor.min_value);
  const param = (name: string) => ros[`/mower_logic/${name}`] as number;
  // a little unrest in the values, the same for the same moment
  const wobble = (k: number) => Math.sin(last / 1000 / (3 + k) + k * 1.7) * 0.6 + Math.sin(last / 1000 / (0.7 + k / 5) + k) * 0.4;
  const accuracy = () => (around.accuracy === undefined ? 0.019 + 0.004 * wobble(1) : around.accuracy);
  const maxAccuracy = () => ros[PARAM.maxPositionAccuracy] as number;
  const gpsGood = () => {
    const a = accuracy();
    return a !== null && a <= maxAccuracy();
  };
  const mowAreas = () => map.areas.filter((a) => a.properties.type === 'mow');
  const pathsOf = (area: MapArea) => {
    let p = plans.get(area.id);
    if (!p) plans.set(area.id, (p = areaPaths(area, obstaclesOf(map), ros)));
    return p;
  };

  // kept for the history, and sent on events/json as it happens where that's asked for; set right below, its own INCIDENT events come through logged too
  let incidents: ReturnType<typeof demoIncidents> | null = null;
  const logged = (e: DemoEvent) => {
    log.push(e);
    if (opts.liveEvents || ALWAYS_LIVE.has(e.type)) deliver(TOPIC.events, JSON.stringify(e));
    incidents?.trigger(e);
  };
  if (demoOn('Incidents')) incidents = demoIncidents(() => last / 1000, logged, demoOn('Stops'));
  demoCrashes(last / 1000).forEach(logged);
  const hooksFor = (id: string, session: string): Hooks => ({
    enter(l, t) {
      for (const e of l.events ?? []) logged({id: `demo${++ids}`, t, job_id: id, session_id: session, x: l.pts[0].x, y: l.pts[0].y, ...e});
      if (l.state !== 'MOWING' || l.approach || l.area < 0) return;
      if (around.spinupFails && l.events?.some((e) => e.type === 'BLADES' && e.enabled)) {
        around = {...around, spinupFails: false};
        note(t, l.pts[0], {type: 'MOW_MOTOR_SPINUP_FAILED'});
        latch(t, ['MOWER_RPM_TIMEOUT']);
      } else if (around.navError) {
        // MowingBehavior pauses after the recovery didn't help, and goes on once the fix is good
        around = {...around, navError: false};
        note(t, l.pts[0], {type: 'NAVIGATION_ERROR'});
        pausedUntil = (t + NAV_ERROR_PAUSE) * 1000;
      }
    },
    point(p, l, tip, at) {
      let segs = tracks.get(id);
      if (!segs) tracks.set(id, (segs = []));
      let seg = segs[segs.length - 1];
      if (seg?.tip) {
        seg.points.pop();
        seg.tip = false;
      }
      // a new one with the blades and with each trip, like OpenMower's
      if (!seg || seg.attributes.blades !== l.blades || seg.attributes.session_id !== session) {
        const before = seg?.attributes.session_id === session ? seg.points[seg.points.length - 1] : undefined;
        segs.push((seg = {attributes: {blades: l.blades, job_id: id, session_id: session}, started_at: at, points: before ? [before] : []}));
      }
      const end = seg.points[seg.points.length - 1];
      if (!end || end[0] !== p.x || end[1] !== p.y) {
        seg.points.push([p.x, p.y]);
        seg.tip = tip;
      }
    },
  });
  const note = (t: number, at: Point, ...events: EventPart[]) => {
    for (const e of events) logged({id: `demo${++ids}`, t, job_id: job?.id, session_id: job?.session, x: at.x, y: at.y, ...e});
  };

  const activeRun = () => detour?.run ?? job?.run ?? null;
  const activeLeg = () => {
    const run = activeRun();
    return run ? (run.legs[run.at] ?? null) : null;
  };
  // window.mowbiteDemoAtObstacle: MowBite OS stands in front of an obstacle until it's gone
  const atObstacle = () => demoOn('Os') && !!demoFlags().mowbiteDemoAtObstacle;
  const state = (): State => {
    if (rec) return 'AREA_RECORDING';
    if (manual) return MANUAL_MOWING;
    if (parked) return 'IDLE';
    if (paused || last < pausedUntil) return 'PAUSED';
    const s = activeLeg()?.state ?? 'IDLE';
    if (s === 'MOWING' && atObstacle()) return 'PAUSED';
    // (OpenMower tells a job in an emergency stop as paused, it goes on by itself once that's reset)
    return s === 'MOWING' && latchedBits && !demoOn('Os') ? 'PAUSED' : s;
  };
  // what keeps it from something new, null while it waits: MowBite OS's calibration drive (idle by its state), else its state
  const busyWith = () => (osCalib?.running() ? 'calibrating' : state() === 'IDLE' ? null : state());
  // mower_logic stops the wheels and the blade while the fix is gone for longer than gps_timeout, the state stays
  const halted = () => gpsLost && !rec && (state() === 'MOWING' || state() === 'DOCKING');
  const blades = () => !latchedBits && !halted() && (!!rec?.blade || !!manual?.held || (!rec && !manual && !parked && state() !== 'PAUSED' && !!activeLeg()?.blades));

  function place() {
    // the stick drives it, or it stands where it gave up
    if (rec || manual || (parked && away)) return;
    const run = activeRun();
    const l = run?.legs[run.at];
    const d = dock();
    if (parked || !run || !l) {
      if (d) pose = {x: d.at.x, y: d.at.y, heading: dockedHeading(d)};
      return;
    }
    const at = pointAt(l, run.d, backsIn());
    pose = {x: at.p.x, y: at.p.y, heading: at.heading};
  }

  // started away from the station: no undocking, mowing from where it stands (OpenMower goes from idle straight to
  // mowing when it isn't docked)
  function fromHere(legs: Leg[]): Leg[] {
    if (!away || legs[0]?.state !== 'UNDOCKING') return legs;
    const [undock, next, ...rest] = legs;
    const events = (next?.events ?? []).filter((e) => e.type !== 'UNDOCKED' && e.type !== 'STATE');
    const out = leg([{x: pose.x, y: pose.y}, undock.pts[undock.pts.length - 1]], 'MOWING', false, -1, -1, {events: [{type: 'STATE', state: 'MOWING'}]});
    return next ? [out, {...next, events}, ...rest] : [out];
  }

  function newJob(t: number, id = `demo${Math.round(t).toString(36)}`): number {
    const legs = fromHere(buildRoute(map, ros));
    if (!legs.length) return 0;
    job = {id, session: `${id}-s`, run: {legs, at: 0, d: 0}};
    jobs.unshift({job_id: id, timestamp: Math.round(t)});
    parked = false;
    away = false;
    paused = false;
    return legs.reduce((s, l) => s + l.len, 0);
  }

  // MowBite OS (api 105): on the first lane it drives in the first area the demo leaves a stretch ahead of it out, then
  // mows it again once the area is done
  function leaveOutPiece(j: NonNullable<typeof job>, t: number) {
    if (!demoOn('Os') || j.piece?.mowed) return;
    const run = j.run;
    const l = run.legs[run.at];
    const area = run.legs.find((x) => x.area >= 0)?.area;
    const inArea = !!l && l.state === 'MOWING' && l.area === area;
    const where = l ? pointAt(l, run.d).p : pose;
    const a = mowAreas()[area ?? -1];
    if (!j.piece && l && inArea && !l.approach && l.path >= 1) {
      const first = Math.round((run.d + l.len * 0.1) * 100);
      const last = Math.min(Math.round(l.len * 100), first + Math.round(l.len * 30));
      if (last - first < 50) return;
      j.piece = {path: l.path, first, last, mowed: false};
      note(t, where, {
        type: 'PIECE_LEFT_OUT',
        area_id: a?.id ?? '',
        area_name: a?.properties.name ?? '',
        path: l.path,
        first,
        last,
        left_out: (last - first) / 100,
        retry: true,
        reason: 'POSITION_UNSTABLE',
        times: 2,
        severity: 'warning',
        resume: 'auto',
      });
    } else if (j.piece && !inArea) {
      j.piece.mowed = true;
      note(t, where, {type: 'PIECE_MOWED', area_id: a?.id ?? '', path: j.piece.path, first: j.piece.first, last: j.piece.last});
    }
  }

  // a run of a docking test with several ended, docked or not
  const testRun = (ok: boolean, reason?: string): EventPart[] =>
    dockTest && dockTest.of > 1
      ? [{type: 'DOCKING_TEST_RUN', run: dockTest.run, of: dockTest.of, ok, ...(reason && {reason}), severity: ok || reason === 'STOPPED' ? 'info' : 'error'}]
      : [];
  // a docking test's way in or out of the station
  const testDetour = (t: number, legs: Leg[]) => {
    detour = {id: `demo-test-${Math.round(t)}`, session: 'demo-test', run: {legs, at: 0, d: 0}, then: 'idle'};
  };

  function docked(t: number) {
    const d = dock();
    const series = dockTest && dockTest.of > 1 ? dockTest : null;
    const more = !!series && series.run < series.of && !!d;
    note(t, d?.at ?? pose, {type: 'DOCKED'}, ...testRun(true), ...(more ? [] : [{type: 'STATE', state: 'IDLE'}]));
    parked = !more;
    away = false;
    paused = false;
    dockTries = 0;
    if (!more) {
      dockTest = null;
      return;
    }
    // the next run of a docking test: out of the station and in again
    dockTest = {run: series!.run + 1, of: series!.of};
    const legs = [leg([d!.at, d!.out], 'DOCKING', false, -1, -1, {station: 'out'}), dockLeg(d!.out, d!)];
    testDetour(t, legs);
  }

  function leaveDock() {
    const d = dock()!;
    const f = 0.2 / dist(d.at, d.out);
    const out = {x: d.at.x + (d.out.x - d.at.x) * f, y: d.at.y + (d.out.y - d.at.y) * f};
    detour = {id: 'demo-leave', session: 'demo-leave', run: {legs: [undockLeg({at: d.at, out})], at: 0, d: 0}, then: 'idle'};
    parked = false;
    leaving = 'leaving';
    changed();
  }

  // idle where it is: undocking or docking gave up
  function gaveUp(t: number, ...events: EventPart[]) {
    leaving = null;
    note(t, pose, ...events, {type: 'STATE', state: 'IDLE'});
    detour = null;
    parked = true;
    away = true;
    paused = false;
    dockTries = 0;
    dockTest = null;
  }

  // a run of a docking test with several ended without docking, the test with it
  const runEnded = (reason: string) => testRun(false, reason);

  // a docking that doesn't take, while dockFails says so: DockingBehavior tries again docking_retry_count times, from in
  // front of the station after an approach that failed, backing out first after one on the station, then gives up
  function dockFailed(t: number): boolean {
    const fails = around.dockFails;
    const d = dock();
    if (!fails || fails.count <= 0 || !d) return false;
    around = {...around, dockFails: {...fails, count: fails.count - 1}};
    const reason = fails.at === 'approach' ? 'approach_failed' : 'dock_failed';
    dockTries++;
    if (fails.at === 'approach') pose = {x: d.out.x, y: d.out.y, heading: dockedHeading(d)};
    // a docking test with several runs ends with the first that fails
    const ended = runEnded(reason);
    if (dockTries > param('docking_retry_count') || ended.length) {
      gaveUp(t, {type: 'DOCKING_FAILED', reason, attempts: dockTries}, ...ended);
      return true;
    }
    note(t, pose, {type: 'DOCKING_RETRY', reason, attempts: dockTries});
    const legs =
      fails.at === 'approach'
        ? [dockLeg(d.out, d)]
        : [undockLeg(d), dockLeg(d.out, d, [{type: 'UNDOCKED'}, {type: 'STATE', state: 'DOCKING'}])];
    const who = detour ?? job;
    detour = {id: who?.id ?? `demo-home-${Math.round(t)}`, session: who?.session ?? 'demo-home', run: {legs, at: 0, d: 0}, then: 'idle'};
    if (job && job.run.at >= job.run.legs.length) job = null;
    parked = false;
    return true;
  }

  function step(meters: number, t: number) {
    const run = activeRun();
    const who = detour ?? job;
    // a job stopped for recording waits
    if (rec || parked || state() === 'PAUSED' || halted() || !run || !who) return;
    if (leaving === 'leaving' && demoFlags().mowbiteDemoPowerOff === 'waits') return;
    // undocking waits at its end for a fix, gps_wait_time long, then gives up
    const l = run.legs[run.at];
    if (l?.state === 'UNDOCKING' && !gpsGood() && run.d + meters >= l.len) {
      const left = Math.max(0, l.len - run.d - 1e-6);
      gpsWait += (meters - left) / speed;
      meters = left;
      if (gpsWait >= param('gps_wait_time')) {
        gpsWait = 0;
        pose = {...pose, ...pointAt(l, l.len).p};
        // a job's own undocking: the job goes on from in front of the station
        if (!detour && job) job.run = {legs: job.run.legs, at: run.at + 1, d: 0, entered: true};
        gaveUp(t, {type: 'UNDOCKING_FAILED', reason: 'no_gps'});
        return;
      }
    } else gpsWait = 0;
    const through = advance(run, meters, t, hooksFor(who.id, who.session), speed);
    const end = t + meters / speed;
    if (!detour && job) leaveOutPiece(job, end);
    if (!through) return;
    const ended = run.legs[run.legs.length - 1];
    if (ended?.state === 'DOCKING' && dockFailed(end)) return;
    if (detour) {
      const then = detour.then;
      detour = null;
      if (leaving === 'leaving') {
        gaveUp(end);
        leaving = 'left';
      } else if (then === 'idle' || !job) docked(end);
      else {
        const l = job.run.legs[job.run.at];
        const area = l && l.area >= 0 ? mowAreas()[l.area] : undefined;
        if (area) note(end, pose, {type: 'AREA', area_id: area.id, area_name: area.properties.name ?? ''});
        if (l?.blades) note(end, pose, {type: 'BLADES', enabled: true});
      }
      return;
    }
    docked(end);
    job = null;
  }

  // the mows of the last days, driven through in one go
  const history = (opts.start ?? 'mowing') === 'mowing';
  for (const daysAgo of history ? plannedDaysAgo(last) : []) {
    const t = dayStart(last, daysAgo, DEMO_PLAN.hour, DEMO_PLAN.minute);
    const length = newJob(t, `demo-job-${daysAgo}`);
    if (!length) continue;
    step(length + 1, t);
    mows.push({start: t, end: t + length / speed, planned: true});
  }
  // and today's, on its way
  if (history) {
    const t = last / 1000 - STARTED_AGO;
    if (newJob(t)) {
      step(speed * STARTED_AGO, t);
      battery = 1 - STARTED_AGO * DRAIN;
      mows.push({start: t, end: Infinity});
      temps.esc = 41;
      temps.motor = 46;
    }
  }
  place();

  // window.mowbiteDemoDataRollback: MowBite OS started on an older backup of its data, 'info' for one whose map hasn't
  // changed since. until the map is confirmed (data.rollback.confirm) no start is offered
  const rollbackFlag = demoOn('Os') && demoFlags().mowbiteDemoDataRollback;
  const started = Math.floor(last / 1000);
  let rollback = rollbackFlag
    ? {from: 8, to: 7, backup: 'before-rollback-8', backup_of: started - 3 * 86400, t: started - 600, confirm: rollbackFlag !== 'info'}
    : null;

  // window.mowbiteDemoSettingNotice: the reason an update of MowBite OS changed a setting with
  const noticeFlag = demoOn('Os') && demoFlags().mowbiteDemoSettingNotice;
  let notices = noticeFlag ? [{...(noticeFlag === 'AUTO_CONTINUE_ON' ? {setting: 'auto_continue', value: 1} : {setting: 'obstacle_mode', value: 3, before: 0}), reason: String(noticeFlag), t: started - 600}] : [];

  // all of them every time like a real mower, the state only switches them on and off
  const actions = () => {
    if (setup?.choosing()) return [];
    const s = state();
    const a = (id: string, name: string, on: boolean) => ({action_id: id, action_name: name, enabled: on ? 1 : 0});
    const idle = !busyWith();
    // (window.mowbiteDemoNoStart: why MowBite OS doesn't take a start)
    const noStart = updates?.firmware?.held() ? 'FIRMWARE_LOCKED' : demoOn('Os') && demoFlags().mowbiteDemoNoStart;
    // like MowingBehavior: the skips also while paused, they're done once it goes on, and on the way back to the job
    const mowing = (s === 'MOWING' || s === 'PAUSED') && detour?.then !== 'idle';
    return [
      a(ACTION.resetEmergency, 'Reset Emergency', true),
      {...a(ACTION.startMowing, 'Start Mowing', idle && !rollback?.confirm && !noStart), reason: noStart && idle ? String(noStart) : undefined},
      a(ACTION.startRecording, 'Start Area Recording', idle),
      // (OpenMower has it from 1.5.0 on)
      ...(demoFlags().mowbiteDemoNoResetJob ? [] : [a(ACTION.resetJob, 'Reset Job', idle && !!job)]),
      a(ACTION.pause, 'Pause', s === 'MOWING' || (s === 'PAUSED' && !paused && atObstacle())),
      a(ACTION.resume, 'Continue', s === 'PAUSED'),
      a(ACTION.goHome, 'Stop Mowing', s !== 'IDLE' && s !== 'DOCKING' && s !== 'UNDOCKING' && !rec && !manual),
      a(ACTION.abortUndocking, 'Stop Undocking', s === 'UNDOCKING'),
      ...(dockTestOn ? [a(ACTION.abortDocking, 'Stop Docking', s === 'DOCKING')] : []),
      a(ACTION.skipArea, 'Skip Area', mowing),
      a(ACTION.skipPath, 'Skip Path', mowing),
      ...recordingActions(),
    ];
  };
  // like AreaRecordingBehavior's: the station's second pose only once its first is taken, a line can be stopped, saved
  // or thrown away, an outline saved or thrown away, the blade by hand any time
  // (MowBite OS on a Tron lists the blade by hand and never offers it: mowing by hand is a mode of its own there)
  const osTron = () => demoOn('Os') && demoTron();
  const recordingActions = () => {
    const a = (step: string, name: string, on: boolean) => ({action_id: ACTION.recording(step), action_name: name, enabled: on ? 1 : 0});
    const r = rec;
    const line = !!r?.line;
    const dock = !!r?.dockFrom;
    const some = !!r && !dock && (line || !!r.outline);
    return [
      a('start_recording', 'Start Recording', !!r && !line && !dock),
      a('stop_recording', 'Stop Recording', line),
      a('finish_navigation_area', 'Save Navigation Area', some),
      a('finish_mowing_area', 'Save Mowing Area', some),
      a('exit_recording_mode', 'Exit', !!r && !dock),
      a('finish_discard', 'Discard', some),
      a('record_dock', 'Record Docking Point', !!r && !line && !r.outline),
      a('auto_point_collecting_enable', 'Enable Auto Points', line && !r!.auto),
      a('auto_point_collecting_disable', 'Disable Auto Points', line && r!.auto),
      a('collect_point', 'Collect Point', line && !r!.auto),
      ...(undoOn ? [a('undo_points', 'Undo Points', !!r?.line?.length)] : []),
      a('start_manual_mowing', 'Start Manual Mowing', !!r && !r.blade && !osTron()),
      // window.mowbiteDemoBladeUnsaid: the blade turns, its action list doesn't say so yet
      a('stop_manual_mowing', 'Stop Manual Mowing', !!r && r.blade && !demoFlags().mowbiteDemoBladeUnsaid),
    ];
  };

  const robotState = () => {
    const s = state();
    const run = !rec && !detour && job && !parked ? job.run : null;
    const l = run?.legs[run.at];
    const onPath = !!l && l.area >= 0;
    const a = accuracy();
    return {
      battery_percentage: Math.min(1, Math.max(0, battery)),
      // like mower_logic: from the accuracy against max_position_accuracy, 0 once the fix is gone too long
      gps_percentage: gpsLost || a === null ? 0 : around.accuracy === undefined ? 0.92 : 1 - Math.min(1, a / maxAccuracy()),
      current_action_progress: 0,
      current_state: setup?.choosing() ? 'SETUP' : s,
      current_sub_state: subState(),
      current_area: onPath ? l.area : -1,
      current_path: onPath ? l.path : -1,
      current_path_index: onPath ? (l.approach ? 0 : Math.round(run!.d * 100)) : -1,
      ...(demoOn('Os') && {
        pause_reason: s !== 'PAUSED' ? '' : paused ? 'MANUAL' : atObstacle() ? 'OBSTACLE' : '',
        left_out: job?.piece && !job.piece.mowed ? [{path: job.piece.path, first: job.piece.first, last: job.piece.last, retry: true}] : [],
        retry: null,
        // (window.mowbiteDemoWaiting: what it waits for to go on or home by itself, in half an hour)
        waiting: demoFlags().mowbiteDemoWaiting ? {for: demoFlags().mowbiteDemoWaiting, since: started, from: started + 1800, until: started + 7200} : null,
        // (window.mowbiteDemoAnnounced: a drive announced, until the stop)
        announced: demoFlags().mowbiteDemoAnnounced && !latchedBits ? demoFlags().mowbiteDemoAnnounced : null,
        emergency_reason: latchedBits,
        // (window.mowbiteDemoHomeOnly: whether STOP or a lift was in the emergency)
        emergency_home_only: latchedBits ? (demoFlags().mowbiteDemoHomeOnly ?? 0) : 0,
        // (window.mowbiteDemoRearWatch: whether it looks behind itself backing out of a narrow strip)
        rear_watch: demoFlags().mowbiteDemoRearWatch ?? 'none',
      }),
      emergency: latchedBits ? 1 : 0,
      // (MowBite OS: by the contacts, full too)
      is_charging: powered() && (demoOn('Os') || battery < 0.999) ? 1 : 0,
      rain_detected: around.rain ? 1 : 0,
      ...(demoOn('Os') && {blade_running: blades() && !spinningUp() ? 1 : 0}),
      pose: {...pose, pos_accuracy: a ?? 99, heading_accuracy: 0.01, heading_valid: 1},
    };
  };
  // like AreaRecordingBehavior's
  const subState = () => {
    if (setup?.choosing()) return 'PLATFORM';
    if (setup?.driving()) return 'SETUP';
    if (osCalib?.running()) return CALIBRATING;
    // (window.mowbiteDemoPlanning: a job waiting for its lanes, like MowBite OS says it)
    if (demoFlags().mowbiteDemoPlanning && state() === 'MOWING') return 'PLANNING';
    if (!rec) return '';
    if (rec.dockFrom) return 'RECORD_DOCKING_POSITION';
    if (rec.line) return rec.outline ? 'RECORD_OBSTACLE' : 'RECORD_OUTLINE';
    return '';
  };

  const sensorInfos = () => demoSensorInfos(obstacles?.sight());
  const sensors = (): Record<string, string> => {
    const on = blades();
    const n = (v: number) => v.toFixed(6);
    // window.mowbiteDemoChargeCurrent: a charge current of its own, as with a firmware that charges harder
    const current = demoFlags().mowbiteDemoChargeCurrent;
    const all: Record<string, string> = {
      om_charge_current: n(typeof current === 'number' ? current : onContacts() && battery < 0.999 ? 1.25 + 0.03 * wobble(2) : 0),
      om_charge_state: onContacts() ? (battery < 0.9 ? 'CC' : battery < 0.999 ? 'CV' : 'Done') : 'Not Charging',
      om_gps_accuracy: n(accuracy() ?? 99),
      om_left_esc_temp: n(temps.esc + 0.4 * wobble(3)),
      om_mow_esc_temp: n(temps.esc + 2 + 0.4 * wobble(4)),
      om_mow_motor_current: n(on ? 1.1 + 0.25 * wobble(5) : 0),
      om_mow_motor_rpm: n(on ? 3050 + 45 * wobble(6) : 0),
      om_mow_motor_temp: n(temps.motor + 0.3 * wobble(7)),
      om_right_esc_temp: n(temps.esc + 0.8 + 0.4 * wobble(8)),
      om_v_battery: n(voltage() + (onContacts() && battery < 0.999 ? 0.5 : 0)),
      om_v_charge: n(onContacts() ? 32.1 + 0.02 * wobble(9) : 0),
      ...osSensorValues(obstacles?.sight()),
    };
    return Object.fromEntries(sensorInfos().flatMap(({sensor_id: id}) => (id in all ? [[id, all[id]]] : [])));
  };

  // a job that waits (charging, where it gave up) keeps its id like mower_logic's, only the session ends there
  const position = () => ({
    ...pose,
    attributes: {job_id: job && !rec ? job.id : '', session_id: job && !parked && !rec ? job.session : '', blades: blades()},
  });
  // the lines of the recording on the map, like OpenMower's overlay: the outline green, obstacles red, the line blue
  const overlay = () => ({
    polygons: rec
      ? [
          ...(rec.outline ? [{poly: rec.outline, is_closed: 1, line_width: 0.1, color: 'green'}] : []),
          ...rec.obstacles.map((o) => ({poly: o, is_closed: 1, line_width: 0.1, color: 'red'})),
          ...(rec.line ? [{poly: rec.line, is_closed: 0, line_width: 0.1, color: 'blue'}] : []),
        ]
      : [],
  });
  // the state the setup program last heard of
  let setupSaw: State | null = null;
  const mapText = () => JSON.stringify(closedRings(map));
  const send = {
    overlay: () => deliver(TOPIC.mapOverlay, JSON.stringify(overlay())),
    map: () => deliver(TOPIC.map, mapText()),
    actions: () => deliver(TOPIC.actions, JSON.stringify(actions())),
    state: () => {
      deliver(TOPIC.robotState, JSON.stringify(robotState()));
      if (state() === setupSaw) return;
      setupSaw = state();
      setup?.stateChanged();
    },
    position: () => deliver(TOPIC.position, JSON.stringify(position())),
    calib: () => {
      if (!calib) return;
      calibSaid = JSON.stringify({
        ...calib.counts.progress(),
        ...(calibResult?.based_on ?? {}),
        phase: calib.phase,
        ready: !!calibResult?.ready,
        error: null,
        mode: calib.mode,
        need: CALIB_NEED[calib.mode],
        // (the demo's receiver always has its fix)
        ...(calib.phase === 'recording' ? {rtk: {fixed: true, accuracy: 0.021}} : {}),
      });
      deliver(TOPIC.plannerCalib, calibSaid);
    },
    sensors: () => Object.entries(sensors()).forEach(([id, v]) => deliver(`sensors/${id}/data`, v)),
  };
  // after anything that changes what the mower does
  // the container's watch over recording mode's blade (docker/bladewatch.awk): the last word of the page that switched it
  // on, and whose blade went off without it. by the real time, the page speaks in it too while the demo is driven ahead.
  // window.mowbiteDemoKeepLost: the words get lost on the way
  let kept: {id: string; at: number} | null = null;
  let taken = '';
  const bladeWatch = () => {
    if (!kept || !rec?.blade || Date.now() - kept.at <= BLADE_AWAY_MS) return;
    rec.blade = false;
    taken = JSON.stringify({id: kept.id});
    kept = null;
    send.actions();
    deliver(TOPIC.bladeOff, taken);
  };

  // the blade of mowing by hand off for good, its token gone
  function handOff(t: number, reason: string) {
    if (!manual?.held) return;
    manual.held = null;
    note(t, pose, {type: 'MANUAL_BLADE_OFF', reason});
  }

  // window.mowbiteDemoHandLease: seconds the blade waits for alive, for click tests that switch it on as another phone
  const handLease = () => Number(demoFlags().mowbiteDemoHandLease) || HAND.lease_s;
  // window.mowbiteDemoHandSpinUp: seconds the blade of mowing by hand turns before it's measured as running
  const spinningUp = () => {
    const s = Number(demoFlags().mowbiteDemoHandSpinUp) || 0;
    return s > 0 && !!manual?.held && last - manual.held.onAt < s * 1000;
  };

  // a call of mowing by hand turned down, the way MowBite OS answers it
  function refuseHand(reason: string, extra: Record<string, unknown> = {}): never {
    const data = {event: MANUAL_REFUSED, reason, state: state(), ...extra};
    throw Object.assign(new Error(`Refused: ${reason}`), {code: -32600, data});
  }

  const changed = () => {
    place();
    send.actions();
    send.state();
    send.position();
  };

  // always: also when it's on its way home already, the way there may be another one now
  function sendHome(reason?: string, always = false) {
    if (parked || !job || (!always && activeLeg()?.state === 'DOCKING')) return;
    paused = false;
    skipLater = null;
    const events: EventPart[] = [...(reason ? [{type: 'DOCKING', reason}] : []), {type: 'STATE', state: 'DOCKING'}, {type: 'BLADES', enabled: false}];
    detour = {id: job.id, session: job.session, run: {legs: homeLegs(pose, map, events), at: 0, d: 0}, then: 'idle'};
  }

  // on to the next leg that's the way to another path (or another area, or home)
  function skip(wholeArea: boolean) {
    if (!job || (detour && detour.then !== 'resume') || parked) return;
    const run = job.run;
    const here = run.legs[run.at];
    if (!here || here.area < 0) return;
    const next = run.legs.findIndex(
      (l, i) => i > run.at && (l.approach || l.state === 'DOCKING') && (l.area !== here.area || (!wholeArea && l.path !== here.path)),
    );
    if (next < 0) return;
    detour = null;
    const l = run.legs[next];
    const target = l.pts[l.pts.length - 1];
    const way = clear([pose, ...via(pose, target, map), target], obstaclesOf(map));
    run.legs[next] = leg(way, l.state, l.blades, l.area, l.path, {approach: l.approach, events: l.events});
    run.at = next;
    run.d = 0;
    run.entered = false;
    paused = false;
  }

  function act(id: string) {
    const t = last / 1000;
    const s = state();
    const idle = !busyWith();
    // (a drive announced is called off by any of the stopping calls)
    if (demoFlags().mowbiteDemoAnnounced && (id === ACTION.pause || id === ACTION.goHome || id === ACTION.abortDocking || id === ACTION.abortUndocking)) {
      demoFlags().mowbiteDemoAnnounced = null;
      return changed();
    }
    if (id === ACTION.startMowing && idle) {
      const d = dock();
      if (job && d) {
        // back to where the job stopped
        const l = job.run.legs[job.run.at];
        const to = l ? pointAt(l, job.run.d).p : d.out;
        const legs = fromHere([
          undockLeg(d),
          leg(clear([d.out, ...via(d.out, to, map), to], obstaclesOf(map)), 'MOWING', false, -1, -1, {
            events: [{type: 'UNDOCKED'}, {type: 'STATE', state: 'MOWING'}],
          }),
        ]);
        detour = {id: job.id, session: job.session, run: {legs, at: 0, d: 0}, then: 'resume'};
        parked = false;
        away = false;
        mows.push({start: t, end: Infinity});
      } else if (newJob(t)) mows.push({start: t, end: Infinity});
    } else if (id === ACTION.pause && (s === 'MOWING' || atObstacle())) {
      // the pause stays inside MowingBehavior: no STATE, only the blade
      paused = true;
      note(t, pose, {type: 'BLADES', enabled: false});
    } else if (id === ACTION.resume && s === 'PAUSED') {
      paused = false;
      if (activeLeg()?.blades) note(t, pose, {type: 'BLADES', enabled: true});
      if (skipLater !== null) skip(skipLater);
      skipLater = null;
    } else if (id === ACTION.goHome && s !== 'UNDOCKING' && !manual) sendHome('Manual pause');
    else if (id === ACTION.abortUndocking && s === 'UNDOCKING') gaveUp(t);
    // (MowBite OS's: idle where it is, a docking test ends with it)
    else if (id === ACTION.abortDocking && dockTestOn && s === 'DOCKING') gaveUp(t, ...runEnded('STOPPED'));
    else if ((id === ACTION.skipArea || id === ACTION.skipPath) && s === 'PAUSED') skipLater = id === ACTION.skipArea || !!skipLater;
    else if (id === ACTION.skipArea && s === 'MOWING') skip(true);
    else if (id === ACTION.skipPath && s === 'MOWING') skip(false);
    else if (id === ACTION.resetJob && idle && job) {
      note(t, pose, {type: 'JOB_RESET'});
      job = null;
    } else if (id === ACTION.resetEmergency) {
      if (latchedBits && refusal) {
        note(t, pose, {type: 'EMERGENCY_RESET_REFUSED', ...refusal});
      } else {
        // mower_logic says so when it lets go of a stop it latched itself
        if (latchedBits & OWN_BITS) note(t, pose, {type: 'EMERGENCY', emergency: false, reason: 0});
        latchedBits = 0;
        setup?.emergencyChanged();
      }
    } else if (id === ACTION.startRecording && idle) {
      rec = {outline: null, obstacles: [], line: null, dockFrom: null, auto: true, blade: false};
      parked = false;
      paused = false;
      note(t, pose, {type: 'STATE', state: 'AREA_RECORDING'});
    } else if (!rec || !id.startsWith(ACTION.recording('')) || !record(id.slice(ACTION.recording('').length), t)) return;
    send.overlay();
    changed();
  }

  // a step of the recording, false when it isn't one now
  function record(step: string, t: number): boolean {
    const r = rec!;
    const here = {x: pose.x, y: pose.y};
    // the line stopped: the outline, or once there is one an obstacle in it. too short a line is dropped, one with only its
    // first point drops the whole area like on OpenMower
    const close = () => {
      const line = r.line;
      r.line = null;
      if (line && line.length === 1) {
        r.outline = null;
        r.obstacles = [];
      }
      if (!line || line.length < 3) return;
      if (r.outline) r.obstacles.push(line);
      else r.outline = line;
    };
    if (step === 'start_recording' && !r.line && !r.dockFrom) r.line = [here];
    else if (step === 'stop_recording' && r.line) close();
    else if (step === 'collect_point' && r.line) r.line.push(here);
    else if (step === 'auto_point_collecting_enable') r.auto = true;
    else if (step === 'auto_point_collecting_disable') r.auto = false;
    else if ((step === 'finish_mowing_area' || step === 'finish_navigation_area') && !r.dockFrom) {
      close();
      if (r.outline) {
        const id = `demo-recorded-${++recorded}`;
        const type = step === 'finish_mowing_area' ? 'mow' : 'nav';
        const obstacles = r.obstacles.map((o, i) => ({id: `${id}-${i + 1}`, properties: {name: '', type: 'obstacle'}, outline: o}));
        backups?.keep('recording');
        map = {...map, areas: [...map.areas, {id, properties: {name: '', type}, outline: r.outline}, ...obstacles]};
        plans.clear();
        send.map();
      }
      r.outline = null;
      r.obstacles = [];
    } else if (step === 'finish_discard') {
      r.line = null;
      r.outline = null;
      r.obstacles = [];
    } else if (step === 'record_dock' && !r.line && !r.outline) {
      // first in front of the station, then on its contacts: the way between is the way in
      if (!r.dockFrom) r.dockFrom = here;
      else {
        const heading = Math.atan2(here.y - r.dockFrom.y, here.x - r.dockFrom.x);
        backups?.keep('dock');
        map = {...map, docking_stations: [{id: map.docking_stations[0]?.id ?? 'demo-dock', position: here, heading}]};
        setup?.dockRecorded();
        r.dockFrom = null;
        send.map();
      }
    } else if (step === 'start_manual_mowing') {
      r.blade = !osTron();
      if (kept && Date.now() - kept.at > BLADE_AWAY_MS) kept = null;
    } else if (step === 'stop_manual_mowing') {
      kept = null;
      // window.mowbiteDemoBladeDeaf: so many of them get lost on the way
      const flags = demoFlags();
      const deaf = Number(flags.mowbiteDemoBladeDeaf) || 0;
      if (deaf > 0) {
        flags.mowbiteDemoBladeDeaf = deaf - 1;
        return false;
      }
      r.blade = false;
    } else if (step === 'exit_recording_mode' && !r.dockFrom) {
      // nothing saved that wasn't: what's open is gone. on the station it stays there, else it drives home
      rec = null;
      stick = {vx: 0, vz: 0, at: -Infinity};
      const d = dock();
      const legs = d && Math.hypot(pose.x - d.at.x, pose.y - d.at.y) > 0.6 ? homeLegs(pose, map, [{type: 'STATE', state: 'DOCKING'}]) : [];
      if (legs.length) detour = {id: `demo-home-${Math.round(t)}`, session: 'demo-home', run: {legs, at: 0, d: 0}, then: 'idle'};
      else docked(t);
    } else return false;
    return true;
  }

  // driven with the stick in recording mode, a point every 10 cm on the line with auto points
  function drive(from: number, to: number) {
    if (!rec && !manual) return;
    // (with the blade of mowing by hand never faster than its configuration says)
    const vx = manual?.held ? Math.max(-HAND.max_reverse, Math.min(HAND.max_forward, stick.vx)) : stick.vx;
    let left = Math.max(0, (Math.min(to, stick.at + 1000) - Math.max(from, stick.at)) / 1000);
    while (left > 0) {
      const h = Math.min(0.05, left);
      pose.heading = Math.atan2(Math.sin(pose.heading + stick.vz * h), Math.cos(pose.heading + stick.vz * h));
      pose.x += Math.cos(pose.heading) * vx * h;
      pose.y += Math.sin(pose.heading) * vx * h;
      left -= h;
    }
    const line = rec?.line;
    const end = line?.[line.length - 1];
    if (line && rec?.auto && (!end || Math.hypot(pose.x - end.x, pose.y - end.y) >= 0.1)) {
      line.push({x: pose.x, y: pose.y});
      send.overlay();
    }
  }

  const utcDay = (t: number) => new Date(t * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  let cameras = demoOn('Cameras') ? demoCameras(deliver) : null;
  const talk = demoOn('Talk') ? demoTalk(deliver) : null;
  const updates = demoOn('Updates') ? demoUpdates((topic, text) => {
    deliver(topic, text);
    if (demoOn('UpdateStep')) setup?.again();
  }, {emergency: () => latchedBits !== 0, changed}) : null;
  const host = demoOn('Host')
    ? demoHost(
        deliver,
        () => ({idle: state() === 'IDLE', emergency: latchedBits !== 0, charging: powered(), leave: leaving}),
        updates?.methods ?? {},
        (e) => note(last / 1000, pose, e),
        leaveDock,
      )
    : null;
  const planner = demoOn('Planner') ? demoPlanner(() => job !== null, (params) => methods[RPC.areaPlan](params), () => map.areas) : null;
  const login = opts.login
    ? opts.login(deliver, {
        atRest: () => state() === 'IDLE',
        note: (...events) => note(last / 1000, pose, ...events),
        call(method, params) {
          const call = methods[method] ?? host?.boxMethods[method];
          if (!call) throw Object.assign(new Error(`Method "${method}" not found`), {code: -32601});
          return call(params);
        },
      })
    : null;
  const geometry = demoOn('Geometry') ? demoGeometry(() => !!job, () => setup?.again()) : null;
  const geometryNow = () => (geometry ? (geometry.methods[RPC.geometry]({}) as {version: number}) : null);
  if (demoOn('Calibration'))
    osCalib = demoOsCalib({
      now: () => last / 1000,
      pose: () => pose,
      move: (p) => (pose = p),
      busy: busyWith,
      emergency: () => latchedBits !== 0,
      onContacts,
      sizes: () => geometry?.values() ?? platformSizes(),
      version: () => geometryNow()?.version ?? 0,
      fixed: () => geometry?.fixed() ?? [],
      setSizes: (settings) => {
        if (!geometry) throw new Error('The demo has no sizes (Geometry)');
        return geometry.methods[RPC.geometrySet]({version: geometryNow()!.version, settings}) as {version: number};
      },
      geometry: geometryNow,
      applied: (ok) => setup?.calibrated(ok),
      note: (...events) => note(last / 1000, pose, ...events),
      changed,
    });
  const putMap = (m: MowerMap) => {
    map = openRings({...m, docking_stations: m.docking_stations ?? []});
    plans.clear();
    // the plan it's driving is of the old map: home, and the job is gone. one waiting (idle, recording) keeps it like mower_logic
    if (job && !parked && !rec) {
      sendHome(undefined, true);
      note(last / 1000, pose, {type: 'JOB_RESET'});
      job = null;
    }
    send.map();
    changed();
  };
  // MowBite OS's backups of the map (window.mowbiteDemoBackups)
  const datum = {lat: DEMO_PARAMS['/ll/services/gps/datum_lat'] as number, lon: DEMO_PARAMS['/ll/services/gps/datum_long'] as number};
  const backups = demoOn('Backups') ? demoBackups({text: mapText, now: () => last / 1000, datum, idle: () => state() === 'IDLE', put: putMap}) : null;
  const methods: Record<string, (params: unknown) => unknown> = {
    [RPC.methods]: () => Object.keys(methods).sort(),
    [RPC.replaceMap]: (params) => {
      const next = Array.isArray(params) ? params[0] : params;
      if (!next || !Array.isArray((next as MowerMap).areas)) throw new Error('not a map');
      backups?.keep('app');
      putMap(next as MowerMap);
      return 'ok';
    },
    [RPC.eventDays]: () => [...new Set(log.map((e) => utcDay(e.t)))].sort().reverse(),
    [RPC.events]: (params) => {
      if (demoEventsAnswer() === 'never') return new Promise(() => {});
      if (demoEventsAnswer() === 'fails') throw new Error('no answer');
      const date = (params as {date?: string})?.date;
      return log.filter((e) => utcDay(e.t) === date).sort((a, b) => a.t - b.t);
    },
    [RPC.jobs]: () => jobs,
    [RPC.jobTrack]: (params) => {
      const segs = tracks.get((params as {job_id?: string})?.job_id ?? '') ?? [];
      return {segments: segs.map(({attributes, started_at, points}) => ({attributes, started_at, points})), buffer: []};
    },
    [RPC.areaPlan]: (params) => {
      const req = (params ?? {}) as {area_id?: string; outline?: Point[]; obstacles?: Point[][]} & MapArea['properties'];
      const {area_id, outline, obstacles, ...properties} = req;
      if (area_id) {
        const area = map.areas.find((a) => a.id === area_id);
        if (!area) throw new Error(`no area ${area_id}`);
        // what's asked goes over the area's own
        const asked = {...area, properties: {...area.properties, ...properties}};
        const paths = Object.keys(properties).length ? areaPaths(asked, obstaclesOf(map), ros) : pathsOf(area);
        return answer(paths, plannedAngle(asked, ros), area.id);
      }
      if (!Array.isArray(outline) || outline.length < 3) throw new Error('at least 3 outline points');
      const drawn = {outline: openRing(outline), properties};
      return answer(areaPaths(drawn, (obstacles ?? []).map(openRing), ros), plannedAngle(drawn, ros));
    },
    // (with the lines a click test adds, window.mowbiteDemoLog)
    [RPC.logs]: (params) => {
      const {since = 0, limit = 1000} = (params ?? {}) as {since?: number; limit?: number};
      const lines = [...rosLog, ...((demoFlags().mowbiteDemoLog as typeof rosLog | undefined) ?? [])];
      return lines.filter((l) => l.t > since).sort((a, b) => a.t - b.t).slice(-limit);
    },
    [RPC.plannerCalibCheck]: () => {
      const busy = calib?.phase === 'recording' ? 'a calibration is recorded already' : calib?.phase === 'evaluating' ? 'the last calibration is being evaluated' : null;
      return {ok: !busy, problems: busy ? [{reason: 'BUSY', message: busy}] : [], rtk: {fixed: true, accuracy: 0.021}};
    },
    [RPC.plannerCalibStart]: (params) => {
      const mode = (params as {mode?: string})?.mode;
      if (mode !== 'joystick' && mode !== 'mow') throw new Error('mode must be one of joystick, mow');
      if (calib?.phase === 'evaluating') throw new Error('the last calibration is being evaluated');
      if (calib?.phase === 'recording') throw new Error('a calibration is recorded already');
      calib = {mode, counts: calibCounts(CALIB_NEED[mode]), phase: 'recording', at: last, job: false};
      calibResult = null;
      send.calib();
      return {ok: true};
    },
    [RPC.plannerCalibStop]: () => {
      if (calib?.phase !== 'recording') throw new Error('no calibration is recorded');
      calibEnd();
      return {ok: true};
    },
    [RPC.plannerCalibResult]: () => {
      if (calib?.phase === 'recording') throw new Error('the calibration is still recorded');
      if (calib?.phase === 'evaluating') throw new Error('the calibration is being evaluated');
      if (!calibResult) throw new Error('no calibration recorded');
      return calibResult;
    },
    // any of mower_logic's numbers and switches, kept until the demo is opened again. the next plan uses them
    [RPC.setParams]: (request) => {
      const wanted = (request as {params?: Record<string, unknown>})?.params;
      if (!wanted || typeof wanted !== 'object' || !Object.keys(wanted).length) throw new Error('Expected {"params": {name: value, ...}}');
      // MowBite OS's own names too, answered by OpenMower's like its bridge by default
      const took: Record<string, unknown> = {};
      for (const [name, v] of Object.entries(wanted)) {
        const om = name.startsWith(OWN_LOGIC) ? PARAM.mowerLogic(name.slice(OWN_LOGIC.length)) : name;
        if (!om.startsWith('/mower_logic/')) throw new Error(`No dynamic_reconfigure server found for ${name}`);
        if (typeof v !== 'number' && typeof v !== 'boolean') throw new Error(`${name} must be a number or a bool`);
        took[om] = v;
      }
      Object.assign(ros, took);
      obstacles?.paramsChanged();
      plans.clear();
      deliver(TOPIC.params, rosParams());
      return took;
    },
    // answers as MowBite OS for the click tests of its texts, with the newest api the app is built for (or
    // window.mowbiteDemoOsApi), on the platform window.mowbiteDemoPlatform names, updated the way
    // window.mowbiteDemoUpdatePath names
    ...(demoOn('Os') && {
      // (window.mowbiteDemoScheduleOff: its schedule before the setup is through)
      ...(demoFlags().mowbiteDemoScheduleOff
        ? {
            [RPC.scheduleGet]: () => ({
              version: 1,
              available: false,
              reason: 'platform_off',
              clock_ok: true,
              clock_reason: null,
              schedule: {enabled: 0, min_battery: 0, skip_rain: 0, skip_forecast: 0, forecast_hours: 0, skip_cold: 0, min_temp: 0, tz: 'Europe/Berlin', plans: [], pause: null},
              sun: null,
            }),
          }
        : {}),
      [RPC.systemStats]: systemStats,
      [RPC.systemInfo]: () => ({
        name: MOWBITE_OS,
        version: '0.0.0',
        platform: setup?.choosing() ? '' : ((demoFlags().mowbiteDemoPlatform as string | undefined) ?? 'demo'),
        api: osApi(),
        ...(demoFlags().mowbiteDemoBladeHeight ? {blade_height: {min_mm: 30, max_mm: 90, default_mm: 50}} : {}),
        ...(demoFlags().mowbiteDemoUpdatePath ? {update_path: demoFlags().mowbiteDemoUpdatePath} : {}),
        data_rollback: rollback,
        setting_notices: notices,
      }),
      [RPC.settingsNoticeConfirm]: (params: unknown) => {
        const {setting, reason} = params as {setting: string; reason: string};
        const gone = notices.find((n) => n.setting === setting && n.reason === reason);
        notices = notices.filter((n) => n !== gone);
        if (gone) deliver(TOPIC.events, JSON.stringify({...gone, id: `notice${last}`, t: last / 1000, type: 'SETTING_CHANGED', what: 'confirmed', severity: 'info', resume: 'auto'}));
        return {removed: !!gone};
      },
      [RPC.dataRollbackConfirm]: () => {
        const released = !!rollback;
        rollback = null;
        if (released) {
          const confirmed = {id: `rollback${last}`, t: last / 1000, type: 'DATA_ROLLBACK', what: 'confirmed', severity: 'info', resume: 'auto'};
          deliver(TOPIC.events, JSON.stringify(confirmed));
          send.actions();
        }
        return {released};
      },
    }),
    // window.mowbiteDemoBladeHeight: a platform that sets the cutting height, also for each area
    ...(demoOn('Os') &&
      !!demoFlags().mowbiteDemoBladeHeight && {
        [RPC.areaProperties]: () => ['mowable', 'mow_around', 'angle_min', 'angle_max', 'mow_height_mm'],
      }),
    ...(demoOn('Lights') && demoLights()),
    ...live?.methods,
    ...(demoOn('Sounds') && demoSounds()),
    ...(demoOn('Count') && demoCount()),
    ...(demoOn('Os') && demoAlarm(() => (state() !== 'IDLE' ? null : onContacts() ? 'dock' : 'garden'))),
    ...(demoOn('Os') && demoDocking()),
    // (only its host calls it)
    ...(!!demoFlags().mowbiteDemoPowerOff && demoFlags().mowbiteDemoPowerOff !== 'old' && {[RPC.undockingStart]: () => ({})}),
    ...(demoOn('Os') && demoBack()),
    ...geometry?.methods,
    ...osCalib?.methods,
    ...(demoOn('Ntrip') && demoNtrip(state, () => setup?.corrected())),
    ...setup?.methods,
    ...incidents?.methods,
    ...(dockTestOn && {
      // from idle off the station straight onto it by the dock camera, runs times in a row
      [RPC.dockingTest]: (params: unknown) => {
        const runs = (params as {runs?: unknown})?.runs ?? 1;
        if (typeof runs !== 'number' || !Number.isInteger(runs) || runs < 1 || runs > DOCK_TEST_RUNS)
          throw new Error(`runs: 1 to ${DOCK_TEST_RUNS}`);
        const d = dock();
        if (state() !== 'IDLE' || !away || !d) throw new Error('the docking test starts idle in front of the station');
        const t = last / 1000;
        note(t, pose, {type: 'DOCKING', reason: 'TEST', severity: 'info'}, {type: 'STATE', state: 'DOCKING'});
        dockTest = {run: 1, of: runs};
        // mowbiteDemoDockTestFails: so many of its dockings don't take
        const fails = demoFlags().mowbiteDemoDockTestFails;
        if (typeof fails === 'number') around = {...around, dockFails: {count: fails, at: 'dock'}};
        testDetour(t, [dockLeg({x: pose.x, y: pose.y}, d)]);
        parked = false;
        changed();
        return {state: 'DOCKING', sub_state: ''};
      },
      // home from idle off the station by the map; turned down like MowBite OS, window.mowbiteDemoHomeRefuse names a reason
      [RPC.dockingStart]: (params: unknown) => {
        const t = last / 1000;
        const s = state();
        const flag = demoFlags().mowbiteDemoHomeRefuse;
        const busy = busyWith();
        // the first that holds refuses it
        const [why] = [
          ...(typeof flag === 'string' ? [{reason: flag, message: `Refused: ${flag}`}] : []),
          ...(busy ? [{reason: 'BUSY', message: `The mower is busy: ${busy}`}] : []),
          ...(onContacts() ? [{reason: 'ALREADY_THERE', message: 'The mower is on the docking station already'}] : []),
          ...(latchedBits ? [{reason: 'EMERGENCY', message: 'Emergency: reset it first'}] : []),
          ...(!dock() ? [{reason: 'NO_DOCK', message: 'The map has no docking station: record it first'}] : []),
        ];
        if (why) {
          const quiet = why.reason === 'ALREADY_THERE' || why.reason === 'BUSY';
          const refused = {...why, ...(why.reason === 'BUSY' && {state: busy ?? s}), severity: quiet ? 'info' : 'warning'};
          note(t, pose, {type: 'DRIVE_REFUSED', ...refused});
          const data = {event: 'DRIVE_REFUSED', state: s, sub_state: subState(), ...refused, event_id: `demo${ids}`};
          throw Object.assign(new Error(why.message), {code: -32600, data});
        }
        const client = (params as {client?: unknown})?.client;
        note(t, pose, {type: 'DOCKING', reason: 'MANUAL', ...(typeof client === 'string' && {client}), severity: 'info'}, {type: 'STATE', state: 'DOCKING'});
        detour = {id: `demo-home-${Math.round(t)}`, session: 'demo-home', run: {legs: homeLegs(pose, map, []), at: 0, d: 0}, then: 'idle'};
        parked = false;
        changed();
        return {state: 'DOCKING', sub_state: ''};
      },
    }),
    // mowing by hand as a mode (lib/manualMowing): entered from idle, the blade by its own calls with a token it lasts
    // as long as alive comes, off taken any time. window.mowbiteDemoManualOff: 'refuse' turns blade off down, 'deaf'
    // takes it and leaves the blade on, 'lost' never answers it
    ...(osTron() && {
      [MANUAL.start]: () => {
        if (osCalib?.running()) refuseHand('BUSY', {state: 'calibrating'});
        if (manual) refuseHand('ALREADY_THERE');
        if (state() !== 'IDLE') refuseHand('BUSY');
        if (latchedBits) refuseHand('EMERGENCY');
        manual = {held: null};
        stick = {vx: 0, vz: 0, at: -Infinity};
        note(last / 1000, pose, {type: 'STATE', state: MANUAL_MOWING});
        changed();
        return {state: MANUAL_MOWING};
      },
      [MANUAL.stop]: () => {
        if (!manual) refuseHand('NOT_MANUAL');
        handOff(last / 1000, 'STOP');
        manual = null;
        stick = {vx: 0, vz: 0, at: -Infinity};
        // idle where it stands, docked again on the station's contacts
        parked = true;
        away = dist(pose, seat) > 0.05;
        note(last / 1000, pose, {type: 'STATE', state: 'IDLE'});
        changed();
        return {state: state()};
      },
      [MANUAL.bladeOn]: () => {
        if (!manual) refuseHand('NOT_MANUAL');
        if (latchedBits) refuseHand('EMERGENCY');
        if (onContacts()) refuseHand('BLADE_NOT_ALLOWED', {cause: 'dock_contact'});
        if (manual.held) refuseHand('BLADE_HELD');
        const token = `demo-blade-${++tokens}`;
        manual.held = {token, onAt: last, aliveAt: last, movedAt: last};
        note(last / 1000, pose, {type: 'MANUAL_BLADE_ON'});
        changed();
        return {token, ...HAND, lease_s: handLease()};
      },
      [MANUAL.alive]: (params: unknown) => {
        const held = manual?.held;
        if (!held || held.token !== (params as {token?: unknown})?.token) refuseHand('BLADE_TOKEN_EXPIRED');
        held.aliveAt = last;
        return {};
      },
      [MANUAL.bladeOff]: () => {
        const flag = demoFlags().mowbiteDemoManualOff;
        if (flag === 'lost') return new Promise(() => {});
        if (flag === 'refuse') throw new Error('The blade motor does not answer');
        if (flag !== 'deaf') handOff(last / 1000, 'REQUESTED');
        changed();
        return {blade_wanted: blades()};
      },
    }),
    ...updates?.methods,
    ...host?.methods,
    // MowBite OS deleting events and tracks, counted in files (a day, a track), the running job's track stays
    ...(demoOn('Erase') && {
      [RPC.eventsDelete]: (params: unknown) => {
        const date = (params as {date?: string})?.date;
        const days = new Set(log.map((e) => utcDay(e.t)).filter((d) => !date || d === date));
        for (let i = log.length - 1; i >= 0; i--) if (days.has(utcDay(log[i].t))) log.splice(i, 1);
        return {deleted: days.size};
      },
      [RPC.jobTrackDelete]: (params: unknown) => {
        const id = (params as {job_id?: string})?.job_id;
        const gone = new Set(jobs.map((j) => j.job_id).filter((j) => (id ? j === id : j !== job?.id)));
        for (let i = jobs.length - 1; i >= 0; i--) if (gone.has(jobs[i].job_id)) jobs.splice(i, 1);
        gone.forEach((j) => tracks.delete(j));
        return {deleted: gone.size};
      },
    }),
    ...planner?.methods,
    ...login?.methods,
    ...cameras?.methods,
    // what goes only over the app's own branch, named whether the login is set or not
    ...(talk && {[RPC.appMethods]: () => Object.keys(talk.methods)}),
    ...obstacles?.methods,
    ...backups?.methods,
    ...(demoOn('Expert') && demoSensorMethods(sensorInfos, sensors, () => last / 1000)),
    ...(frameOn && {
      [RPC.mapFrameConfirm]: (params: unknown) => {
        const {id, as, expected_sha256} = params as {id: string; as: FrameAnswer; expected_sha256: string};
        if (expected_sha256 !== sha256Js(new TextEncoder().encode(mapText()))) throw new Error('map changed meanwhile');
        if (!openParts(map).some((p) => p.id === id)) throw new Error('NOT_OPEN');
        const moves = as === 'driven';
        backups?.keep('frame');
        map = {
          ...map,
          areas: map.areas.map((a) => (a.id !== id ? a : {...a, frame_open: undefined, ...(moves && {outline: a.frame_open!.points!})})),
          docking_stations: map.docking_stations.map((d) =>
            d.id !== id ? d : {...d, frame_open: undefined, ...(moves && {position: d.frame_open!.position!, heading: d.frame_open!.heading!})},
          ),
        };
        send.map();
        changed();
        return {open: openParts(map).map((p) => p.id)};
      },
    }),
    ...(undoOn && {
      // points off the end of the open line until that much of it is gone. the mower stays where it is, auto points
      // go off
      [RPC.recordingUndo]: (params: unknown) => {
        const meters = (params as {meters?: unknown})?.meters ?? 1;
        if (typeof meters !== 'number' || !(meters >= 0.1 && meters <= 50)) throw new Error('meters: 0.1 to 50');
        const line = rec?.line;
        if (!line?.length) throw new Error('no open line with points');
        for (let gone = 0; line.length && gone < meters; ) {
          const p = line.pop()!;
          const q = line[line.length - 1];
          if (q) gone += dist(p, q);
        }
        rec!.auto = false;
        send.overlay();
        changed();
        return {points: line.length};
      },
    }),
  };
  const answer = (paths: Path[], angle: number, id?: string) => {
    const warnings = planner?.warnings();
    return {
      ...(id ? {area_id: id} : {}),
      angle,
      ...(warnings?.length && {warnings}),
      paths: paths.map((p) => ({is_outline: p.outline, points: p.points.map((q) => [q.x, q.y]), pose_index: poseIndex(p.points)})),
    };
  };

  // a call answered to replyTo from table. gate: a refusal of the whole way, before the method counts
  function rpc(message: string, replyTo: string = TOPIC.rpcResponse, table = methods, gate?: () => object | undefined) {
    let req: {id?: string; method?: string; params?: unknown};
    try {
      req = JSON.parse(message);
    } catch {
      return;
    }
    const reply = (body: object) => setTimeout(() => deliver(replyTo, JSON.stringify({jsonrpc: '2.0', id: req.id, ...body})), 40);
    const shut = gate?.();
    if (shut) return reply({error: shut});
    const method = table[req.method ?? ''];
    if (!method) return reply({error: {code: -32601, message: `Method "${req.method}" not found`}});
    const inBox = login?.refusal(req.method ?? '');
    if (inBox) return reply({error: inBox});
    // a refusal of MowBite OS brings its own code and data, anything else is a bad param
    const failed = (e: unknown) => {
      const {code = -32602, data} = e as {code?: number; data?: object};
      reply({error: {code, message: e instanceof Error ? e.message : String(e), ...(data ? {data} : {})}});
    };
    try {
      // (a method that answers only when it ends gives a promise)
      Promise.resolve(method(req.params)).then((result) => reply({result}), failed);
    } catch (e) {
      failed(e);
    }
  }
  // the app's own branch counts only with the login set
  const branchShut = () =>
    login && login.hooks.inspect().state !== 'set'
      ? {code: -32600, message: 'the login is not set', data: {event: 'REQUEST_REFUSED', reason: 'LOGIN_OPEN'}}
      : undefined;

  function calibEnd() {
    if (!calib) return;
    calib.phase = 'evaluating';
    calib.at = last;
    send.calib();
  }
  // counted from the way the mower moved since the last tick; worked out 3 s after it ended
  function calibStep(dt: number, from: {x: number; y: number; heading: number}) {
    if (!calib) return;
    if (calib.phase === 'recording') {
      if (dt > 0) {
        const turned = Math.atan2(Math.sin(pose.heading - from.heading), Math.cos(pose.heading - from.heading));
        const h = from.heading + turned / 2;
        calib.counts.add(dt, ((pose.x - from.x) * Math.cos(h) + (pose.y - from.y) * Math.sin(h)) / dt, turned / dt);
      }
      if (job) calib.job = true;
      if (calib.counts.enough() || (calib.mode === 'mow' && calib.job && !job)) calibEnd();
    } else if (calib.phase === 'evaluating' && last - calib.at >= 3000) {
      calib.phase = 'done';
      calibResult = calibResultOf(calib.counts.progress(), CALIB_NEED[calib.mode]);
      send.calib();
    }
  }

  // MowBite OS's stop without a login: latches REMOTE_STOP unless the mower stands, its blade is still and no job goes
  // on, once an event per latch, the client's id never in it. window.mowbiteDemoStopSilent leaves the answer out
  function remoteStop(text: string) {
    let client = '';
    try {
      const c = (JSON.parse(text) as {client?: unknown}).client;
      if (typeof c === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(c)) client = c;
    } catch {}
    const t = last / 1000;
    const atRest = !latchedBits && !demoFlags().mowbiteDemoAnnounced && !blades() && busyWith() === null && !rec && !setup?.driving() && !stick.vx && !stick.vz;
    if (!atRest && !latchedBits) {
      latch(t, ['REMOTE_STOP']);
      note(t, pose, {type: 'REMOTE_STOP', client: '', severity: 'warning', resume: 'user'});
      changed();
    }
    if (!client || demoFlags().mowbiteDemoStopSilent) return;
    deliver(`${TOPIC.stopResponse}/${client}`, JSON.stringify(atRest ? {stopped: false, at_rest: true, t} : {stopped: true, t}));
  }

  // the stop latched, with OpenMower's reasons by name besides LATCH; the ones mower_logic latches itself come as an event
  function latch(t: number, reasons: string[] = []) {
    const bits = reasons.reduce((b, r) => b | bitOf(r), 0);
    const own = bits & OWN_BITS;
    latchedBits |= bits | bitOf('LATCH');
    stick = {vx: 0, vz: 0, at: -Infinity};
    // (MowBite OS lets go of the blade of mowing by hand for good, OpenMower keeps the one of recording mode)
    handOff(t, 'EMERGENCY');
    if (own) {
      note(t, pose, {type: 'EMERGENCY', emergency: true, reason: own});
      const photo = obstacles?.emergencyPhoto(`demo${ids}`);
      if (photo) note(t + 1, pose, photo);
    }
    if (reasons.includes('STOP')) updates?.firmware?.stopPressed();
    osCalib?.stop('EMERGENCY', 'Emergency');
    setup?.emergencyChanged();
  }

  // what mower_logic checks every time round: the fix, then whether it has to go home, in its order
  function checks(t: number) {
    if (gpsGood()) lastGoodGps = last;
    const lost = last - lastGoodGps > param('gps_timeout') * 1000;
    if (lost !== gpsLost) {
      gpsLost = lost;
      note(t, pose, {type: 'GPS', available: !lost});
    }
    const v = voltage();
    let why: string | null = null;
    if (v < vSensor.lower_critical_value) why = `Battery voltage critical: ${g(v)} V`;
    maxVoltage = Math.max(maxVoltage, v);
    if (last - voltageCheck > BATTERY_WINDOW * 1000) {
      if (!why && maxVoltage < vSensor.min_value) why = `Battery average voltage low: ${g(maxVoltage)} V`;
      maxVoltage = 0;
      voltageCheck = last;
    }
    if (!why && temps.motor >= param('motor_hot_temperature')) why = `Mow motor over temp: ${g(temps.motor)} °C`;
    rainAll = rainAll && !!around.rain;
    if (!param('rain_check_seconds') || last - rainCheck > param('rain_check_seconds') * 1000) {
      if (!why && rainAll && param('rain_mode')) why = 'Rain detected';
      rainCheck = last;
      rainAll = true;
    }
    const s = state();
    // not while recording here, nor on a way home already (docking, or backing out to try it again)
    if (why && !rec && s !== 'IDLE' && s !== 'DOCKING' && detour?.then !== 'idle' && job) {
      note(t, pose, {type: 'DOCKING', reason: why});
      sendHome(undefined, true);
    }
    // charged up on the station once, after it was off it
    if (!onContacts()) fullSaid = false;
    else if (!fullSaid && v >= vSensor.max_value && temps.motor < param('motor_cold_temperature')) {
      fullSaid = true;
      note(t, pose, {type: 'FULLY_CHARGED', battery_voltage: Number(v.toFixed(2))});
    }
  }

  function tick(now = Date.now()) {
    // a tab asleep for hours doesn't mow them all at once on waking: the demo goes on where it was
    const dt = Math.min(60, Math.max(0, (now - last) / 1000));
    const was = state();
    const from = {...pose};
    if (!latchedBits) {
      step(speed * dt, last / 1000);
      drive(last, now);
      osCalib?.step(dt);
    }
    last = now;
    bladeWatch();
    // the blade of mowing by hand off for good: no word from its device for its lease, no drive for its idle time, on
    // the station's contacts
    const held = manual?.held;
    if (held) {
      const why =
        now - held.aliveAt > handLease() * 1000 ? 'ALIVE_TIMEOUT' : now - held.movedAt > HAND.idle_s * 1000 ? 'IDLE_TIMEOUT' : onContacts() ? 'DOCK_CONTACT' : null;
      if (why) handOff(now / 1000, why);
    }
    const s = state();
    const rate = onContacts() ? (around.charge ?? CHARGE) : -(around.drain ?? DRAIN);
    // the demo keeps a little, set from outside it runs down to below critical
    const floor = around.battery === undefined && around.drain === undefined ? 0.05 : lowest;
    battery = Math.min(1, Math.max(Math.min(battery, floor), battery + rate * dt));
    const k = Math.min(1, dt / 240);
    temps.esc += ((s === 'IDLE' || s === 'PAUSED' ? 31 : 42) - temps.esc) * k;
    temps.motor = around.motorTemp ?? temps.motor + ((blades() ? 47 : 24) - temps.motor) * k;
    checks(now / 1000);
    if (!rec && !parked && !job && !detour) parked = true;
    const open = mows[mows.length - 1];
    if (open && open.end === Infinity && (parked || !job)) {
      open.end = now / 1000;
      obstacles?.home(now / 1000);
    }
    place();
    calibStep(dt, from);
    // (a Tron's cameras stream on while it mows by hand)
    cameras?.blade(blades() && !manual);
    if (s !== was) send.actions();
    send.position();
    live?.at(pose, last, around.hand);
    // (also when its clock went back: driven ahead by the click tests, then the timer's own again)
    if (last - stateSent >= 1000 || last < stateSent || s !== was) {
      stateSent = last;
      send.state();
      send.sensors();
      if (calib?.phase === 'recording') send.calib();
    }
  }

  const timer = opts.timer === false ? null : setInterval(() => tick(), opts.tickMs ?? TICK_MS);

  return {
    retained(topic) {
      if (topic === TOPIC.map) return [[topic, mapText()]];
      if (topic === TOPIC.actions) return [[topic, JSON.stringify(actions())]];
      if (topic === TOPIC.sensorInfos) return [[topic, JSON.stringify(sensorInfos())]];
      if (topic === TOPIC.params) return [[topic, rosParams()]];
      if (topic === TOPIC.robotState) return [[topic, JSON.stringify(robotState())]];
      if (topic === TOPIC.position) return [[topic, JSON.stringify(position())]];
      if (topic === TOPIC.mapOverlay) return [[topic, JSON.stringify(overlay())]];
      if (topic === TOPIC.bladeOff) return taken ? [[topic, taken]] : [];
      if (topic === TOPIC.plannerCalib) return calibSaid ? [[topic, calibSaid]] : [];
      if (topic === TOPIC.sensorData) return Object.entries(sensors()).map(([id, v]) => [`sensors/${id}/data`, v]);
      return login?.retained(topic) ?? host?.retained(topic) ?? updates?.retained(topic) ?? setup?.retained(topic) ?? [];
    },
    published(topic, message, replyTo) {
      if (topic === TOPIC.teleop) {
        const twist = typeof message === 'string' ? null : twistOf(message);
        if (twist && (rec || manual)) stick = {...twist, at: last};
        // (only a drive counts for the blade of mowing by hand, a zero keeps nothing going)
        if (twist && manual?.held && (twist.vx || twist.vz)) manual.held.movedAt = last;
        return;
      }
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      // MowBite OS takes its own ids too (api 70)
      if (topic === TOPIC.action) act(omActionId(text));
      else if (topic === TOPIC.bladeKeep) {
        if (!demoFlags().mowbiteDemoKeepLost) kept = {id: text, at: Date.now()};
      }
      else if (topic === TOPIC.rpcRequest) rpc(text);
      else if (talk && replyTo && /^rpc\/app\/[^/]+\/request$/.test(topic)) rpc(text, replyTo, talk.methods, branchShut);
      else if (topic === TOPIC.stop && demoOn('Os')) remoteStop(text);
      else login?.published(topic, text);
    },
    tick,
    stick: () => ({vx: stick.vx, vz: stick.vz}),
    ahead(seconds) {
      // a minute at a time like a tick at most, the clock where it was afterwards
      for (let left = seconds; left > 0; left -= 60) {
        const dt = Math.min(60, left);
        last -= dt * 1000;
        tick(last + dt * 1000);
      }
    },
    emergency(reasons) {
      latch(last / 1000, reasons);
      if (reasons?.length)
        rosLog.push({t: last / 1000, level: 'WARN', node: '/mower_comms_v2', msg: `Emergency reason changed from: '' to: '${['LATCH', ...reasons].join(', ')}'`});
      changed();
    },
    refuseReset(why) {
      refusal = why;
    },
    cameras(on) {
      if (on === !!cameras) return;
      const theirs = cameras ?? demoCameras(deliver);
      const names = Object.keys(theirs.methods);
      if (on) Object.assign(methods, theirs.methods);
      else {
        names.forEach((m) => delete methods[m]);
        theirs.stop();
      }
      cameras = on ? theirs : null;
      const change = on ? {added: names, removed: []} : {added: [], removed: names};
      deliver(TOPIC.events, JSON.stringify({id: `methods${Date.now()}`, t: last / 1000, type: 'METHODS_CHANGED', ...change, severity: 'info', resume: 'auto'}));
    },
    set(change) {
      around = {...around, ...change};
      if (change.battery !== undefined) battery = Math.min(1, Math.max(lowest, change.battery));
      if (change.motorTemp != null) temps.motor = change.motorTemp;
      changed();
      send.sensors();
    },
    displace(dx, dy) {
      const run = activeRun();
      const l = run?.legs[run.at];
      const moved = {x: pose.x + dx, y: pose.y + dy};
      pose = {...pose, ...moved};
      if (rec || !run || !l || parked) {
        // off the station it's idle somewhere else, back on its contacts it's docked again
        const d = dock();
        if (parked && !rec) away = !d || dist(pose, d.at) > 0.05;
      } else {
        // on its way: back to where it was, then on as before
        const here = pointAt(l, run.d).p;
        const rest = [here, ...l.pts.filter((_, i) => l.cum[i] > run.d)];
        run.legs.splice(
          run.at,
          1,
          leg([moved, here], l.state, false, l.area, l.path, {approach: true, events: run.entered ? undefined : l.events}),
          leg(rest, l.state, l.blades, l.area, l.path, {approach: l.approach, station: l.station}),
        );
        run.d = 0;
        run.entered = false;
      }
      changed();
    },
    inspect() {
      return {
        state: state(),
        sub_state: subState(),
        docked: parked && !away,
        away: parked && away,
        job: job?.id ?? null,
        sizes: geometry?.values() ?? platformSizes(),
        emergency: latchedBits,
        battery,
        battery_voltage: voltage(),
        charging: onContacts() && battery < 0.999,
        gps: !gpsLost,
        blade: blades(),
        surroundings: {...around},
      };
    },
    login: login?.hooks,
    remote: host?.remote,
    stop() {
      if (timer) clearInterval(timer);
    },
  };
}
