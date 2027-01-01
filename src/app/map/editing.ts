import type {MowerMap, Point} from '@/hooks/useMowerMap';
import {inLimits, LIMITS, type Override} from '@/lib/geojson';
import {fmt, tr} from '@/lib/i18n';
import {isPin, PIN_SIDE} from '@/lib/mowerBody';
import {sameContent, sameMap} from '@/lib/sameMap';
import type {KeptLooks} from '@/lib/settings';
import {generateId} from '@/lib/splitPolygon';

export type Area = MowerMap['areas'][number];
export type AreaProperties = Area['properties'];
export const areaName = (a: Area) => a.properties.name || tr('unnamed');
// change the selected area's properties, undoable = one undo step for this change
export type UpdateArea = (patch: Partial<AreaProperties>, undoable?: boolean) => void;

// the same points, also when they came back from the mower after a save
export const sameOutline = (a: Point[], b: Point[]) => a === b || (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y));

// map contract: a ring drawn or reshaped by hand (drawn true) has no body that recorded it, drawnEdge says what it is, one only
// recorded by driving is the path of the mower's middle. the rings new or reshaped from prev to next get it, pins aren't rings
export function markDrawn(next: MowerMap, prev: MowerMap | null): MowerMap {
  const before = new Map(prev?.areas.map((a) => [a.id, a.outline]));
  let marked = false;
  const areas = next.areas.map((a) => {
    const was = before.get(a.id);
    if (isPin(a) || (was && sameOutline(was, a.outline))) return a;
    if (a.properties.drawn && a.properties.recorded_body === undefined) return a;
    marked = true;
    const properties = {...a.properties, drawn: true};
    delete properties.recorded_body;
    return {...a, properties};
  });
  return marked ? {...next, areas} : next;
}

// the outline of a pin standing at x, y: a square PIN_SIDE across along the map's axes, an area other apps can take too
// (closed it has the 5 points a ring needs)
export function pinSquare(x: number, y: number): Point[] {
  const h = PIN_SIDE / 2;
  return [
    {x: x - h, y: y - h},
    {x: x + h, y: y - h},
    {x: x + h, y: y + h},
    {x: x - h, y: y + h},
  ];
}

// nothing but pins differs between the maps (set, moved or taken away), or nothing at all
export function onlyPinsChanged(base: MowerMap, map: MowerMap): boolean {
  const rest = (m: MowerMap) => ({...m, areas: m.areas.filter((a) => !isPin(a))});
  return sameMap(rest(base), rest(map));
}

// a map of ours the mower took in place of the one it had (over), until it comes back from there
export type Sent = {map: MowerMap; over: MowerMap | null};
// the mower's map the editor goes on from: the one sent while the mower's is still the one before, or back as the mower
// wrote it. another one is a change from somewhere else
export const mowerMap = (live: MowerMap | null, sent: Sent | null) =>
  sent && (live === sent.over || (!!live && sameContent(live, sent.map, sent.over))) ? sent.map : live;

// the mower's map isn't the one the edits started from (no start at all counts as one when there are edits and a map now)
export const isExternal = (edited: MowerMap | null, base: MowerMap | null, mower: MowerMap | null) =>
  !!mower && (base ? !sameMap(base, mower) : !!edited);

// a job the mower interrupted (offered: reset_job) keeps the lanes of the map it had: a replace with more than pins changed ends it
export const endsJob = (offered: boolean, before: MowerMap | null, next: MowerMap) => offered && !(before && onlyPinsChanged(before, next));

// a few seconds after that drop: still offered, or the mower out meanwhile (maybe on the job), it goes by the old map
export const jobLeft = (offered: boolean, idle: boolean) => offered || !idle;
// how long after the drop jobLeft is looked at
export const JOB_CHECK_MS = 5000;

// the map with the pins of another one in place of its own (decorating called off: the mower's), its areas as they are
export const pinsFrom = (map: MowerMap, from: MowerMap): MowerMap => ({
  ...map,
  areas: [...map.areas.filter((a) => !isPin(a)), ...from.areas.filter(isPin)],
});

// while decorating undo goes back no further than the map it started from (start), redo only brings back pins: a step
// undone before it that changed an area stays undone
export const decorUndo = (map: MowerMap, start: MowerMap | null, history: readonly MowerMap[]) => history.length > 0 && map !== start;
export const decorRedo = (map: MowerMap, future: readonly MowerMap[]) => future.length > 0 && onlyPinsChanged(map, future[future.length - 1]);

// what was kept for the pictures of areas not on the map (any more), to put back: nothing for a pin set since
export const goneLooks = (kept: KeptLooks, map: MowerMap | null): KeptLooks =>
  Object.fromEntries(Object.entries(kept).filter(([id]) => !map?.areas.some((a) => a.id === id)));

// the pictures offered first to decorate with, after the ones the map's pins already have
export const PIN_TILES = ['gnome', 'lamp', 'pot', 'bush', 'tree', 'bench', 'umbrella', 'grill'];

// the row of pictures to decorate with: the ones the pins have (looks), the most used first, then PIN_TILES
export function pinTiles(looks: readonly string[]): string[] {
  const count = new Map<string, number>();
  for (const look of looks) count.set(look, (count.get(look) ?? 0) + 1);
  const own = [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!);
  return [...own, ...PIN_TILES.filter((k) => !count.has(k))];
}

