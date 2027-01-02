// app settings (map colors, icons). shared through the mower when the app runs from the docker image
// (docker/settings.cgi), otherwise per device. localStorage is also the cache so they're there
// before the request comes back, and per mower under its id.

import type {GardenLife} from '@/components/gardenLife';
import type {AwayAddress} from './away';
import {DASHES, isPicture, leastOpacity, lookVars, PALETTES, paletteOf, SIZES, THINGS, thingOf, WIDTHS, type MapThing, type Palette, type ThingKey, type ThingLook} from './mapThings';
import {mergeChanges} from './mergeChanges';
import {apiBase, APP_MOWER_SCRIPT, isDemo, leaveRemoved, mowerFetch, readStored, selectedMower, selectedMowerId, writeStored} from './mowers';
import {isApp} from './native';

type MapColor = {key: ThingKey; value: string; from?: ThingKey};
const COLORS: readonly (MapColor & Pick<MapThing, 'kind' | 'width'>)[] = THINGS;

// a map color with the ones the user picked, and what it is without its own one
export const colorOf = ({key, value, from}: MapColor, own: Settings['colors'] = {}): string => own[key] ?? (from && own[from]) ?? value;
export const defaultColor = (key: ThingKey): string => thingOf(key).value;
// the garden style has colors of its own for lines and points, one picked by the user goes before them (--own-…). its
// areas are pictures: a color picked for one of them doesn't get there through what takes it over
const gardenFrom = ({from}: MapColor) => (from && !isPicture(thingOf(from)) ? from : undefined);

// another mower running MowBite, the app can switch to it
export interface OtherMower {
  id: string;
  name: string;
  host: string; // name or ip in the local network
  appPort?: number; // MowBite's, without one mowers' appPort has it
  wsPort?: number; // OpenMower's mqtt websocket, 9001
  prefix?: string;
  // for away from home (lib/away)
  away?: AwayAddress;
  // one the app had entered there itself and the owner took out, it isn't entered again
  noAway?: string;
}

export interface Settings {
  colors?: Partial<Record<ThingKey, string>>;
  // the world of colors under them
  palette?: Palette;
  // how they're drawn besides, on the map and in its settings (lib/mapThings)
  mapThings?: Partial<Record<ThingKey, ThingLook>>;
  // sizes are factors, 1 = default
  // dockRealSize: without it a dock drawn as a station from above is at its real size, not smaller than the size set
  icons?: {mower?: string; dock?: string; mowerSize?: number; dockSize?: number; mowerRealSize?: boolean; dockRealSize?: boolean};
  // map on the dashboard: only while driving (default) or always; hidden: what the status card leaves out (lib/dashboard);
  // camera: a camera's picture on it, off unless switched on (it streams while the dashboard is open);
  // model: the status card with the 3D model, temps3d: the temperatures shown at it. hidden3d: what the 3D view leaves out (lib/mower3d/parts), sun3d,
  // weather3d and logo3d: the light, the weather and the maker's logo in both, on unless switched off;
  // realMap: its map and the map tab's drawn realistic, off unless switched on
  dashboard?: {map?: 'auto' | 'always'; hidden?: string[]; camera?: boolean; model?: boolean; temps3d?: string[]; hidden3d?: string[]; sun3d?: boolean; weather3d?: boolean; logo3d?: boolean; realMap?: boolean};
  // weather on the dashboard from open-meteo, off unless switched on (it sends the rough position there)
  weather?: boolean;
  // the strip of grass along the bottom, on unless switched off
  grass?: boolean;
  // leaves drifting down in autumn, on unless switched off
  leaves?: boolean;
  // name of the mower this app runs on, and the other ones to switch to
  thisName?: string;
  mowers?: OtherMower[];
  // own aerial imagery source, xyz tile url, and the user's own ArcGIS key for Esri World Imagery. offsets: [east, north] in m
  // a source's pictures are moved by, where they don't line up with the map
  imagery?: {url?: string; attribution?: string; esriKey?: string; offsets?: Record<string, [number, number]>};
  // how the maps are drawn: plain colored areas (default) or garden, from above like the guides (components/gardenLook)
  mapStyle?: 'garden';
  // the garden style's picture of a way or an obstacle by area id, picked under the map (else from its name)
  looks?: Record<string, string>;
  // the color picked for an area's picture that comes in several (a parasol's fabric, a roof), by area id
  lookVariants?: Record<string, string>;
  // how big an area's tree, parasol or bushes are drawn in meters (across), by area id
  lookSizes?: Record<string, number>;
  // which way an area's picture lies or a cantilever parasol reaches, degrees on the map drawing (0 east, 90 south), by
  // area id
  lookTurns?: Record<string, number>;
  // an area's parasol folded up, by area id
  lookClosed?: Record<string, boolean>;
  // the ground under and round an area's picture (gardenPictures' GROUND_KEYS), by area id, else the picture's own
  lookGrounds?: Record<string, string>;
  // what makes the garden style come alive (components/gardenLife), each off unless switched on
  garden?: Partial<GardenLife>;
  // the mower's sizes in meters for its outline and the strip its blade cuts on the map (lib/mowerBody)
  // outline: the body's real contour from above, [ahead, left] in meters around the same point, the rectangle without it
  mower?: {width?: number; front?: number; rear?: number; blade?: number; bladeAhead?: number; bladeOffset?: number; outline?: [number, number][]};
  // sizes that are exactly a model's with a measured outline take that outline on their own (lib/mowerBody): keepRectangle
  // stays with the rectangle instead, autoOutline is the model whose outline the app gave the MowBite Planner by itself
  keepRectangle?: boolean;
  autoOutline?: string;
  // the note that the planner picks the passes and the lane spacing since an update was read (lib/plannerNews)
  layoutNoted?: boolean;
  // the offer of the dashboard in 3D was answered, or the model switched (lib/modelNews)
  modelNoted?: boolean;
  // the same for the realistic map
  mapNoted?: boolean;
  // after every finished mow the container asks the MowBite Planner what the track left unmowed and mows that right
  // away when it's at least min m² (docker/scheduler.sh), off unless switched on
  // tz and pos: the time zone and the place for "not in the dark", for the container without a schedule saved
  leftovers?: {auto?: boolean; min?: number; tz?: string; pos?: string};
}

