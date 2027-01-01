import * as ClipperLib from 'clipper-lib';
import type {MapArea} from '@/hooks/useMowerMap';
import type {WheelSetId} from './mower3d/models';
import {useEffect, useMemo, useSyncExternalStore} from 'react';
import type {PlanRequest} from './areaPlan';
import {jobOver, parseEvent} from './events';
import {placedAt, type Outline} from './geometry';
import {apiBase, isDemo} from './mowers';
import {getMqttClient, onTopic} from './mqttClient';
import {RPC, TOPIC} from './openmower';
import {isMowbiteOs, providerGone, runsMowbiteOs, systemInfo} from './mowerOs';
import {tr} from './i18n';
import {askPlan} from './plannerProgress';
import {askUntilAnswered, callCommand, callRpc, isMissingMethod, knownMethods, onMethodsChanged, RpcError, rpcMethods} from './rpc';
import {saveSettings, settingsStore, sharedSettings, syncSettings, type Settings} from './settings';

// The mower's body and blade as the MowBite Planner on the mower knows them (planner.settings): a rectangle around
// the point the path is for (OpenMower's base_link, the middle between the rear drive wheels), robot_front ahead of
// it, robot_rear behind, robot_width wide, and the blade (mower_width across) blade_ahead ahead and blade_offset to
// the left. All in meters. Without the MowBite Planner (or sizes there) the ones set under Mower sizes in the settings.

export interface MowerBody {
  width: number;
  front: number;
  rear: number;
  blade: number;
  bladeAhead: number;
  bladeOffset: number;
  // the body's real contour from above (robot_outline): [ahead, left] around the same point, the rectangle without it
  outline?: Outline;
}


// the strip the blade cuts: how wide it is and where its middle lies, all that's needed to draw it
export type BladeCut = Pick<MowerBody, 'blade' | 'bladeAhead' | 'bladeOffset'>;

// a contour of at least 3 points, each [ahead, left] in meters around the point the mower follows: within 1.5 m of
// it, at least 10 cm across and with that point inside, anything else (cm, another point) isn't one
export function outlineOf(v: unknown): Outline | undefined {
  if (!Array.isArray(v) || v.length < 3) return undefined;
  const pts = v.filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && [p[0], p[1]].every((n) => typeof n === 'number' && Number.isFinite(n)));
  if (pts.length !== v.length) return undefined;
  const xs = pts.map(([a]) => a);
  const ys = pts.map(([, l]) => l);
  const across = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > 0 !== yj > 0 && 0 < xi + ((0 - yi) * (xj - xi)) / (yj - yi)) inside = !inside;
  }
  if (across < 0.1 || pts.some(([a, l]) => Math.hypot(a, l) > 1.5) || !inside) return undefined;
  return pts.map(([a, l]) => [a, l]);
}

export interface PlannerSetting {
  value: unknown;
  default: unknown;
  stored: boolean;
  type: string;
  unit?: string;
  min?: number;
  max?: number;
  choices?: string[];
  settable: boolean;
  // robot.geometry on MowBite OS: when the user set or confirmed it (unix s), null before (the setup program asks)
  confirmed?: number | null;
  // where its value comes from while it isn't set for the planner (a mower_logic parameter)
  from?: string;
  nullable?: boolean;
  // the value for "the planner works it out" (perimeter_passes -1)
  auto_value?: number;
  // why the planner goes without it (it changes nothing), the app leaves it out then
  ignored?: string;
  // auto_layout: the settings the planner picks itself with it on
  covers?: string[];
  // why the planner has no plan with one of the choices (drive), by choice
  refused?: Record<string, string>;
  // blade_over_navigation: how far the spinning blade may then reach over a path (m, up to mm; planner interface 7)
  reach?: number;
}

export interface PlannerSettings {
  settings: Record<string, PlannerSetting>;
  own_angle?: boolean;
  file?: string | null;
  // the angle turned further after finished mows: steps so far (each angle_increment, an area's own or the one for
  // all), finished mows since the last step, and the steps with the one for all areas (rad)
  angle_steps?: number;
  angle_mows?: number;
  angle_turned?: number;
  // all finished mows (perimeter_direction random draws the way round anew from it)
  finished_mows?: number;
  // the planner holds a mow's plans (until it's done or reset): an area whose plan a change alters starts again
  job_open?: boolean;
  // what the planner takes a drawn line without drawn_edge for on an active mowing or navigation area (missing: hard)
  drawn_edge_default?: string;
}

// the planner's settings by name, only their values
export const settingValues = (p: PlannerSettings | null | undefined): Record<string, unknown> | null =>
  p ? Object.fromEntries(Object.entries(p.settings ?? {}).map(([k, s]) => [k, s?.value])) : null;

// the settings the app shows as the mower's sizes, in this order
export const BODY_SETTINGS = [
  'robot_width',
  'robot_front',
  'robot_rear',
  'mower_width',
  'blade_ahead',
  'blade_offset',
] as const;
export type BodySetting = (typeof BODY_SETTINGS)[number];

// undefined: not asked yet, null: no MowBite Planner on this mower
let current: PlannerSettings | null | undefined;
let asking: Promise<PlannerSettings | null> | null = null;
// while unknown: when it was first asked, and whether the mower says it has the method (the planner is there, just busy)
let askedAt: number | null = null;
let listed = false;
// counts the changes saved, an answer to a load asked before one is older than what the save brought
let saves = 0;
// the changes sent to the planner it hasn't answered yet, each with when it was sent
const sent = new Map<object, number>();
const listeners = new Set<() => void>();

// what the app waits for from the planner and since when: its settings (the planner there but busy) or a change sent
export interface PlannerWait {
  since: number;
  what: 'load' | 'save';
}
let wait: PlannerWait | null = null;

// the listeners told, with what's waited for worked out anew (the same object while it's the same)
function notify() {
  const load = current === undefined && (listed || plannerSeen()) ? askedAt : null;
  const save = sent.size ? Math.min(...sent.values()) : null;
  const next: PlannerWait | null =
    save !== null ? {since: Math.min(save, load ?? save), what: 'save'} : load !== null ? {since: load, what: 'load'} : null;
  if (next?.since !== wait?.since || next?.what !== wait?.what) wait = next;
  listeners.forEach((l) => l());
}

// the same settings again keep the object, so what's worked out from them isn't worked out again
function set(s: PlannerSettings | null) {
  if (s) rememberPlanner(!!s.settings.auto_layout);
  askedAt = null;
  if (s && current && JSON.stringify(s) === JSON.stringify(current)) return notify();
  current = s;
  notify();
}

// the mowers whose MowBite Planner answered here once (per device, by where their MowBite answers): when mower_logic
// sends nothing, the app asks whether the planner runs (OpenMower set to OM_PLANNER=external waits for it). with when it
// first did, or LAYOUT: from its first answer on it could pick the passes and the lane spacing (auto_layout)
const SEEN_KEY = 'plannerSeen';
const LAYOUT = 'layout';
function seenList(): Record<string, number | typeof LAYOUT> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

// (not the demo's, in a browser that would count for the mower the page is from)
function rememberPlanner(layout: boolean) {
  const all = seenList();
  if (all[apiBase()] || isDemo()) return;
  all[apiBase()] = layout ? LAYOUT : Math.round(Date.now() / 1000);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {}
}

export const plannerSeen = () => !!seenList()[apiBase()];
// this device knew the mower's planner before it could pick the passes and the lane spacing
export const plannerBeforeLayout = () => typeof seenList()[apiBase()] === 'number';

export function plannerSettings(): PlannerSettings | null | undefined {
  return current;
}

// a save asks first while the planner holds a mow's plans, not when an older planner doesn't say
export const jobOpen = () => current?.job_open === true;

// how long a save waits for the planner's settings read anew before it asks
const JOB_READ_WAIT = 5000;

