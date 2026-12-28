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
export const switchedOff = ({hidden, groupsOff}: MapPrefs, offered: (l: Layer) => boolean) =>
  groupsOff.has('ground') || [...hidden].some((l) => offered(l) && !OFF_AT_FIRST.has(l));

// the map shows what the view does, asked only of the layers the menu offers
export const showsView = ({hidden, showGrid, coverage}: MapPrefs, {off, grid}: View, offered: (l: Layer) => boolean) =>
  coverage === 'off' && showGrid === grid && GROUPS.flatMap((g) => layersOf(g.key)).every((l) => !offered(l) || hidden.has(l) === off.includes(l));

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

// only used once the map arrived, client side, so localStorage is there
export function useMapPrefs() {
  return {...useSyncExternalStore(subscribe, snapshot, snapshot), ...changeMapPrefs};
}

// the map drawn as a garden
export const useGardenStyle = () =>
  useSyncExternalStore(settingsStore.subscribe, () => settingsStore.snapshot().mapStyle === 'garden', () => false);