const STORAGE_KEY = 'appSettings';
const PATH = '/cgi-bin/settings';
// where the settings are kept: with the mower looked at in the android app (it has no mower of its own), with the one
// the page comes from in a browser. a browser looking at another mower keeps that one's own settings (MOWER_KEYS)
// there, ownUrl, the app's (design, colors, the list of mowers) stay home
const homeUrl = () => (isApp() ? apiBase() : '') + PATH;
const ownUrl = () => (!isApp() && apiBase() ? apiBase() + PATH : null);

const NONE: Settings = {};
let current: Settings | null = null;
let shared = false;
const listeners = new Set<() => void>();

// where this device keeps a mower's own settings, by its id ('' the one the page comes from), and the ones of the mower
// looked at. not mowerKey: selectedMower reads the list of mowers from these settings
const ownKey = (id: string) => `${STORAGE_KEY}:${id}`;
const ownId = () => (isApp() ? (selectedMower()?.id ?? '') : selectedMowerId());
const ownStorageKey = () => ownKey(ownId());

// what of the settings is kept by the mower's id: in a browser MOWER_KEYS, in the app everything is the mower's
const ownPart = (s: Settings) => (isApp() ? s : join({}, s));
// the app's part, kept under STORAGE_KEY whichever mower is looked at
const appPart = (s: Settings) => join(s, {});

function load(): Settings {
  if (current) return current;
  const app = readStored<Settings>(STORAGE_KEY) ?? {};
  // a mower with nothing of its own kept yet starts from the app's, with what's the mower's there when it's from before
  // mowers had their own (the first one looked at after the update), else with the defaults for that
  const own = readStored<Settings>(ownStorageKey()) ?? app;
  current = isApp() ? own : join(app, own);
  return current;
}

// the css variables the map is drawn with
export function applyLooks({colors, palette, mapThings}: Pick<Settings, 'colors' | 'palette' | 'mapThings'>) {
  const root = document.documentElement.style;
  const world = paletteOf(palette);
  for (const c of COLORS) {
    const its = world[c.key];
    root.setProperty(`--c-${c.key}`, colorOf(thingOf(c.key, palette), colors));
    // (an empty one takes it out)
    root.setProperty(`--own-${c.key}`, colors?.[c.key] ?? its?.value ?? colors?.[gardenFrom(c) ?? c.key] ?? '');
    for (const [name, value] of Object.entries(lookVars(c, mapThings?.[c.key], its?.opacity))) root.setProperty(`--${name}-${c.key}`, value);
  }
}