// job_open read anew before a save. A read that fails or takes too long (the planner planning) goes by the last answer
// and asks then whenever the planner says job_open at all, it may have changed since
export async function jobOpenNow(): Promise<boolean> {
  if (current === null) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error('slow')), JOB_READ_WAIT)));
  try {
    const s = await Promise.race([loadPlannerSettings(true), slow]);
    return s?.job_open === true;
  } catch {
    return typeof current?.job_open === 'boolean';
  } finally {
    clearTimeout(timer);
  }
}

// the planner answers its requests one after another, behind a plan that takes minutes. Waited for as long as it takes,
// asked again each minute: the newest question is answered right after the old ones, a lost one costs a minute at most
const PLANNER_WAIT = 60_000;

// what the app waits for from the planner, null when nothing (or it has no planner)
export function plannerWaiting(): PlannerWait | null {
  return wait;
}

// a change for the planner, waited for as long as it plans (ten minutes at most). Sent once: a planner answering one
// request after another would make it again for each one sent while it planned
async function change<T>(method: string, params: object): Promise<T> {
  const key = {};
  sent.set(key, Date.now());
  notify();
  try {
    return await callRpc<T>(method, params, 600_000);
  } finally {
    sent.delete(key);
    notify();
  }
}

// MowBite OS lists its planner only a few seconds after its start, and again after it was gone: taken as not known
// then and asked until it answers, not only after a reload
let watching = false;
function watchMethods() {
  if (watching) return;
  watching = true;
  onMethodsChanged((m) => {
    if (current !== null || !runsMowbiteOs() || !m?.has(RPC.plannerSettings)) return;
    current = undefined;
    askPlanner();
  });
}

// read anew when a job is over (the planner counts the finished mows, turns the lanes further and lets its plans go), and
// on a new connection: one can have ended meanwhile
let following = false;
function followJobs() {
  if (following) return;
  following = true;
  const again = () => void loadPlannerSettings(true).catch(() => {});
  getMqttClient().on('connect', again);
  onTopic(TOPIC.events, (payload) => {
    const text = payload.toString();
    const e = text.includes('JOB_') && parseEvent(text);
    if (e && jobOver(e)) again();
  });
}

// asked once per page load, again with force (the settings page); one asked already is waited for, forced or not. A
// mower without the MowBite Planner doesn't have the method, that's null; no answer leaves it unknown so it's asked
// again next time, as does a planner of MowBite OS that's gone for now
export function loadPlannerSettings(force = false): Promise<PlannerSettings | null> {
  if (!force && current !== undefined) return Promise.resolve(current);
  if (asking) return asking;
  watchMethods();
  const before = saves;
  if (current === undefined && askedAt === null) {
    askedAt = Date.now();
    notify();
    void rpcMethods().then((m) => {
      if (!m?.has(RPC.plannerSettings) || listed) return;
      listed = true;
      notify();
    });
  }
  asking = callRpc<PlannerSettings>(RPC.plannerSettings, {}, PLANNER_WAIT).then(
    (s) => {
      asking = null;
      if (before === saves) set(s && typeof s === 'object' && s.settings ? s : null);
      if (current) {
        followJobs();
        void giveOutline().catch(() => {});
      }
      return current ?? null;
    },
    (e) => {
      asking = null;
      if (isMissingMethod(e) && !providerGone(e)) set(null);
      throw e;
    },
  );
  return asking;
}

// changes some settings (null: back to the default), the planner checks them as a whole and answers like
// planner.settings
export async function savePlannerSettings(values: Record<string, unknown>): Promise<PlannerSettings> {
  const call = change<PlannerSettings>(RPC.plannerSettingsSet, values).then((s) => {
    saves++;
    set(s);
    return s;
  });
  return untilLost(RPC.plannerSettingsSet, call);
}

// a call that isn't sent again fails once the connection drops before its answer: what's shown as wanted isn't
// confirmed then. the settings are read anew once it's back, a late answer still counts
function untilLost<T>(method: string, call: Promise<T>): Promise<T> {
  const c = getMqttClient();
  let drop = () => {};
  const lost = new Promise<never>((_, reject) => {
    drop = () => {
      c.once('connect', () => void loadPlannerSettings(true).catch(() => {}));
      reject(new RpcError(method, 'lost', tr("Not confirmed: the connection dropped before the planner answered. It will be read again once the connection is back.")));
    };
    c.once('close', drop);
  });
  return Promise.race([call, lost]).finally(() => c.off('close', drop));
}

// MowBite OS keeps the sizes itself (robot.geometry), each like a planner setting with value, default (the platform's),
// stored and settable, the antenna too; robot.geometry.set needs the version read last
export interface Geometry {
  settings: Record<string, PlannerSetting>;
  version: number;
  platform: string;
  // the calibrated keys the calibration drive leaves as they are (api 75 on)
  calibration_fixed?: {value: string[]; default: string[]; stored: boolean};
  // the blade discs the mower comes with, each with its mower_width (api 153 on), empty where there's no choice
  blade_sizes?: BladeSize[];
  // the sets of wheels it's sold with (api 155 on), empty where there's no choice, and the one the user said is on it. they're
  // as big as each other, it's only how the mower looks
  wheel_sets?: {id: WheelSetId}[];
  wheel_set?: WheelSetId | null;
}
export interface BladeSize {
  id: 'small' | 'large';
  value: number;
}
export const bladeSizes = (g: Geometry | null | undefined): BladeSize[] => g?.blade_sizes ?? [];
// the disc mounted by the width set, undefined for a width of the user's own
export const discOf = (g: Geometry | null | undefined): BladeSize | undefined => bladeSizes(g).find((b) => Math.abs(b.value - (num(g, 'mower_width') ?? 0)) < 1e-6);

// (one this app doesn't know is left out)
export const wheelSets = (g: Geometry | null | undefined): WheelSetId[] => g?.wheel_sets?.map((w) => w.id).filter((id) => id === 'old' || id === 'new') ?? [];

// the wheels the user said are on the mower, as the sizes read or answered last had them: undefined until then
let wheelSet: WheelSetId | null | undefined;
const wheelsHeard = new Set<() => void>();
export const wheelSetStore = {
  subscribe: (heard: () => void) => {
    wheelsHeard.add(heard);
    return () => void wheelsHeard.delete(heard);
  },
  snapshot: () => wheelSet,
  serverSnapshot: () => undefined,
};
export function wheelSetIs(set: WheelSetId | null) {
  if (set === wheelSet) return;
  wheelSet = set;
  wheelsHeard.forEach((heard) => heard());
}
const noted = (g: Geometry): Geometry => {
  wheelSetIs(g.wheel_set ?? null);
  return g;
};

export const loadGeometry = () => callRpc<Geometry>(RPC.geometry, {}).then(noted);
// a change turned down for a newer version: read again for the next try
export function rereadGeometryOnVersion(e: unknown, onGeo: (g: Geometry) => void) {
  if (e instanceof RpcError && e.data?.reason === 'VERSION') loadGeometry().then(onGeo, () => {});
}

// the docking station from above (dock_footprint, MowBite OS from api 38): given around the docked mower, which needn't
// stand inside it, [ahead, left] along the station's heading. That's the way the mower drives onto the contacts, the
// docked mower faces against it where they sit behind the axle (dock_contact_x < 0). null where the mower leaves it to
// its planner (an empty list) or doesn't give one
export function dockFootprint(g: {settings: Record<string, {value: unknown}>} | null | undefined): Outline | null {
  const v = g?.settings.dock_footprint?.value;
  if (!Array.isArray(v) || v.length < 3) return null;
  const ok = v.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)));
  const contact = g?.settings.dock_contact_x?.value;
  const back = typeof contact === 'number' && contact < 0;
  return ok ? v.map(([ahead, left]) => (back ? [-ahead, -left] : [ahead, left])) : null;
}

