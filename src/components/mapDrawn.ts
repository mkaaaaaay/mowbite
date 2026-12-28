import type {MapArea} from '@/hooks/useMowerMap';
import {middleOf, polygonArea} from '@/lib/geometry';
import type {Grade} from '@/lib/coverage';
import {closed, type Drawn} from '@/lib/mapHits';
import {layerOn, type Layer, type ThingKey} from '@/lib/mapThings';
import {bodyShape, isPin, realEdges, type BladeCut, type MowerBody} from '@/lib/mowerBody';
import {framesUntil} from '@/lib/simulate';
import {bentRuns} from './mapTrail';
import type {MapViewProps} from './mapViewProps';

const AREA_KEY: Record<string, ThingKey> = {mow: 'mow', nav: 'nav', obstacle: 'obstacle', decor: 'decor'};
const areaKey = ({properties: {type, mowable}}: MapArea): ThingKey => (mowable === false ? 'unmowed' : (AREA_KEY[type ?? ''] ?? 'draft'));

// What the map shows now, thing by thing, to find what's tapped (lib/mapHits)
export function drawnOn(props: MapViewProps, {hidden, body, blade, cut, mower, outline, selectedArea, grade}: {
  hidden: Set<Layer>;
  body: MowerBody | null | undefined;
  blade: BladeCut | null;
  // the strip the blade cut is drawn
  cut: boolean;
  mower?: {x: number; y: number; heading: number} | null;
  // the mower's outline is drawn
  outline: boolean;
  selectedArea?: MapArea;
  // the coverage at the point tapped
  grade: Grade | null;
}): Drawn[] {
  const {map, track, pastTrack, beforeTrack, stripes, loops, openLoops, pieces, progress, sim, orderLabels, onMoveVertex} = props;
  const {markers, obstacles, marginPlaces, fitPlaces, turnPlaces, jumpPlaces, navErrors, bodySpace} = props;
  const on = (l: Layer) => layerOn(hidden, l);
  const checks = on('checks');
  const areas = map.areas.filter((a) => !isPin(a) && a.outline.length >= 3 && !hidden.has(a.properties.type as Layer));
  const small = [...areas].sort((a, b) => polygonArea(a.outline) - polygonArea(b.outline));
  const edges = body && on('edges') ? realEdges(map.areas, body) : null;
  const runs = [...(track ?? []).flatMap(bentRuns), ...(pastTrack ?? [])];
  const of = (blades: boolean) => runs.filter((r) => r.blades === blades).map((r) => r.points);
  const mowed = [...of(true), ...(sim ? [sim.frames.slice(0, framesUntil(sim.frames, sim.clock.time())).map(([, x, y]) => ({x, y}))] : [])];
  const before = (beforeTrack ?? []).filter((r) => r.blades).map((r) => r.points);
  const planned = (...types: string[]) => (pieces ?? []).filter((q) => !q.mopUp && types.includes(q.type)).map((q) => q.points);
  const plan = on('stripes');
  const drawn: (Drawn | false | undefined | null)[] = [
    {key: 'marker', points: markers},
    {key: 'seen', points: obstacles},
    on('margins') && {key: 'margins', points: marginPlaces},
    checks && {key: 'checks', points: [...(fitPlaces ?? []).map((p) => p.pose ?? p), ...(turnPlaces ?? [])]},
    {key: 'jumps', points: [...((checks && jumpPlaces) || []), ...(navErrors ?? [])]},
    selectedArea && onMoveVertex && !sim && {key: 'vertex', points: selectedArea.outline},
    on('order') && orderLabels && {key: 'order', points: areas.filter((a) => orderLabels[a.id]).map((a) => middleOf(a.outline))},
    mower && (!body || on('mowerIcon')) && {key: 'mower', points: [{...mower, r: body ? body.width / 2 : 0}]},
    {key: 'dock', points: map.docking_stations.map((d) => d.position)},

    selectedArea && {key: 'selected', lines: [closed(selectedArea.outline)]},
    mower && body && outline && {key: 'body', lines: [closed(bodyShape(body, mower.x, mower.y, mower.heading).corners)]},
    checks && {key: 'bodySpace', lines: bodySpace?.map(closed)},
    edges && {key: 'edge', lines: [...edges.lawn, ...edges.obstacles].map(closed)},
    on('track') && {key: 'track', lines: mowed},
    on('track') && on('transit') && {key: 'transit', lines: of(false)},
    on('track') && {key: 'trackBefore', lines: before},
    plan && {key: 'planTodo', lines: progress?.todo},
    plan && {key: 'stripes', lines: pieces?.length ? planned('perimeter', 'lane') : [...(stripes ?? []), ...(openLoops ? (loops ?? []) : (loops ?? []).map(closed))]},
    plan && on('planTurns') && {key: 'planTurns', lines: planned('turn')},
    plan && on('planTransit') && {key: 'planTransit', lines: planned('transit')},
    plan && on('planMopUp') && {key: 'planMopUp', lines: pieces?.filter((q) => q.mopUp).map((q) => q.points)},

    grade && {key: ({good: 'coverGood', ok: 'coverOk', bad: 'coverBad'} as const)[grade], discs: mapWide},
    cut && blade && {key: 'swath', strips: {lines: [...mowed, ...before], wide: blade.blade / 2}},
    {key: 'keptOut', discs: obstacles?.flatMap((o) => (o.keep_out_r ? [{x: o.x, y: o.y, r: o.keep_out_r}] : []))},
    ...small.map((a) => ({key: areaKey(a), outlines: [a.outline]})),
  ];
  return drawn.filter((d) => !!d);
}
// (the square under the point was asked for already)
const mapWide = [{x: 0, y: 0, r: Infinity}];