// what this page changed of a part goes on top of what's kept there now, another tab's save meanwhile stays
const keep = (key: string, part: (s: Settings) => Settings, was: Settings, next: Settings) =>
  localStorage.setItem(key, JSON.stringify(part(mergeChanges(readStored<Settings>(key) ?? part(was), part(was), part(next)))));

// the demo's settings stay in memory, the ones of this device's mowers are kept as they were
function setLocal(next: Settings) {
  const was = load();
  current = next;
  try {
    if (!isDemo()) {
      keep(STORAGE_KEY, appPart, was, next);
      keep(ownStorageKey(), ownPart, was, next);
      keepBefore();
    }
  } catch {}
  applyLooks(next);
  listeners.forEach((l) => l());
}

// for useSyncExternalStore, the prerendered page has no saved settings (serverSnapshot)
export const settingsStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  snapshot: () => load(),
  serverSnapshot: () => NONE,
};

export function sharedSettings() {
  return shared;
}

// the settings as a container has them, and its version of them (null from an older container). a save says which
// version it started from, when another device saved in between the container answers 409 with its settings and the
// change made here goes on top of those (docker/settings.cgi)
interface Kept {
  server: Settings;
  version: string | null;
  // the file didn't read: server is what this device has, and goes out over it
  unreadable?: boolean;
}
const home: Kept = {server: {}, version: null};
// the mower looked at, in a browser when it's another one than the page's: reached once its settings came
const own: Kept = {server: {}, version: null};
let ownShared = false;

// asked once, everyone asking waits for the same answer. a mower that couldn't be reached (or its container failed) is
// asked again a while later, and what was changed here meanwhile goes on top of what it has
let syncing: Promise<void> | null = null;
// the settings as the mowers had them when last asked or saved to: what differs from them was changed on this device and
// hasn't got there yet. kept on this device while there is such a change (a save that failed, a mower out of reach), the
// next time it's reached that goes on top of what it has then. null: not asked yet or no container to keep them on,
// what's kept from an earlier time stays then
let before: Settings | null = null;
const beforeKey = (id: string) => `${STORAGE_KEY}Before:${id}`;
// in a browser the app's part goes to the page's container whichever mower is looked at, it's kept aside on its own
const APP_BEFORE = `${STORAGE_KEY}Before`;
// a part is kept aside while this device keeps it otherwise than the mowers have it, another tab's change too (not the demo)
function keepBefore() {
  const b = before;
  if (!b || isDemo()) return;
  // both as this device keeps them: as json, a part left empty taken out
  const kept = (s: Settings, part: (s: Settings) => Settings) => sorted(part(JSON.parse(JSON.stringify(s))));
  const aside = (key: string, keptAt: string, part: (s: Settings) => Settings) => {
    try {
      if (kept(b, part) !== kept(readStored<Settings>(keptAt) ?? {}, part)) localStorage.setItem(key, JSON.stringify(part(b)));
      else localStorage.removeItem(key);
    } catch {}
  };
  aside(beforeKey(ownId()), ownStorageKey(), ownPart);
  if (!isApp()) aside(APP_BEFORE, STORAGE_KEY, appPart);
}
// what was kept aside for the mower looked at and in a browser for the app, null for none
function keptBefore(): Settings | null {
  if (isDemo()) return null;
  const own = readStored<Settings>(beforeKey(ownId()));
  if (isApp()) return own;
  const app = readStored<Settings>(APP_BEFORE);
  return app || own ? join(app ?? load(), own ?? load()) : null;
}
// the settings as the mowers have them now, the other mower's own part as before while it couldn't be saved there
function agreed(): Settings {
  return ownUrl() ? join(home.server, ownShared ? own.server : (before ?? {})) : home.server;
}
// a mower taken out of the list: its settings kept on this device go
export function forgetOwnSettings(id: string) {
  writeStored(ownKey(id), null);
  writeStored(beforeKey(id), null);
}
// first after 30 s, then each time twice as long up to half an hour
let wait = 30000;
let retry: ReturnType<typeof setTimeout> | undefined;
const again = () => {
  if (retry) return;
  retry = setTimeout(() => {
    retry = undefined;
    syncing = null;
    void syncSettings();
  }, wait);
  wait = Math.min(wait * 2, 1800000);
};
// a save that got there: what was sent is the mowers' now. one that didn't is sent again a while later
const sent = (p: Promise<void>) =>
  p.then(() => {
    before = agreed();
    keepBefore();
  }, again);