// what else has to be so for a change on MowBite OS
export const ONLY_IDLE = 'The dimensions change only while the mower is idle, not while it records, drives or mows.';
export const JOB_IN_WAY = 'An interrupted mow is still open. Discard it on the dashboard before you switch.';

// changes sizes on MowBite OS (idle only, all or nothing, only while connected), the ones in reset back to the platform's. Its planner takes
// them a moment later, until then the planner's shown with them
// confirm: sizes that stay as they are and that the user says are right
export const saveGeometry = async (version: number, settings: Record<string, unknown>, reset: string[] = [], confirm: string[] = []): Promise<Geometry> =>
  geometryChanged(noted(await callCommand<Geometry>(RPC.geometrySet, {version, settings, ...(reset.length && {reset}), ...(confirm.length && {confirm})}, 10000)));
// says which wheels are on the mower, no size changes with it
export const saveWheelSet = async (version: number, set: WheelSetId): Promise<Geometry> => noted(await callCommand<Geometry>(RPC.geometrySet, {version, wheel_set: set}, 10000));

// the sizes the mower answered a change with, shown until its planner has them
export function geometryChanged(g: Geometry): Geometry {
  if (current) {
    const next = {...current.settings};
    for (const [k, s] of Object.entries(g.settings)) if (next[k]) next[k] = {...next[k], value: s.value};
    saves++;
    set({...current, settings: next});
  }
  return g;
}

// the sizes of MowBite OS the user hasn't set or confirmed yet, and confirming them as they are
export const unconfirmed = (g: Geometry | null) =>
  Object.entries(g?.settings ?? {}).flatMap(([k, s]) => (s.settable && s.confirmed === null ? [k] : []));
export const confirmGeometry = (version: number, keys: string[]) => callCommand<Geometry>(RPC.geometrySet, {version, confirm: keys}, 10000);

// A planner that knows outlines but plans with the rectangle while its sizes are exactly a model's with a measured
// outline gets that outline from the app by itself: once per start (until it went through), after the shared settings
// are in (the rectangle may be kept there), and the model is noted for the sizes card. Not on MowBite OS: the mower
// holds its sizes itself (robot.geometry), the planner only shows them. Until it's known what runs there it waits for
// the next time. Not while the planner holds a mow's plans (job_open), it would plan them again: given with the first
// answer after that, the one when the job is over (followJobs)
let outlineChecked = false;
export async function giveOutline() {
  if (outlineChecked || !current?.settings.robot_outline?.settable) return;
  if (current.job_open === true) return;
  outlineChecked = true;
  const info = await systemInfo();
  if (info === undefined) {
    outlineChecked = false;
    return;
  }
  if (isMowbiteOs(info)) return;
  try {
    await syncSettings();
    // only with the settings read from the mower: a rectangle kept there would be passed over (next time then)
    if (!sharedSettings()) {
      outlineChecked = false;
      return;
    }
    if (!current || outlineOf(current.settings.robot_outline?.value)) return;
    if (jobOpen()) {
      outlineChecked = false;
      return;
    }
    const m = autoOutlineModel(plannerSizes(current), settingsStore.snapshot().keepRectangle);
    if (!m?.outline) return;
    await savePlannerSettings({robot_outline: grownOutline(m.outline, OUTLINE_LEEWAY)});
    saveSettings({...settingsStore.snapshot(), autoOutline: m.key});
  } catch (e) {
    // tried again with the planner's next answer
    outlineChecked = false;
    throw e;
  }
}

// the angle turned further back to 0 (planner.angle.reset), the next finished mow counts from there
export async function resetPlannerAngle(): Promise<PlannerSettings> {
  const s = await change<PlannerSettings>(RPC.plannerAngleReset, {});
  saves++;
  set(s);
  return s;
}

