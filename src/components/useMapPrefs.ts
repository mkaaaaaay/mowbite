'use client';

import type {ImagerySource} from '@/lib/imagery';
import {GROUPS, layersOf, layersWith, PLAN_STYLES, VIEWS, type Coverage, type GroupKey, type Layer, type PlanStyle, type View} from '@/lib/mapThings';
import {readMower, writeMower} from '@/lib/mowers';
import {settingsStore} from '@/lib/settings';
import {useSyncExternalStore} from 'react';

function read<T>(key: string, parse: (v: string | null) => T, fallback: T): T {
  try {
    return parse(localStorage.getItem(key));
  } catch {
    return fallback;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

const COVERAGE_KEY = 'mapCoverage';

const OFF_AT_FIRST: ReadonlySet<Layer> = new Set(VIEWS[0].off);
const readLayers = (key: string) => read<Layer[]>(key, (v) => [...JSON.parse(v ?? '[]')], []);
// mapHidden: switched off of those on at first, mapShown: switched on of those off at first
function loadHidden() {
  const shown = readLayers('mapShown');
  return new Set<Layer>([...readLayers('mapHidden').filter((l) => !OFF_AT_FIRST.has(l)), ...[...OFF_AT_FIRST].filter((l) => !shown.includes(l))]);
}

// off at first on the realistic map, whatever's ticked for the other styles
const OFF_REAL = ['grid', 'edges', 'body'] as const;
type OffReal = (typeof OFF_REAL)[number];
const REAL_KEY = 'mapRealShown';
const isOffReal = (l: Layer): l is Layer & OffReal => (OFF_REAL as readonly string[]).includes(l);

// what's ticked in the menu
interface Ticked {
  // off by default, it sends the map area to the imagery provider
  imagery: ImagerySource | null;
  // the source picked last, kept while the imagery is off so switching it on brings it back
  lastImagery: ImagerySource | null;
  showGrid: boolean;
  hidden: Set<Layer>;
  planStyle: PlanStyle;
  // each mower's own, its container keeps the gps log
  coverage: Coverage;
  // of what's off at first on the realistic map, what's switched on there
  realShown: Set<OffReal>;
}
interface MapPrefs extends Ticked {
  // groups of the menu switched off as a whole: what's ticked in them stays ticked, the map shows none of it
  groupsOff: Set<GroupKey>;
  ticked: Ticked;
}

// what the map shows of what's ticked. the layers hidden are the same object as before while nothing of them changed: a
// long track and the garden are made anew with another one
function shown(ticked: Ticked, groupsOff: Set<GroupKey>, before?: MapPrefs): MapPrefs {
  const ground = !groupsOff.has('ground');
  const same = before?.groupsOff === groupsOff && before.ticked.hidden === ticked.hidden;
  const more = same ? [] : [...[...groupsOff].flatMap(layersOf), ...layersWith(ticked.hidden)];
  return {
    ...ticked,
    hidden: same ? before.hidden : more.length ? new Set([...ticked.hidden, ...more]) : ticked.hidden,
    showGrid: ground && ticked.showGrid,
    imagery: ground ? ticked.imagery : null,
    coverage: ground ? ticked.coverage : 'off',
    groupsOff,
    ticked,
  };
}
// something's switched off that's on at first, asked only of the layers the menu offers
export const switchedOff = ({hidden, groupsOff, view = (v) => v}: MapPrefs & {view?: (v: View) => View}, offered: (l: Layer) => boolean) =>
  groupsOff.has('ground') || [...hidden].some((l) => offered(l) && !view(VIEWS[0]).off.includes(l));

// the map shows what the view does, asked only of the layers the menu offers
export const showsView = ({hidden, showGrid, coverage, view = (v) => v}: MapPrefs & {view?: (v: View) => View}, shown: View, offered: (l: Layer) => boolean) => {
  const {off, grid} = view(shown);
  return coverage === 'off' && showGrid === grid && GROUPS.flatMap((g) => layersOf(g.key)).every((l) => !offered(l) || hidden.has(l) === off.includes(l));
};

const GROUPS_KEY = 'mapGroupsOff';

function load(): MapPrefs {
  const imagery = read('mapImagery', (v) => (v as ImagerySource | null) || null, null);
  const coverage = readMower<Coverage>(COVERAGE_KEY);
  const off = read<string[]>(GROUPS_KEY, (v) => [...JSON.parse(v ?? '[]')], []);
  return shown(
    {
      imagery,
      lastImagery: read('mapImageryLast', (v) => (v as ImagerySource | null) || null, null) ?? imagery,
      showGrid: read('mapGrid', (v) => v !== 'off', true),
      hidden: loadHidden(),
      planStyle: read<PlanStyle>('planStyle', (v) => (PLAN_STYLES.find((s) => s.key === v) ?? PLAN_STYLES[0]).key, PLAN_STYLES[0].key),
      coverage: coverage === 'gps' || coverage === 'wifi' ? coverage : 'off',
      realShown: new Set(read<OffReal[]>(REAL_KEY, (v) => [...JSON.parse(v ?? '[]')], [])),
    },
    new Set(GROUPS.map((g) => g.key).filter((g) => off.includes(g))),
  );
}

// one for every map of the page, what one switches the others show (the editor stays drawn behind the dashboard)
let prefs: MapPrefs | null = null;
const listeners = new Set<() => void>();
const snapshot = () => (prefs ??= load());
function set(change: Partial<Ticked>, groupsOff = snapshot().groupsOff) {
  const before = snapshot();
  prefs = shown({...before.ticked, ...change}, groupsOff, before);
  listeners.forEach((l) => l());
}

const keepHidden = (hidden: ReadonlySet<Layer>) => {
  write('mapShown', JSON.stringify([...OFF_AT_FIRST].filter((o) => !hidden.has(o))));
  write('mapHidden', JSON.stringify([...hidden].filter((h) => !OFF_AT_FIRST.has(h))));
};
const keepGrid = (on: boolean) => write('mapGrid', on ? 'on' : 'off');
const keepGroups = (off: ReadonlySet<GroupKey>) => write(GROUPS_KEY, off.size ? JSON.stringify([...off]) : null);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

// How the map is shown on this device: aerial imagery, the grid, the layers and groups switched off in the menu, the
// style of what's left of a plan and the coverage. Each change goes on from what's there now and is kept at once.
export const mapPrefs = snapshot;
export const changeMapPrefs = {
  setCoverage: (c: Coverage) => {
    set({coverage: c});
    writeMower(COVERAGE_KEY, c === 'off' ? null : c);
  },
  setImagery: (next: ImagerySource | null) => {
    set(next ? {imagery: next, lastImagery: next} : {imagery: null});
    write('mapImagery', next);
    if (next) write('mapImageryLast', next);
  },
  toggleGrid: () => {
    const showGrid = !snapshot().ticked.showGrid;
    set({showGrid});
    keepGrid(showGrid);
  },
  toggleLayer: (l: Layer) => {
    const hidden = new Set(snapshot().ticked.hidden);
    if (hidden.has(l)) hidden.delete(l);
    else hidden.add(l);
    set({hidden});
    keepHidden(hidden);
  },
  setGroup: (group: GroupKey, on: boolean) => {
    const groupsOff = new Set(snapshot().groupsOff);
    if (on) groupsOff.delete(group);
    else groupsOff.add(group);
    set({}, groupsOff);
    keepGroups(groupsOff);
  },
  // a group with nothing in the view is off as a whole, ticked again it's as usual. the aerial imagery stays as it's shown
  setView: ({off, grid}: View) => {
    const groups = GROUPS.map((g) => g.key).filter((g) => g !== 'ground' && layersOf(g).every((l) => off.includes(l)));
    const groupsOff = new Set(groups);
    const inOff = groups.flatMap(layersOf);
    const hidden = new Set([...off.filter((l) => !inOff.includes(l)), ...inOff.filter((l) => OFF_AT_FIRST.has(l))]);
    changeMapPrefs.setCoverage('off');
    if (!snapshot().imagery) changeMapPrefs.setImagery(null);
    set({hidden, showGrid: grid}, groupsOff);
    keepHidden(hidden);
    keepGrid(grid);
    keepGroups(groupsOff);
  },
  setPlanStyle: (planStyle: PlanStyle) => {
    set({planStyle});
    write('planStyle', planStyle);
  },
};

function toggleReal(l: OffReal) {
  const realShown = new Set(snapshot().ticked.realShown);
  if (!realShown.delete(l)) realShown.add(l);
  set({realShown});
  write(REAL_KEY, realShown.size ? JSON.stringify([...realShown]) : null);
}
const OWN_LAYERS = OFF_REAL.filter((l) => l !== 'grid');
type RealPrefs = MapPrefs & typeof changeMapPrefs & {view: (v: View) => View};
// kept until something changes, and the hidden layers the same object while nothing of them does (see shown)
let asReal: {of: MapPrefs; prefs: RealPrefs} | null = null;
export function realPrefs(of: MapPrefs): RealPrefs {
  if (asReal?.of === of) return asReal.prefs;
  const {ticked, groupsOff} = of;
  const hidden = new Set<Layer>(ticked.hidden);
  for (const l of OWN_LAYERS) if (ticked.realShown.has(l)) hidden.delete(l);
  else hidden.add(l);
  const its = shown({...ticked, showGrid: ticked.realShown.has('grid'), hidden}, groupsOff);
  const same = asReal?.of.hidden === of.hidden && asReal.of.ticked.realShown === ticked.realShown;
  const prefs: RealPrefs = {
    ...its,
    hidden: same ? asReal!.prefs.hidden : its.hidden,
    ...changeMapPrefs,
    toggleGrid: () => toggleReal('grid'),
    toggleLayer: (l) => (isOffReal(l) ? toggleReal(l) : changeMapPrefs.toggleLayer(l)),
    setView: (v) => {
      changeMapPrefs.setView(v);
      set({realShown: new Set()});
      write(REAL_KEY, null);
    },
    // a ready-made choice as this map shows it
    view: (v) => ({...v, grid: false, off: [...new Set([...v.off, ...OWN_LAYERS])]}),
  };
  asReal = {of, prefs};
  return prefs;
}

// only used once the map arrived, client side, so localStorage is there
// real: as the realistic map has them
export function useMapPrefs(real = false) {
  const now = useSyncExternalStore(subscribe, snapshot, snapshot);
  return real ? realPrefs(now) : {...now, ...changeMapPrefs, view: (v: View) => v};
}

// the map drawn as a garden
export const useGardenStyle = () =>
  useSyncExternalStore(settingsStore.subscribe, () => settingsStore.snapshot().mapStyle === 'garden', () => false);