// a container's settings and their version asked for into k, false when none answers there (the page isn't served by
// one). an answer that a save's answer overtook is dropped, that one is newer
async function fetchKept(k: Kept, url: string): Promise<boolean> {
  const was = k.server;
  const res = await mowerFetch(url, {cache: 'no-store'});
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) {
    // (no container behind it answers that way for good)
    if (res.status >= 500) throw new Error(`settings ${res.status}`);
    return false;
  }
  // a file that isn't json any more (two saves at once in an older container): this device's settings stay and go over it
  const data = await res.json().catch(() => null);
  const readable = !!data && typeof data === 'object';
  const got: Kept = {server: readable ? data : load(), version: res.headers.get('X-Settings-Version') || null, unreadable: !readable};
  if (k.server === was) Object.assign(k, got);
  return true;
}
export function syncSettings(): Promise<void> {
  syncing ??= (async () => {
    before ??= keptBefore() ?? load();
    try {
      if (!(await fetchKept(home, homeUrl()))) {
        // where one answered before, something else does now (another network): asked again
        if (shared) again();
        else before = null;
        return;
      }
      shared = true;
      const o = ownUrl();
      // undefined: not reached
      const gotOwn = o ? await fetchKept(own, o).catch(() => undefined) : false;
      if (gotOwn) ownShared = true;
      // the other mower's own settings as it had them while it can't be reached, it's asked again a while later. one
      // without a container (it answers, but not with settings) keeps them here
      if (gotOwn === undefined) again();
      const server = o ? join(home.server, gotOwn ? own.server : gotOwn === false ? load() : (before ?? load())) : home.server;
      const mine = load();
      const base = before ?? mine;
      const changed = home.unreadable || sorted(mine) !== sorted(base);
      const next = changed ? mergeChanges(server, base, mine) : server;
      before = server;
      setLocal(next);
      if (changed) saving = sent(saving.then(() => pushAll(next)));
      void saving.then(leaveRemoved);
    } catch {
      // not reached: kept here for now
      again();
    }
  })();
  return syncing;
}

// settings as text with their keys in order, the same for the same settings put together in another order (join)
const inOrder = (v: unknown) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v;
const sorted = (s: Settings) => JSON.stringify(s, (_, v) => inOrder(v));

// what a save sends where: everything home, or with another mower looked at in a browser the app's settings home and
// that mower's own to it. a part that didn't change isn't sent
async function pushAll(next: Settings) {
  const o = ownUrl();
  if (!o) return push(home, homeUrl(), () => current ?? next, (merged) => merged);
  const homeOf = () => join(current ?? next, home.server);
  if (sorted(homeOf()) !== sorted(home.server)) await push(home, homeUrl(), homeOf, (merged) => join(merged, current ?? {}));
  const ownOf = () => join(own.server, current ?? next);
  if (ownShared && sorted(ownOf()) !== sorted(own.server)) await push(own, o, ownOf, (merged) => join(current ?? {}, merged));
}

// body: what goes there as the settings here are now, a change made while a save was on its way included. shown: the
// settings here once another device's save got put together with these
async function push(k: Kept, url: string, body: () => Settings, shown: (merged: Settings) => Settings) {
  let next = body();
  for (let tries = 0; tries < 3; tries++) {
    const res = await mowerFetch(url + (k.version ? `?v=${encodeURIComponent(k.version)}` : ''), {
      method: 'POST',
      body: JSON.stringify(next),
    });
    const v = res.headers.get('X-Settings-Version') || null;
    if (res.status !== 409) {
      if (!res.ok) throw new Error(`settings ${res.status}`);
      [k.server, k.version] = [next, v];
      return;
    }
    const theirs: Settings = await res.json();
    next = mergeChanges(theirs, k.server, body());
    [k.server, k.version] = [theirs, v];
    setLocal(shown(next));
  }
  throw new Error('settings changed elsewhere meanwhile');
}