// a setting's number, null without one (planner.settings or robot.geometry)
export const num = (s: {settings: Record<string, {value: unknown}>} | null | undefined, key: string) => {
  const v = s?.settings[key]?.value;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

export function bodyFrom(s: PlannerSettings | null | undefined): MowerBody | null {
  const width = num(s, 'robot_width');
  const front = num(s, 'robot_front');
  const rear = num(s, 'robot_rear');
  if (width === null || front === null || rear === null || width <= 0 || front + rear <= 0) return null;
  const outline = outlineOf(s?.settings.robot_outline?.value);
  return {
    width,
    front,
    rear,
    blade: num(s, 'mower_width') ?? 0,
    bladeAhead: num(s, 'blade_ahead') ?? 0,
    bladeOffset: num(s, 'blade_offset') ?? 0,
    ...(outline ? {outline} : {}),
  };
}

// where the blade isn't known
export const USUAL_CUT: BladeCut = {blade: 0.18, bladeAhead: 0, bladeOffset: 0};

// the blade from the mower's sizes, else as set for the planner. not the planner's default nor the lane spacing
// (tool_width): the strip on the map is the real one. null: not known
export function bladeCut(body: MowerBody | null | undefined, s: PlannerSettings | null | undefined): BladeCut | null {
  if (body?.blade) return body;
  const set = (key: BodySetting) => (s?.settings[key]?.stored ? num(s, key) : null) ?? 0;
  const blade = set('mower_width');
  return blade > 0 ? {blade, bladeAhead: set('blade_ahead'), bladeOffset: set('blade_offset')} : null;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// the same object for the same sizes, also for a page drawn anew: what's worked out from the body is kept by it
let steadyLast: MowerBody | null = null;
export function steadyBody(b: MowerBody | null): MowerBody | null {
  if (b && steadyLast && JSON.stringify(b) === JSON.stringify(steadyLast)) return steadyLast;
  return b && (steadyLast = b);
}

// the planner's settings asked until it answers (a phone waking up can take a while to connect, a planner busy planning
// answers when it's done): again at once after no answer, 15 s after an error. a mower that hasn't answered any call
// yet is asked again once it tells its methods, not every minute. onFail for each time it didn't, returns the stop
export function askPlanner(onFail?: () => void): () => void {
  let alive = true;
  let t: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;
  const ask = () => {
    if (current !== undefined) return;
    loadPlannerSettings().catch((e) => {
      if (!alive) return;
      onFail?.();
      const silent = e instanceof RpcError && e.code === 'timeout';
      if (silent && knownMethods() === undefined) stop = askUntilAnswered(rpcMethods, ask);
      else t = setTimeout(ask, silent ? 0 : 15000);
    });
  };
  ask();
  return () => {
    alive = false;
    clearTimeout(t);
    stop?.();
  };
}

export function useAskPlanner(onFail?: () => void) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once per page, onFail only tells
  useEffect(() => askPlanner(onFail), []);
}

// the mower's body for drawing it, null until known (or when there's none)
export function useMowerBody(): MowerBody | null {
  const s = useSyncExternalStore(subscribe, plannerSettings, () => undefined);
  const app = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  // the map plans only once it's known
  useAskPlanner();
  const own = app.mower;
  const keep = app.keepRectangle;
  return useMemo(() => steadyBody(bodyFrom(s) ?? sizesBody(withModelOutline(own, keep))), [s, own, keep]);
}

export function usePlannerSettings(): PlannerSettings | null | undefined {
  return useSyncExternalStore(subscribe, plannerSettings, () => undefined);
}

export function usePlannerWaiting(): PlannerWait | null {
  return useSyncExternalStore(subscribe, plannerWaiting, () => null);
}

// OpenMower's own slic3r planner switched on in the MowBite Planner (its setting planner): the plans come from it, the
// MowBite Planner's own settings don't count then
export const slic3rPlans = (s: PlannerSettings | null | undefined) => s?.settings.planner?.value === 'slic3r';

// where the planner found the body sticking out beyond what the map allows, with what the mower does there
export interface BodySpot {
  x: number;
  y: number;
  yaw: number;
  kind: string; // turn, spin, lane_end, loop, transit
}

export interface BodyCheck {
  // the planner sent a report: without one nothing was checked
  checked: boolean;
  spots: BodySpot[];
  hard: string[];
  soft: string[];
}

// the places of the spots: the planner reports every pose of the path where the body sticks out (10 cm apart, a turn on
// the spot dozens of times), what's within a mower's length of a place is that place. Each with the pose in the middle
// of its spots, for drawing one body there, and what happens there
const PLACE = 0.75; // m
export function spotPlaces(spots: BodySpot[]): {spot: BodySpot; kinds: string[]}[] {
  const places: {x: number; y: number; spots: BodySpot[]}[] = [];
  for (const s of spots) {
    const near = places.find((p) => Math.hypot(p.x - s.x, p.y - s.y) <= PLACE);
    if (near) near.spots.push(s);
    else places.push({x: s.x, y: s.y, spots: [s]});
  }
  return places.map((p) => ({spot: p.spots[p.spots.length >> 1], kinds: [...new Set(p.spots.map((s) => s.kind))]}));
}

// the plan of an area checked against the mower's body (planner.plan with report). null when the mower has no
// MowBite Planner. A planner that doesn't check the body yet sends no report, nothing checked then
export async function checkBody(req: PlanRequest): Promise<BodyCheck | null> {
  const known = await rpcMethods();
  if (known && !known.has(RPC.plannerPlan)) return null;
  const answer = await askPlan<{report?: {body_out?: unknown; hard?: unknown; soft?: unknown}}>({...req, report: true});
  if (!answer?.report) return {checked: false, spots: [], hard: [], soft: []};
  const r = answer.report;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
  const spots = (Array.isArray(r.body_out) ? r.body_out : []).flatMap((s: Partial<BodySpot>) =>
    typeof s?.x === 'number' && typeof s.y === 'number'
      ? [{x: s.x, y: s.y, yaw: typeof s.yaw === 'number' ? s.yaw : 0, kind: typeof s.kind === 'string' ? s.kind : ''}]
      : [],
  );
  return {checked: true, spots, hard: list(r.hard), soft: list(r.soft)};
}

// the corners of the body and the blade's centre in the map, for the mower at x, y facing heading (rad, ccw)
export function bodyShape(b: MowerBody, x: number, y: number, heading: number) {
  const at = placedAt(x, y, heading);
  return {
    // the contour's points, or the rectangle's corners
    corners: b.outline
      ? b.outline.map(([ahead, left]) => at(ahead, left))
      : [at(b.front, b.width / 2), at(-b.rear, b.width / 2), at(-b.rear, -b.width / 2), at(b.front, -b.width / 2)],
    blade: at(b.bladeAhead, b.bladeOffset),
    // the middle of the body, where the icon goes
    middle: at((b.front - b.rear) / 2, 0),
    // a little arrow at the front, which way it faces without the icon
    arrow: [at(b.front - 0.1, b.width / 5), at(b.front - 0.04, 0), at(b.front - 0.1, -b.width / 5)],
  };
}

export type MowerSizes = NonNullable<Settings['mower']>;

// the widest blade the app takes, more than any mower running OpenMower cuts
export const MAX_BLADE = 0.4; // m

// what a mower's sizes can be (m): outside it the unit slipped, metres or millimetres typed as cm
const SIZE_LIMITS: {[K in keyof MowerSizes]?: readonly [number, number]} = {
  width: [0.1, 1.5],
  front: [0.1, 1.5],
  rear: [0, 1.5],
  blade: [0.05, MAX_BLADE],
};

// the limits a size lies outside of, in cm as the fields show them
export function outsideLimits(key: keyof MowerSizes, v: number): {min: number; max: number} | null {
  const l = SIZE_LIMITS[key];
  return l && (v < l[0] || v > l[1]) ? {min: Math.round(l[0] * 100), max: Math.round(l[1] * 100)} : null;
}

const metres = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// the sizes set in the app
export function sizesBody(s: MowerSizes | undefined): MowerBody | null {
  const width = metres(s?.width);
  const front = metres(s?.front);
  const rear = metres(s?.rear);
  if (width === null || front === null || rear === null || width <= 0 || front + rear <= 0) return null;
  const blade = metres(s?.blade) ?? 0;
  const outline = outlineOf(s?.outline);
  return {
    width,
    front,
    rear,
    blade: blade > 0 && blade <= MAX_BLADE ? blade : 0,
    bladeAhead: metres(s?.bladeAhead) ?? 0,
    bladeOffset: metres(s?.bladeOffset) ?? 0,
    ...(outline ? {outline} : {}),
  };
}

const NX_LABEL = 'YardForce NX60 / NX80 / NX100';
const TANGO_LABEL = 'John Deere Tango E5 / SABO MOWiT 500F';
// mowers measured on a real one: picking one under Mower sizes fills in the fields, the outline where one was measured,
// and the planner's turn radius: the inner wheel still rolls at a quarter of the speed or more (from OpenMower's
// wheel_distance_m for the model), without more outline passes than a tighter one
export const MOWER_MODELS: {
  key: string;
  label: string;
  sizes: Required<Omit<MowerSizes, 'outline'>>;
  outline?: Outline;
  // the outline measured on the mower itself, not on a photo
  outlineOnMower?: boolean;
  // measured anew since: only listed for a mower that has these sizes
  former?: boolean;
  turnRadius: number;
}[] = [
  // the same body on all three
  {
    key: 'yf-nx-series',
    label: NX_LABEL,
    // measured on an NX60i, as in MowBite OS's geometry.yaml
    sizes: {width: 0.42, front: 0.43, rear: 0.16, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0},
    // 32.5 cm between the wheels
    turnRadius: 0.25,
    // as robot_outline of MowBite OS: from photos with a scale, checked with a ruler, 2 to 5 mm outside the body
    outline: [
      [0.43, 0.061], [0.413, 0.128], [0.393, 0.166], [0.381, 0.179], [0.356, 0.19], [0.192, 0.211], [0.037, 0.211],
      [-0.065, 0.204], [-0.102, 0.197], [-0.114, 0.188], [-0.128, 0.164], [-0.157, 0.056], [-0.157, -0.056],
      [-0.128, -0.164], [-0.114, -0.188], [-0.102, -0.197], [-0.065, -0.204], [0.037, -0.211], [0.192, -0.211],
      [0.356, -0.19], [0.381, -0.179], [0.393, -0.166], [0.413, -0.128], [0.43, -0.061],
    ],
  },
  {
    key: 'yf-nx',
    label: NX_LABEL,
    former: true,
    sizes: {width: 0.41, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0},
    // 32.5 cm between the wheels
    turnRadius: 0.25,
    // from two photos of an NX60 from above next to a folding ruler, scaled to the sizes: the front narrower with its
    // corners cut off, widest just behind the rear axle, both sides averaged
    outline: [
      [0.43, 0.047], [0.428, 0.057], [0.398, 0.134], [0.389, 0.148], [0.371, 0.165], [0.203, 0.191], [0.021, 0.205],
      [-0.079, 0.204], [-0.114, 0.194], [-0.137, 0.173], [-0.171, 0.097], [-0.18, 0.055], [-0.18, -0.055],
      [-0.171, -0.097], [-0.137, -0.173], [-0.114, -0.194], [-0.079, -0.204], [0.021, -0.205], [0.203, -0.191],
      [0.371, -0.165], [0.389, -0.148], [0.398, -0.134], [0.428, -0.057], [0.43, -0.047]
    ],
  },
  {
    key: 'yf-classic500',
    label: 'YardForce Classic 500B',
    sizes: {width: 0.425, front: 0.47, rear: 0.1, blade: 0.18, bladeAhead: 0.18, bladeOffset: 0},
    turnRadius: 0.25,
    // from a photo from straight above, scaled to the sizes: shell, black base with bumper and the rear wheels, the
    // front narrower and rounded, both sides averaged
    outline: [
      [0.47, 0.058], [0.455, 0.12], [0.43, 0.167], [0.415, 0.18], [0.363, 0.19], [0.132, 0.212], [0.066, 0.212], [-0.043, 0.194],
      [-0.075, 0.182], [-0.1, 0.07], [-0.1, -0.07], [-0.075, -0.182], [-0.043, -0.194], [0.066, -0.212], [0.132, -0.212],
      [0.363, -0.19], [0.415, -0.18], [0.43, -0.167], [0.455, -0.12], [0.47, -0.058],
    ],
  },
  // 57 x 40 cm as its maker says, the axle's place from photos. no outline: none was measured on one
  {
    key: 'yf-sa650',
    label: 'YardForce SA650',
    sizes: {width: 0.4, front: 0.425, rear: 0.157, blade: 0.18, bladeAhead: 0.178, bladeOffset: 0},
    turnRadius: 0.25,
  },
  // the same mower as the SABO MOWiT 500F
  {
    key: 'jd-tango-e5-series',
    label: TANGO_LABEL,
    // 77.5 x 53.5 cm as its makers say, the axle's place from three photos next to a folding ruler
    sizes: {width: 0.535, front: 0.57, rear: 0.205, blade: 0.3, bladeAhead: 0.225, bladeOffset: 0},
    // 45 cm between the wheels: at 25 cm the inner one nearly stands
    turnRadius: 0.3,
    // from a 3D model laid over those photos: up to 1 cm outside the body, both sides averaged
    outline: [
      [0.57, 0.037], [0.554, 0.117], [0.53, 0.167], [0.509, 0.195], [0.482, 0.221], [0.416, 0.239], [0.268, 0.259], [0.145, 0.267],
      [0.053, 0.267], [-0.115, 0.256], [-0.115, 0.188], [-0.131, 0.181], [-0.184, 0.158], [-0.196, 0.136], [-0.205, 0.088], [-0.205, -0.088],
      [-0.196, -0.136], [-0.184, -0.158], [-0.131, -0.181], [-0.115, -0.188], [-0.115, -0.256], [0.053, -0.267], [0.145, -0.267], [0.268, -0.259],
      [0.416, -0.239], [0.482, -0.221], [0.509, -0.195], [0.53, -0.167], [0.554, -0.117], [0.57, -0.037],
    ],
  },
  {
    key: 'jd-tango-e5',
    label: TANGO_LABEL,
    former: true,
    // measured on a SABO MOWiT 500F by its owner (14.10.)
    sizes: {width: 0.505, front: 0.6, rear: 0.21, blade: 0.3, bladeAhead: 0.225, bladeOffset: 0},
    // 45 cm between the wheels: at 25 cm the inner one nearly stands
    turnRadius: 0.3,
    // from a photo from straight above next to a folding ruler, scaled to the sizes above: widest over the rear wheels,
    // narrower towards the handle behind them, both sides averaged
    outline: [
      [0.6, 0.06], [0.566, 0.143], [0.532, 0.179], [0.46, 0.196], [0.349, 0.22], [0.182, 0.232], [0.139, 0.244], [0.075, 0.251],
      [-0.01, 0.252], [-0.095, 0.237], [-0.109, 0.222], [-0.135, 0.172], [-0.173, 0.155], [-0.19, 0.141], [-0.21, 0.098], [-0.21, -0.098],
      [-0.19, -0.141], [-0.173, -0.155], [-0.135, -0.172], [-0.109, -0.222], [-0.095, -0.237], [-0.01, -0.252], [0.075, -0.251], [0.139, -0.244],
      [0.182, -0.232], [0.349, -0.22], [0.46, -0.196], [0.532, -0.179], [0.566, -0.143], [0.6, -0.06],
    ],
  },
  {
    key: 'airseekers-tron',
    label: 'Airseekers Tron',
    // measured by its owner on the mower (31.10., 05.11.), as in MowBite OS's tron.yaml: 47 cm over the rear wheels, the front
    // 60 cm ahead of their axle, the back 12 cm behind it (72 cm long, its data sheet says 71.8), the blade's middle 23 cm
    // ahead of it, cutting 28.1 cm wide with the big disc
    sizes: {width: 0.47, front: 0.6, rear: 0.12, blade: 0.281, bladeAhead: 0.23, bladeOffset: 0},
    // 39.5 cm between the rear wheels
    turnRadius: 0.27,
    // as robot_outline of MowBite OS (measured on the mower, 16.11.): 4 to 5 mm outside the bar in front, which reaches 3 mm past
    // the front above, widest from its tips to the back. only for OpenMower, MowBite OS has its own (robot.geometry)
    outline: [[0.605, 0.15], [0.54, 0.235], [-0.12, 0.235], [-0.12, -0.235], [0.54, -0.235], [0.605, -0.15]],
    outlineOnMower: true,
  },
];

type MowerModel = (typeof MOWER_MODELS)[number];
// a model's name as the app shows it
export const modelLabel = (m: MowerModel) => (m.former ? tr('{model} (previous dimensions)', {model: m.label}) : m.label);
// the models to choose from, a former one only while it's one of those in use
export const modelChoices = (...inUse: (string | null)[]) => MOWER_MODELS.filter((m) => !m.former || inUse.includes(m.key));

const SIZES = ['width', 'front', 'rear', 'blade', 'bladeAhead', 'bladeOffset'] as const;

// what the planner gets on top of a measured outline: it checks the outline as it comes, a photo is good to a centimetre
export const OUTLINE_LEEWAY = 0.01; // m

// the outline moved outwards by d: every side pushed out along its normal, the corners where the pushed sides meet
// (pointed), points that end up within 2 mm of the line through their neighbours dropped, to the millimetre
export function grownOutline(o: Outline, d: number): Outline {
  const n = o.length;
  const area = o.reduce((a, [x, y], i) => a + x * o[(i + 1) % n][1] - o[(i + 1) % n][0] * y, 0);
  const side = area > 0 ? 1 : -1; // counter-clockwise: outwards is to the right of each side
  const normal = (i: number) => {
    const [x0, y0] = o[i];
    const [x1, y1] = o[(i + 1) % n];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    return [(side * (y1 - y0)) / len, (side * -(x1 - x0)) / len];
  };
  const out: Outline = o.map(([x, y], i) => {
    const a = normal((i - 1 + n) % n);
    const b = normal(i);
    // the corner's direction, as long as its two sides need: d / cos(half the turn)
    const s = 1 + a[0] * b[0] + a[1] * b[1];
    if (s < 1e-6) return [x + d * a[0], y + d * a[1]];
    return [x + (d * (a[0] + b[0])) / s, y + (d * (a[1] + b[1])) / s];
  });
  const kept = out.filter((p, i) => {
    const [ax, ay] = out[(i - 1 + n) % n];
    const [bx, by] = out[(i + 1) % n];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    return Math.abs((by - ay) * (p[0] - ax) - (bx - ax) * (p[1] - ay)) / len >= 0.002;
  });
  return kept.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
}

// the model whose measured outline this is
export const modelByOutline = (o: Outline): MowerModel | undefined => {
  const key = JSON.stringify(o);
  return MOWER_MODELS.find((m) => m.outline && JSON.stringify(m.outline) === key);
};

// a stored outline back to its model's measured one, when it is that one (as measured or grown for the planner)
export function measuredOutline(o: Outline | undefined): Outline | undefined {
  if (!o) return undefined;
  const key = JSON.stringify(o);
  const m = MOWER_MODELS.find((x) => x.outline && (JSON.stringify(x.outline) === key || JSON.stringify(grownOutline(x.outline, OUTLINE_LEEWAY)) === key));
  return m?.outline ?? o;
}

// the size of the body a form holds, null while it holds none
const BODY_SIZES = ['robot_width', 'robot_front', 'robot_rear'] as const;
export type BodySize = (key: (typeof BODY_SIZES)[number]) => number | null;
const sameSize = (s: Geometry['settings'], size: BodySize, from: 'value' | 'default') =>
  BODY_SIZES.every((k) => Math.abs((size(k) ?? NaN) - Number(s[k]?.[from])) < 0.0005);
// the sizes MowBite OS has for its platform
export const platformSized = (s: Geometry['settings'], size: BodySize) => sameSize(s, size, 'default');

// the platform has an outline and it was taken away: the mower goes by the rectangle
export const outlineCleared = (o: {value: unknown; default?: unknown} | undefined) => !!outlineOf(o?.default) && !outlineOf(o?.value);

// the outline MowBite OS goes by with these sizes (robot.geometry), saved or not: one set for the mower stays, the
// platform's only counts with the platform's sizes. null: the rectangle
export function osOutline(s: Geometry['settings'], size: BodySize): Outline | null {
  const set = s.robot_outline;
  if (!set) return null;
  const points = set.stored || sameSize(s, size, 'value') ? set.value : platformSized(s, size) ? set.default : null;
  return measuredOutline(outlineOf(points)) ?? null;
}

// the outline as the planner gets it: a model's measured one with the leeway, any other as it was stored
export function plannerOutline(o: Outline): Outline {
  return modelByOutline(o) ? grownOutline(o, OUTLINE_LEEWAY) : o;
}

// the model with these sizes, to the millimetre
export function modelOf(s: MowerSizes | undefined): string | null {
  const b = sizesBody(s);
  if (!b) return null;
  const mm = (v: number) => Math.round(v * 1000);
  const model = MOWER_MODELS.find((m) => {
    const p = sizesBody(m.sizes)!;
    return SIZES.every((k) => mm(p[k]) === mm(b[k]));
  });
  return model?.key ?? null;
}

// where a model's outline was measured, for the sizes cards
export const measuredWhere = (m: MowerModel) => tr(m.outlineOnMower ? 'on the mower' : 'on a photo from straight above');

// the model with a measured outline these sizes are exactly: its outline goes with them on its own, unless the
// rectangle is kept
export function autoOutlineModel(s: MowerSizes | undefined, keepRectangle?: boolean) {
  if (keepRectangle) return undefined;
  const key = modelOf(s);
  return MOWER_MODELS.find((m) => m.key === key && m.outline);
}

// the sizes set in the app with their model's outline, while none is stored
export function withModelOutline(s: MowerSizes | undefined, keepRectangle?: boolean): MowerSizes | undefined {
  if (!s || outlineOf(s.outline)) return s;
  const m = autoOutlineModel(s, keepRectangle);
  return m ? {...s, outline: m.outline} : s;
}

// the planner's sizes in the app's terms
export function plannerSizes(s: PlannerSettings | null | undefined): MowerSizes {
  const v = (key: string) => num(s, key) ?? undefined;
  return {
    width: v('robot_width'),
    front: v('robot_front'),
    rear: v('robot_rear'),
    blade: v('mower_width'),
    bladeAhead: v('blade_ahead'),
    bladeOffset: v('blade_offset'),
  };
}

// seconds for one turn of a drawn blade: 2.5 s at 2400 rpm (the real 40 a second would only blur), in half seconds
// so a wobbling rpm doesn't keep restarting the animation
export function bladeSeconds(rpm: number): number {
  const s = Math.min(10, Math.max(0.8, 6000 / Math.abs(rpm || 1)));
  return Math.max(1, Math.round(s * 2)) / 2;
}

type P = {x: number; y: number};

// Gentle bends of a recorded track drawn round: between two of its points a curve through both (centripetal
// Catmull-Rom), where the track bends less than ROUND_UP_TO at an end. Sharper turns stay corners, the mower turns on
// the spot there. Only for drawing: the points are kept, every one of them is on the curve
const ROUND_UP_TO = (40 * Math.PI) / 180;
const ROUND_FROM = (1.5 * Math.PI) / 180;
const ROUND_STEP = 0.05; // m between the points added on a bend
const turnAt = (a: P, b: P, c: P) => Math.abs(Math.atan2(Math.sin(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)), Math.cos(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x))));