export const AREA_TYPES = [
  {value: 'mow', label: 'Mowing area', hint: 'driven on and mowed'},
  {value: 'nav', label: 'Navigation area', hint: 'driven on but not mowed, for example a path between two lawns'},
  {value: 'obstacle', label: 'Obstacle', hint: 'not driven on, should lie inside a mowing area'},
  {value: 'decor', label: 'Decoration', hint: 'only a picture on the map, the mower ignores it (if it lies in a lawn, the mower mows over it)'},
  {value: 'draft', label: 'Draft', hint: 'ignored by the mower'},
];

// the areas whose drawn line can be the path of the mower's middle: mowing and navigation areas, not one the lanes go
// around, and obstacles where the planner takes it for them (obstacles, OBSTACLE_EDGE_API), else their line is hard
export const edgeChoice = (p: AreaProperties, obstacles = false) =>
  p.drawn === true && (p.type === 'obstacle' ? obstacles : (p.type === 'mow' || p.type === 'nav') && p.mow_around !== true);
// what the drawn line counts as: its own value, without one what the planner says it takes on an active area or any
// obstacle. only "centre" is the path of the middle, anything else and nothing at all is a hard edge
export const drawnEdge = (p: AreaProperties, plannerDefault?: string): 'hard' | 'centre' =>
  (p.drawn_edge ?? (p.active !== false || p.type === 'obstacle' ? plannerDefault : undefined)) === 'centre' ? 'centre' : 'hard';
// a change of the area that takes the choice away takes its value along
export const withEdge = (area: Area, patch: Partial<AreaProperties>, obstacles = false): Partial<AreaProperties> =>
  area.properties.drawn_edge !== undefined && !edgeChoice({...area.properties, ...patch}, obstacles) ? {...patch, drawn_edge: undefined} : patch;

// an obstacle the mower keeps out of
export const activeObstacle = (area: Area) => area.properties.type === 'obstacle' && area.properties.active !== false;
// an active obstacle given another type: the mower no longer keeps out of it and plans over the place
export const obstacleLost = (area: Area, type: string | undefined) => activeObstacle(area) && type !== 'obstacle';

export const typeLabel = (type: string | undefined) => tr(AREA_TYPES.find((t) => t.value === (type ?? 'draft'))?.label ?? '');

// the settings an area has beside its type, with what a missing one counts as, named as they are in the editor
const MERGED_SETTINGS: [keyof AreaProperties, string, unknown][] = [
  ['active', 'active', true],
  ['mowable', "don't mow", true],
  ['mow_around', 'mow around it', false],
  ['margin', 'Own safety distance', undefined],
];

// what merging other into area loses, said before it's done: the merged one takes area's type and settings. null when
// the type and these settings are the same
export function mergeLoss(area: Area, other: Area): string | null {
  const words = {name: areaName(other), into: area.properties.name || tr('this one'), type: typeLabel(area.properties.type)};
  if ((area.properties.type ?? 'draft') === (other.properties.type ?? 'draft')) {
    const odd = MERGED_SETTINGS.filter(([k, , dflt]) => (area.properties[k] ?? dflt) !== (other.properties[k] ?? dflt)).map(([, label]) => tr(label));
    return odd.length
      ? tr('{name} has different settings ({settings}). Merged into {into}, it gets the settings of {into}.', {...words, settings: odd.join(', ')})
      : null;
  }
  return obstacleLost(other, area.properties.type)
    ? tr('{name} is an obstacle the mower keeps out of. Merged into {into}, it takes that type ({type}) and the mower plans over that place.', words)
    : tr('{name} is of another type ({from}). Merged into {into}, it takes that type ({type}).', {...words, from: typeLabel(other.properties.type)});
}

// an area cut into these outlines: the first one keeps the name and the id (schedules and pauses pick areas by it), the
// others get the next numbers no area of the map has
export function piecesOf(area: Area, outlines: Point[][], areas: readonly Area[]): Area[] {
  const {name} = area.properties;
  const taken = new Set(areas.map((a) => a.properties.name));
  let n = 2;
  const next = () => {
    while (taken.has(`${name} ${n}`)) n++;
    return `${name} ${n++}`;
  };
  return outlines.map((outline, i) => (i ? {...area, id: generateId(), outline, properties: {...area.properties, name: name && next()}} : {...area, outline}));
}

export const DEG = Math.PI / 180;

// what saving or finishing decorating asks first: without a connection or a current state it isn't known whether the
// mower is out (offline), the mower out (busy), a job it interrupted that the save ends (ends), one that may be paused and
// goes by the old map whatever's saved (keeps, lib/openmower keepsPausedJob), else nothing
export function saveQuestion(idle: boolean, live: boolean, ends: boolean, keeps = false): 'offline' | 'busy' | 'ends' | 'keeps' | null {
  return !live ? 'offline' : !idle ? 'busy' : ends ? 'ends' : keeps ? 'keeps' : null;
}

// a range end into -180..180: 180 stays (0 to 180 is half a turn, any way at all), beyond that it wraps round
export function normDeg(d: number) {
  return d >= -180 && d <= 180 ? d : ((((d + 180) % 360) + 360) % 360) - 180;
}

export function overrideError(key: Override, raw: string): string | null {
  if (raw.trim() === '') return null;
  if (inLimits(key, Number(raw))) return null;
  const {min, max, whole} = LIMITS[key];
  return whole
    ? tr('a whole number from {min} to {max}', {min, max})
    : tr('from {min} to {max} m', {min: fmt(min), max: fmt(max)});
}