// sliders and color pickers fire on every move, only the last state goes to the mower. one save after another
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> = Promise.resolve();
const pushNow = () => {
  saveTimer = undefined;
  saving = sent(saving.then(() => pushAll(load())));
};
// what the dashboard's news offer (lib/modelNews) by its switch, and the note that it was answered
export const NOTED = {model: 'modelNoted', realMap: 'mapNoted'} as const;
// a change to what the dashboard and the 3D view show
export function saveDashboard(change: NonNullable<Settings['dashboard']>) {
  const cur = settingsStore.snapshot();
  const noted = Object.entries(NOTED).flatMap(([key, note]) => (key in change ? [[note, true]] : []));
  saveSettings({...cur, dashboard: {...cur.dashboard, ...change}, ...Object.fromEntries(noted)});
}
// the realistic map switched in the layers, one setting for the dashboard and the map tab
export const switchRealMap = (realMap: boolean) => saveDashboard({realMap});
// the areas' pictures are drawn somewhere: in the garden style, or on the realistic map
export const drawsPictures = ({mapStyle, dashboard}: Settings) => mapStyle === 'garden' || !!dashboard?.realMap;
// a list of keys with this one in it or not
export const listWith = (list: readonly string[] | undefined, key: string, has: boolean) => [...(list ?? []).filter((k) => k !== key), ...(has ? [key] : [])];
// a value on the dashboard, and switching it. atModel: a temperature at the 3D model, off there until it's picked
export const onDash = ({dashboard}: Settings, key: string, atModel: boolean) => (atModel ? !!dashboard?.temps3d?.includes(key) : !dashboard?.hidden?.includes(key));
export function showOnDash(key: string, on: boolean, atModel: boolean) {
  const {temps3d, hidden} = settingsStore.snapshot().dashboard ?? {};
  saveDashboard(atModel ? {temps3d: listWith(temps3d, key, on)} : {hidden: listWith(hidden, key, !on)});
}

export function saveSettings(next: Settings) {
  setLocal(next);
  if (!shared) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(pushNow, 400);
}

// a save still waiting goes out now, done once it's there (before a reload)
export function flushSettings(): Promise<void> {
  if (saveTimer !== undefined) {
    clearTimeout(saveTimer);
    pushNow();
  }
  return saving;
}

// what's kept for an area's picture by its id: which one, its color, size, direction, folded up and the ground under it
export const LOOK_KEYS = ['looks', 'lookVariants', 'lookSizes', 'lookTurns', 'lookClosed', 'lookGrounds'] as const;
export type LookKey = (typeof LOOK_KEYS)[number];

// what belongs to one mower and its map: its sizes, its and its dock's icons, how its map is drawn and the pictures of
// its areas, its leftovers (its container reads them), the notes about its planner, its 3D model and its realistic map read
export const MOWER_KEYS = ['mower', 'icons', 'keepRectangle', 'autoOutline', 'layoutNoted', ...Object.values(NOTED), 'leftovers', 'mapStyle', 'garden', ...LOOK_KEYS] as const;
// a mower's part of an app's setting: where its aerial imagery is moved to, the values its dashboard leaves out,
// whether it shows its camera, and its 3D view
const MOWER_PARTS = [
  ['imagery', 'offsets'],
  ['dashboard', 'hidden'],
  ['dashboard', 'camera'],
  ['dashboard', 'model'],
  ['dashboard', 'temps3d'],
  ['dashboard', 'hidden3d'],
  ['dashboard', 'sun3d'],
  ['dashboard', 'weather3d'],
  ['dashboard', 'logo3d'],
  ['dashboard', 'realMap'],
] as const;