function catmullRom(p0: P, p1: P, p2: P, p3: P, t: number): P {
  const knot = (a: P, b: P) => Math.max(1e-6, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
  const t1 = knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const mix = (a: P, b: P, ta: number, tb: number): P => ({
    x: ((tb - u) * a.x + (u - ta) * b.x) / (tb - ta),
    y: ((tb - u) * a.y + (u - ta) * b.y) / (tb - ta),
  });
  const a1 = mix(p0, p1, 0, t1);
  const a2 = mix(p1, p2, t1, t2);
  const a3 = mix(p2, p3, t2, t3);
  return mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2);
}

export function roundBends<T extends P>(pts: readonly T[]): T[] {
  if (pts.length < 3) return pts.slice();
  const bend = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? 0 : turnAt(pts[i - 1], p, pts[i + 1])));
  const gentle = (i: number) => bend[i] > ROUND_FROM && bend[i] < ROUND_UP_TO;
  const out: T[] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if ((gentle(i) || gentle(i + 1)) && len > 2 * ROUND_STEP) {
      // a corner or a straight bit at an end: the curve leaves along this piece, it doesn't swing out there
      const p0 = gentle(i) ? pts[i - 1] : {x: 2 * p1.x - p2.x, y: 2 * p1.y - p2.y};
      const p3 = gentle(i + 1) ? pts[i + 2] : {x: 2 * p2.x - p1.x, y: 2 * p2.y - p1.y};
      const n = Math.min(10, Math.ceil(len / ROUND_STEP));
      for (let k = 1; k < n; k++) out.push({...p1, ...catmullRom(p0, p1, p2, p3, k / n)});
    }
    out.push(p2);
  }
  return out;
}

