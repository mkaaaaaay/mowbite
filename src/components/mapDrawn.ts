import type {MapArea, Point} from '@/hooks/useMowerMap';
import {middleOf, polygonArea} from '@/lib/geometry';
import type {Grade} from '@/lib/coverage';
import {closed, type Drawn} from '@/lib/mapHits';
import {layerOn, type Layer, type ThingKey} from '@/lib/mapThings';
import {bodyShape, isPin, realEdges, type BladeCut, type MowerBody} from '@/lib/mowerBody';
import type {PlanPiece} from '@/lib/mowPlan';
import {framesUntil} from '@/lib/simulate';
import {bentRuns} from './mapTrail';
import type {MapViewProps} from './mapViewProps';

const AREA_KEY: Record<string, ThingKey> = {mow: 'mow', nav: 'nav', obstacle: 'obstacle', decor: 'decor'};
const areaKey = ({properties: {type, mowable}}: MapArea): ThingKey => (mowable === false ? 'unmowed' : (AREA_KEY[type ?? ''] ?? 'draft'));

// the plan's pieces by the layers they're drawn in with these switched on: the turns over leftovers need both layers, the
// drives there are drawn as the plan's
export function planParts(pieces: readonly PlanPiece[], {planTurns, planTransit, planMopUp}: Record<'planTurns' | 'planTransit' | 'planMopUp', boolean>) {
  const shown = pieces.filter((q) => (!q.mopUp || planMopUp) && (q.type !== 'turn' || planTurns) && (q.type !== 'transit' || planTransit));
  const layerOf = (q: PlanPiece) => (q.type === 'transit' ? 'planTransit' : q.mopUp ? 'planMopUp' : q.type === 'turn' ? 'planTurns' : 'stripes');
  const of = (layer: ReturnType<typeof layerOf>): Point[][] => shown.filter((q) => layerOf(q) === layer).map((q) => q.points);
  return {stripes: of('stripes'), planTurns: of('planTurns'), planTransit: of('planTransit'), planMopUp: of('planMopUp')};
}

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
  const {map, track, pastTrack, beforeTrack, stripes, loops, openLoops, pieces, planAnyway, progress, sim, orderLabels, onMoveVertex} = props;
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
  const parts = planParts(pieces ?? [], {planTurns: on('planTurns'), planTransit: on('planTransit'), planMopUp: on('planMopUp')});
  const plan = planAnyway || on('stripes');
  const drawn: (Drawn | false | undefined | null)[] = [
    {key: 'marker', points: markers},
    {key: 'seen', points: obstacles},
    on('margins') && {key: 'margins', points: marginPlaces},
    checks && {key: 'checks', points: [...(fitPlaces ?? []).map((p) => p.pose ?? p), ...(turnPlaces ?? [])]},
    {key: 'jumps', points: [...(jumpPlaces ?? []), ...(navErrors ?? [])]},
    selectedArea && onMoveVertex && !sim && {key: 'vertex', points: selectedArea.outline},
    on('order') && orderLabels && {key: 'order', points: areas.filter((a) => orderLabels[a.id]).map((a) => middleOf(a.outline))},
    mower && (!body || on('mowerIcon')) && {key: 'mower', points: [{...mower, r: body ? body.width / 2 : 0}]},
    {key: 'dock', points: map.docking_stations.map((d) => d.position)},

    selectedArea && {key: 'selected', lines: [closed(selectedArea.outline)]},
    mower && body && outline && {key: 'body', lines: [closed(bodyShape(body, mower.x, mower.y, mower.heading).corners)]},
    checks && {key: 'bodySpace', lines: bodySpace?.map(closed)},
    edges && {key: 'edge', lines: [...edges.lawn, ...(on('obstacle') ? edges.obstacles : [])].map(closed)},
    on('track') && {key: 'track', lines: mowed},
    on('transit') && {key: 'transit', lines: of(false)},
    on('track') && {key: 'trackBefore', lines: before},
    on('stripes') && {key: 'planTodo', lines: progress?.todo},
    plan && {key: 'stripes', lines: pieces?.length ? parts.stripes : [...(stripes ?? []), ...(openLoops ? (loops ?? []) : (loops ?? []).map(closed))]},
    plan && {key: 'planTurns', lines: parts.planTurns},
    plan && {key: 'planTransit', lines: parts.planTransit},
    plan && {key: 'planMopUp', lines: parts.planMopUp},

    grade && {key: ({good: 'coverGood', ok: 'coverOk', bad: 'coverBad'} as const)[grade], discs: mapWide},
    cut && blade && {key: 'swath', strips: {lines: [...mowed, ...before], wide: blade.blade / 2}},
    {key: 'keptOut', discs: obstacles?.flatMap((o) => (o.keep_out_r ? [{x: o.x, y: o.y, r: o.keep_out_r}] : []))},
    ...small.map((a) => ({key: areaKey(a), outlines: [a.outline]})),
  ];
  return drawn.filter((d) => !!d);
}
// (the square under the point was asked for already)
const mapWide = [{x: 0, y: 0, r: Infinity}];