// the settings of the app from a, the ones of a mower from b
export function join(a: Settings, b: Settings): Settings {
  const out: Record<string, unknown> = {...a};
  for (const k of MOWER_KEYS) {
    if (b[k] !== undefined) out[k] = b[k];
    else delete out[k];
  }
  for (const [k, part] of MOWER_PARTS) {
    const mine = (b[k] as Record<string, unknown> | undefined)?.[part];
    const v: Record<string, unknown> = {...(out[k] as Record<string, unknown> | undefined)};
    if (mine !== undefined) v[part] = mine;
    else delete v[part];
    if (Object.keys(v).length) out[k] = v;
    else delete out[k];
  }
  return out as Settings;
}
// what's kept for some areas' pictures, by area id, a setting not there when there's none
export type KeptLooks = Record<string, {[K in LookKey]?: NonNullable<Settings[K]>[string]}>;

// what's kept for these areas' pictures, to put back later with withLooks
export function looksOf(s: Settings, ids: readonly string[]): KeptLooks {
  const of = (id: string) => Object.fromEntries(LOOK_KEYS.flatMap((k) => (s[k]?.[id] !== undefined ? [[k, s[k]?.[id]]] : [])));
  return Object.fromEntries(ids.map((id) => [id, of(id)]));
}

// the settings with these areas' pictures as kept, a setting that wasn't there taken out. the same settings when
// nothing changes. one emptied stays {}, another device's saved meanwhile is put together with it by area id
export function withLooks(s: Settings, kept: KeptLooks): Settings {
  let out = s;
  for (const k of LOOK_KEYS) {
    let next: Record<string, unknown> | undefined;
    for (const [id, was] of Object.entries(kept)) {
      if (s[k]?.[id] === was[k]) continue;
      next ??= {...s[k]};
      if (was[k] === undefined) delete next[id];
      else next[id] = was[k];
    }
    if (next) out = {...out, [k]: next};
  }
  return out;
}

// the settings with nothing kept for these areas' pictures
export const withoutLooks = (s: Settings, ids: readonly string[]) => withLooks(s, Object.fromEntries(ids.map((id) => [id, {}])));

// these areas' pictures back as kept (looksOf), saved only when that changes anything
export function restoreLooks(kept: KeptLooks) {
  const now = load();
  const next = withLooks(now, kept);
  if (next !== now) saveSettings(next);
}

// what's kept for these areas' pictures taken out (areas deleted), saved only when there was any
export function dropLooks(ids: readonly string[]) {
  const now = load();
  const next = withoutLooks(now, ids);
  if (next !== now) saveSettings(next);
}

// inline in <head>: sets the map's css variables (applyLooks) before anything is drawn, so saved ones don't flash. in the
// app they're the mower's own (load), its bridge is there before this runs. (built when asked, mowers and settings import
// each other)
export const colorBootScript = () => `var c={},t={},q={},P=${JSON.stringify(Object.fromEntries(PALETTES.map((p) => [p.key, p.things])))},W=${JSON.stringify(WIDTHS)},S=${JSON.stringify(SIZES)},D=${JSON.stringify(DASHES)},\
d=${JSON.stringify(COLORS.map((c) => ({key: c.key, value: c.value, from: c.from, garden: gardenFrom(c), width: c.width ?? 1, least: leastOpacity(c)})))};\
try{var s=JSON.parse(localStorage.getItem('${STORAGE_KEY}')||'null');\
if(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()){${APP_MOWER_SCRIPT}\
s=JSON.parse(localStorage.getItem('${ownKey('')}'+m)||'null')||s}c=(s&&s.colors)||{};t=(s&&s.mapThings)||{};q=P[s&&s.palette]||{}}catch(e){}\
d.forEach(function(x){var r=document.documentElement.style,l=t[x.key]||{},p=D[l.dash],y=q[x.key]||{},o=typeof l.opacity=='number'?l.opacity:y.opacity,\
v=function(n,z){if(z)r.setProperty('--'+n+'-'+x.key,z)};\
v('c',c[x.key]||c[x.from]||y.value||(q[x.from]||{}).value||x.value);v('own',c[x.key]||y.value||c[x.garden]);\
v('w',W[l.width]&&W[l.width]*x.width+'px');\
v('d',p&&p.pattern.replace(/W/g,'var(--w-'+x.key+', '+x.width+'px)'));v('l',p&&p.cap);\
v('s',S[l.size]&&'scale('+S[l.size]+')');\
v('o',o!==undefined&&String(Math.min(1,Math.max(x.least,o))))});`;