// shorter steps of the track don't say which way the mower drove
const MIN_STEP = 0.05; // m
// the heading is taken over at least this much track, gps wobble on short steps would swing the blade about. The points
// on the way get it once it's known, so a lane is straight from its first point on
const SMOOTH = 0.25; // m
// a shorter step (from 2 * MIN_STEP) turning further than this is a turn, the mower moving over to the next lane
const SPIN = Math.PI / 3;
// the blade swings round where the track bends, drawn in steps of 15°
const SWING_STEP = Math.PI / 12;

const turned = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const towards = (a: P, b: P) => Math.atan2(b.y - a.y, b.x - a.x);

// where the strip of a stretch stood after its last point, the stretch can go on from there
export interface SwathState {
  heading: number | null;
  // where the heading was taken last, and the points since then that wait for the next one
  from: P;
  waiting: P[];
  // the last two points of the strip (none yet while the first heading isn't known)
  end: [P, P] | null;
}

const bladeAt = (b: BladeCut) => (p: P, h: number) => ({
  x: p.x + Math.cos(h) * b.bladeAhead - Math.sin(h) * b.bladeOffset,
  y: p.y + Math.sin(h) * b.bladeAhead + Math.cos(h) * b.bladeOffset,
});

// the strip the blade cut along a stretch of track driven with the blades on: the blade's centre, ahead of and beside
// the point the track follows, with the heading taken from the way it drove (it mows forwards). One line, drawn as wide
// as the blade; the round blade's ends are only at the start and the end of the stretch (swathEnd).
// before: where the part of the stretch before ended, for a trail that comes in chunks; the strip begins with its last
// point then. Empty while there's nothing to draw. The state after the last point, for the part after it
export function swathAfter(points: readonly P[], b: BladeCut, before: SwathState | null): {strip: P[]; state: SwathState | null} {
  const blade = bladeAt(b);
  const strip: P[] = before?.end ? [before.end[1]] : [];
  let heading = before?.heading ?? null;
  let from = before?.from ?? points[0];
  if (!from) return {strip: [], state: null};
  const waiting = before ? before.waiting.slice() : [];
  for (let i = before ? 0 : 1; i < points.length; i++) {
    const to = points[i];
    const seen = waiting[waiting.length - 1] ?? from;
    if (to.x === seen.x && to.y === seen.y) continue;
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const step = towards(from, to);
    if (d < SMOOTH && (heading === null || d < 2 * MIN_STEP || Math.abs(turned(step, heading)) <= SPIN)) {
      waiting.push(to);
      continue;
    }
    // it drove from `from` to here that way: where the track bends the blade swings round first
    if (heading === null) strip.push(blade(from, step));
    else {
      const turn = turned(step, heading);
      const steps = Math.ceil(Math.abs(turn) / SWING_STEP);
      for (let s = 1; s <= steps; s++) strip.push(blade(from, heading + (turn * s) / steps));
    }
    for (const q of waiting) strip.push(blade(q, step));
    strip.push(blade(to, step));
    waiting.length = 0;
    heading = step;
    from = to;
  }
  const drawn = strip.length > 1;
  const end: [P, P] | null = drawn ? [strip[strip.length - 2], strip[strip.length - 1]] : (before?.end ?? null);
  return {strip: drawn ? strip : [], state: {heading, from, waiting, end}};
}

// where a stretch ends: the points still waiting for a heading go on with the last one, or the way they went when
// there's none yet. Empty when there's nothing more to draw
export function swathTail(state: SwathState, b: BladeCut): P[] {
  const last = state.waiting[state.waiting.length - 1];
  if (!last) return [];
  const blade = bladeAt(b);
  if (state.heading !== null) return [state.end![1], ...state.waiting.map((q) => blade(q, state.heading!))];
  if (Math.hypot(last.x - state.from.x, last.y - state.from.y) < MIN_STEP) return [];
  const h = towards(state.from, last);
  return [state.from, ...state.waiting].map((q) => blade(q, h));
}

// the whole strip of a stretch as one line
export function swathLine(points: readonly P[], b: BladeCut): P[] {
  const {strip, state} = swathAfter(points, b, null);
  return [...strip, ...(state ? swathTail(state, b).slice(strip.length ? 1 : 0) : [])];
}

// the half of the blade's circle beyond the end of a strip (at points[1], coming from points[0]): where it started or
// stopped mowing the strip is round. In whatever coordinates the points are, r in them as well
export function swathEnd(from: P, end: P, r: number): P[] {
  const len = Math.hypot(end.x - from.x, end.y - from.y) || 1;
  const d = {x: (end.x - from.x) / len, y: (end.y - from.y) / len};
  const steps = 8;
  return Array.from({length: steps + 1}, (_, i) => {
    const a = -Math.PI / 2 + (Math.PI * i) / steps;
    // turned from d by a: the left side, ahead, the right side
    return {x: end.x + r * (d.x * Math.cos(a) - d.y * Math.sin(a)), y: end.y + r * (d.x * Math.sin(a) + d.y * Math.cos(a))};
  });
}

// clipper works in integers, this is 0.01 mm
const SCALE = 1e5;
const toPath = (o: P[]) => o.map((p) => ({X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE)}));
const fromPath = (p: ClipperLib.Path): P[] => p.map((q) => ({x: q.X / SCALE, y: q.Y / SCALE}));

// all the same way round: with clipper's nonzero fill one going the other way would cancel out where they overlap
const ccw = (p: ClipperLib.Path) => (ClipperLib.Clipper.Orientation(p) ? p : [...p].reverse());

// subject: outlines turned the same way round, unless asIs (a result of clipper's with its holes the other way round)
function clipAll(type: ClipperLib.ClipType, subject: ClipperLib.Paths, cut: ClipperLib.Paths = [], asIs = false): ClipperLib.Paths {
  const c = new ClipperLib.Clipper();
  c.AddPaths(asIs ? subject : subject.map(ccw), ClipperLib.PolyType.ptSubject, true);
  if (cut.length) c.AddPaths(cut.map(ccw), ClipperLib.PolyType.ptClip, true);
  const out: ClipperLib.Paths = [];
  c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

// grown by delta m with round corners, shrunk for a delta below 0
function grow(paths: ClipperLib.Paths, delta: number): ClipperLib.Paths {
  const co = new ClipperLib.ClipperOffset(2, 0.002 * SCALE);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out: ClipperLib.Paths = [];
  co.Execute(out, delta * SCALE);
  return out;
}

// an obstacle's real edge: its outline shrunk by half the mower's width, the biggest piece of it (null when nothing
// is left of it)
export function insideEdge(outline: P[], body: MowerBody): P[] | null {
  const pieces = outline.length >= 3 ? grow([ccw(toPath(outline))], -body.width / 2) : [];
  return biggest(pieces);
}

const biggest = (pieces: ClipperLib.Paths): P[] | null => {
  if (!pieces.length) return null;
  const size = (p: ClipperLib.Path) => Math.abs(ClipperLib.Clipper.Area(p));
  return fromPath(pieces.reduce((a, b) => (size(b) > size(a) ? b : a)));
};

// obstacles and ways closer than this are one where they meet
const TOUCH = 0.05;

// outlines shrunk by half the width together, so where they meet there's no edge between them: grown by TOUCH, as one,
// shrunk by half the width and TOUCH (a result of clipper's, holes the other way round)
function joinedInside(outlines: P[][], body: MowerBody): ClipperLib.Paths {
  const joined = clipAll(ClipperLib.ClipType.ctUnion, grow(outlines.map((o) => ccw(toPath(o))), TOUCH), [], true);
  return grow(joined, -body.width / 2 - TOUCH);
}

// the paths of a clipper result whose box overlaps the path's: the others can't reach into what's cut with it
const boxesOf = new WeakMap<ClipperLib.Paths, number[][]>();
const boxOf = (path: ClipperLib.Path) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const q of path) [x0, y0, x1, y1] = [Math.min(x0, q.X), Math.min(y0, q.Y), Math.max(x1, q.X), Math.max(y1, q.Y)];
  return [x0, y0, x1, y1];
};
function near(paths: ClipperLib.Paths, path: ClipperLib.Path): ClipperLib.Paths {
  let boxes = boxesOf.get(paths);
  if (!boxes) boxesOf.set(paths, (boxes = paths.map(boxOf)));
  const [x0, y0, x1, y1] = boxOf(path);
  return paths.filter((_, i) => boxes[i][0] <= x1 && boxes[i][2] >= x0 && boxes[i][1] <= y1 && boxes[i][3] >= y0);
}

// paths of a clipper result cut by another one, both as they are
function cutBy(type: ClipperLib.ClipType, subject: ClipperLib.Paths, cut: ClipperLib.Paths): ClipperLib.Paths {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(cut, ClipperLib.PolyType.ptClip, true);
  const out: ClipperLib.Paths = [];
  c.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

// what the real edges are cut from: a way's the obstacles and ways shrunk together. an obstacle's the same, but one
// lying in the ways is shrunk all round (the mower drove round it on the way), together with the other obstacles and
// the ways none of them touches
interface Insides {
  ways: ClipperLib.Paths;
  obstacles: ClipperLib.Paths;
  // the ways and the obstacles lying in them: what's in an obstacle there isn't lawn
  paved: ClipperLib.Paths;
  // the obstacles' real edges and the lawn in them (realEdges), once asked for
  edges?: {real: P[][]; grass: P[][]};
}

// a clipper result smaller than a square centimeter is nothing
const nothing = (paths: ClipperLib.Paths) => paths.reduce((s, p) => s + Math.abs(ClipperLib.Clipper.Area(p)), 0) < 1e-4 * SCALE * SCALE;

// how big a pin's square is (m across), its picture stands in the middle (pinAt)
export const PIN_SIDE = 0.1;

// a pin's square: 4 corners PIN_SIDE apart along the map's axes, a millimeter off at most (kept as floats)
function pinShaped(o: readonly P[]): boolean {
  if (o.length !== 4) return false;
  const xs = o.map((p) => p.x);
  const ys = o.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  return near(x1 - x0, PIN_SIDE) && near(y1 - y0, PIN_SIDE) && o.every((p) => (near(p.x, x0) || near(p.x, x1)) && (near(p.y, y0) || near(p.y, y1)));
}

// a picture standing by itself (decoration with pin set): no area of its own, only where it stands. an older openmower
// drops pin when saving, its square still says it
export const isPin = (a: MapArea) => a.properties.type === 'decor' && (a.properties.pin === true || pinShaped(a.outline));

// where a pin stands: the middle of its square
export function pinAt(a: MapArea): P {
  const xs = a.outline.map((p) => p.x);
  const ys = a.outline.map((p) => p.y);
  return {x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2};
}

// what stands in the garden: an obstacle, or decoration the mower doesn't know (only a picture), drawn the same. a pin
// doesn't, the lawn and the edges go on under it
export const standing = (a: MapArea) => a.properties.type === 'obstacle' || (a.properties.type === 'decor' && !isPin(a));
// an area drawn as a picture in the garden: what stands there, and the ways
export const hasPicture = (a: MapArea) => standing(a) || a.properties.type === 'nav';

// the obstacles and ways (outline at least 3 points)
const sidesOf = (areas: readonly MapArea[]) => areas.filter((a) => hasPicture(a) && a.outline.length >= 3);

// the last one worked out, again only when an obstacle's or a way's outline or the body changes, not for a lawn moved
let insidesLast: {obstacles: P[][]; ways: P[][]; body: MowerBody; out: Insides} | null = null;
const same = (a: P[][], b: P[][]) => a.length === b.length && a.every((o, i) => o === b[i]);

function insidesOf(sides: MapArea[], body: MowerBody): Insides {
  const obstacles = sides.filter(standing).map((a) => a.outline);
  const ways = sides.filter((a) => !standing(a)).map((a) => a.outline);
  const last = insidesLast;
  if (last && last.body === body && same(last.obstacles, obstacles) && same(last.ways, ways)) return last.out;
  const all = joinedInside([...obstacles, ...ways], body);
  // the obstacles lying in the ways (within TOUCH of them, across where two meet too), and the ways they touch (as
  // close as joinedInside makes one of them)
  const around = ways.map((w) => grow([ccw(toPath(w))], TOUCH));
  const onWays = grow(ways.map((w) => ccw(toPath(w))), TOUCH);
  const touched = new Set<number>();
  const lying = obstacles.filter((o) => {
    const path = [ccw(toPath(o))];
    if (!ways.length || !nothing(cutBy(ClipperLib.ClipType.ctDifference, path, onWays))) return false;
    const near = grow(path, TOUCH);
    around.forEach((a, k) => {
      if (cutBy(ClipperLib.ClipType.ctIntersection, near, a).length) touched.add(k);
    });
    return true;
  });
  // they lose the strip along their edges: what of them isn't in the ones shrunk without the ways they touch
  const apart = lying.length ? joinedInside([...obstacles, ...ways.filter((_, k) => !touched.has(k))], body) : null;
  const strip = apart ? cutBy(ClipperLib.ClipType.ctDifference, clipAll(ClipperLib.ClipType.ctUnion, lying.map(toPath)), apart) : null;
  const out: Insides = {
    ways: all,
    obstacles: strip ? cutBy(ClipperLib.ClipType.ctDifference, all, strip) : all,
    paved: clipAll(ClipperLib.ClipType.ctUnion, [...ways, ...lying].map(toPath)),
  };
  insidesLast = {obstacles, ways, body, out};
  return out;
}

const insidesCache = new WeakMap<readonly MapArea[], {body: MowerBody; out: Map<string, P[] | null>}>();
// an outline's real edge with what it was cut from and the paths of that reaching it
const edgeCache = new WeakMap<P[], {from: ClipperLib.Paths; near: ClipperLib.Paths; edge: P[] | null}>();
const samePaths = (a: ClipperLib.Paths, b: ClipperLib.Paths) =>
  a.length === b.length && a.every((p, i) => p.length === b[i].length && p.every((q, k) => q.X === b[i][k].X && q.Y === b[i][k].Y));

// the real edge of every obstacle and way by its id: its outline in the ones shrunk together, the biggest piece (null
// when nothing is left of it). worked out again only for other areas or another body, an outline only when it or
// what it's cut from changed where it reaches it
export function realInsides(areas: readonly MapArea[], body: MowerBody): Map<string, P[] | null> {
  const hit = insidesCache.get(areas);
  if (hit && hit.body === body) return hit.out;
  const list = sidesOf(areas);
  const inside = insidesOf(list, body);
  const out = new Map(
    list.map((a): [string, P[] | null] => {
      const from = standing(a) ? inside.obstacles : inside.ways;
      let known = edgeCache.get(a.outline);
      if (!known || known.from !== from) {
        const path = ccw(toPath(a.outline));
        const reach = near(from, path);
        const edge = known && samePaths(known.near, reach) ? known.edge : biggest(cutBy(ClipperLib.ClipType.ctIntersection, [path], reach));
        known = {from, near: reach, edge};
        edgeCache.set(a.outline, known);
      }
      return [a.id, known.edge];
    }),
  );
  insidesCache.set(areas, {body, out});
  return out;
}

// Where the edges really are: the outlines were recorded with the middle of the mower driving along them, the body
// reached half its width further. So the mowing areas together grown by that, and obstacles shrunk by it (one the
// mower drove round smaller than that leaves nothing), obstacles and ways side by side together. grass: what's lawn
// too between the lines and the real edges, outside the mowing areas and inside the obstacles
// outlines as one, without edges where they meet or overlap
export function joinedOutlines(outlines: readonly P[][]): P[][] {
  return clipAll(ClipperLib.ClipType.ctUnion, outlines.filter((o) => o.length >= 3).map(toPath)).map(fromPath);
}

// the lawns' real edge and the lawn outside them, the last ones worked out: again only when a lawn's outline or the body
// changes, not for an obstacle moved
let lawnsLast: {outlines: P[][]; body: MowerBody; lawn: P[][]; outside: P[][]} | null = null;

export function realEdges(
  areas: readonly MapArea[],
  body: MowerBody,
): {lawn: P[][]; obstacles: P[][]; grass: {outside: P[][]; obstacles: P[][]}} {
  const outlines = areas.filter((a) => a.properties.type === 'mow' && a.outline.length >= 3).map((a) => a.outline);
  if (!lawnsLast || lawnsLast.body !== body || !same(lawnsLast.outlines, outlines)) {
    const mow = outlines.map(toPath);
    const lawn = grow(clipAll(ClipperLib.ClipType.ctUnion, mow), body.width / 2);
    lawnsLast = {outlines, body, lawn: lawn.map(fromPath), outside: clipAll(ClipperLib.ClipType.ctDifference, lawn, mow, true).map(fromPath)};
  }
  const sides = sidesOf(areas);
  const inside = insidesOf(sides, body);
  if (!inside.edges) {
    const obstacles = clipAll(
      ClipperLib.ClipType.ctUnion,
      sides.filter(standing).map((a) => toPath(a.outline)),
    );
    // the lawn in them only where it borders lawn, not on a way
    const strip = cutBy(ClipperLib.ClipType.ctDifference, obstacles, inside.obstacles);
    inside.edges = {
      real: cutBy(ClipperLib.ClipType.ctIntersection, obstacles, inside.obstacles).map(fromPath),
      grass: (inside.paved.length ? cutBy(ClipperLib.ClipType.ctDifference, strip, inside.paved) : strip).map(fromPath),
    };
  }
  return {
    lawn: lawnsLast.lawn,
    obstacles: inside.edges.real,
    grass: {
      outside: lawnsLast.outside,
      obstacles: inside.edges.grass,
    },
  };
}
