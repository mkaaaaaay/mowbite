import type {MapArea, Point} from '@/hooks/useMowerMap';
import {numParam, useMowerParams} from '@/hooks/useMowerParams';
import {trackPoints, type TrackChunks} from '@/hooks/useMowerTrack';
import type {PastJob} from '@/hooks/useMowHistory';
import {containsPoint} from '@/lib/geometry';
import {USUAL_CUT, type BladeCut} from '@/lib/mowerBody';
import {PARAM, PARAM_DEFAULTS} from '@/lib/openmower';
import {length} from '@/lib/planProgress';
import {runsCut, trailCut} from '@/lib/realmap/cut';
import {mapLight, sunStep} from '@/lib/realmap/light';
import {cutAt, cutSquares, drawnOf, lately, pieces, uncut, type Lawn, type Squares} from '@/lib/realmap/lines';
import {edgesOf, stripesOf} from '@/lib/realmap/stripes';
import type {Stripes} from '@/lib/realmap/world';
import {sunPosition} from '@/lib/sun';
import {useMemo, type ReactNode} from 'react';
import {freshness, somewhere} from './gardenLife';
import type {GardenThings} from './gardenLook';
import {pathOf, type Fit} from './mapFrame';
import {fromItsEnd} from './mapTrail';
import styles from './MapView.module.css';
import type {MapProgress} from './mapViewProps';

// the grass grows in steps, the whole lawn is drawn again for each
const GROWN = 1 / 16;
const NO_TRAIL: TrackChunks = [];

// the lines are as wide as they are from here on (px a meter), thinner on a smaller map
const NEAR = 63;
// of the plan this much stands out (m), fading out at its end, dashed (px)
const NEXT = [4.5, 0.5, 0.5, 0.5, 0.5, 0.5];
const DASH = [6, 4];
// of the track the last meters get brighter to the mower
const LAST = new Array<number>(10).fill(0.5);
// (while one thing is being set the others step back)
const DIM_TRACK = {opacity: 'var(--dim-track, var(--dim, 1))'};
const DIM_PLAN = {opacity: 'var(--dim-planTodo, var(--dim, 1))'};
const total = (all: readonly number[]) => all.reduce((a, b) => a + b, 0);

export interface RealLines {
  trackSettled: ReactNode;
  trackLive: ReactNode;
  // null: drawn as in the other styles
  todo: ReactNode;
}

// what the realistic map shows of the mowing: how the lawns' stripes go, where they're cut, the light, and the lines of the
// plan and the track over it. on: null in the other styles
export function useRealMap(
  on: {areas: MapArea[]; look: GardenThings; jobs: PastJob[] | null; cutTrack: TrackChunks | undefined; now: number} | null,
  {track, progress, fit, blade, datum, pxPerMeter, planned, transit}: {
    track: TrackChunks | undefined;
    progress: MapProgress | undefined;
    fit: Fit;
    blade: BladeCut | null;
    datum?: {lat: number; lon: number};
    pxPerMeter: number;
    // the plan is drawn the realistic map's way
    planned: boolean;
    // the drives without the blades are on
    transit: boolean;
  },
) {
  const cut = blade ?? USUAL_CUT;
  const {areas, look, jobs, cutTrack = NO_TRAIL, now} = on ?? {};
  const place = datum ?? somewhere();
  const step = sunStep(sunPosition(place.lat, place.lon, new Date(now ?? 0)).elevation);
  const light = useMemo(() => mapLight(step), [step]);

  const grown = jobs?.map((job) => Math.round(freshness(((now ?? 0) / 1000 - job.timestamp) / 86400) / GROWN) * GROWN).join();
  const runs = useMemo(() => {
    const fresh = grown?.split(',').map(Number) ?? [];
    return runsCut((jobs ?? []).map((job, i) => ({segments: job.segments, fresh: fresh[i]})), cut);
  }, [jobs, grown, cut]);
  const live = useMemo(() => trailCut(cutTrack, cut), [cutTrack, cut]);
  const cuts = useMemo(() => ({runs, live, all: !runs.length && !live.length, blade: cut.blade}), [runs, live, cut]);

  // what the stripes go by (stripesOf): the plan is the same all along the way (by its length), the trail is looked at again
  // only when it's twice as long
  const {todoLength = 0, doneLength = 0} = progress ?? {};
  const planKey = progress?.areaId && todoLength + doneLength > 0 ? `${progress.areaId} ${Math.round(todoLength + doneLength)}` : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => (planKey && progress ? {areaId: progress.areaId, lines: [...(progress.done ?? []), ...progress.todo]} : null), [planKey]);
  const enough = 2 ** Math.floor(Math.log2(Math.max(1, trackPoints(cutTrack))));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const driven = useMemo(() => firstPoints(cutTrack, enough).map((piece) => piece.filter((p) => p.b ?? true)), [enough, cutTrack[0]?.[0]]);
  const passes = numParam(useMowerParams(), PARAM.outlineCount) ?? PARAM_DEFAULTS[PARAM.outlineCount];
  const edges = useMemo(() => edgesOf(areas ?? []), [areas]);
  const known = useMemo(
    () => JSON.stringify(stripesOf(areas ?? [], {edges, look, plan, driven, jobs, blade: cut.blade, passes})),
    [areas, edges, look, plan, driven, jobs, passes, cut],
  );
  const stripes = useMemo(() => JSON.parse(known) as Record<string, Stripes>, [known]);
  const lawn = useMemo<Lawn>(
    () => ({edges, stripes: (p) => stripes[areas?.find((a) => a.properties.type === 'mow' && containsPoint(a.outline, p.x, p.y))?.id ?? ''] ?? null}),
    [areas, edges, stripes],
  );

  const wide = 0.62 + 0.38 * Math.min(1, pxPerMeter / NEAR);
  const real = !!on;
  const kinds = (of: TrackChunks, key: string) => {
    const drawn = of.map((piece) => drawnOf(piece, lawn));
    const path = (kind: 'lanes' | 'turns' | 'off') => pathOf(drawn.flatMap((d) => d[kind]), fit);
    const [lanes, turns, off] = [path('lanes'), path('turns'), transit ? path('off') : ''];
    return (
      <g key={key} strokeWidth={1.3 * wide} style={DIM_TRACK}>
        {lanes && <path className={styles.realTrack} d={lanes} />}
        {turns && <path className={[styles.realTrack, styles.faint].join(' ')} d={turns} />}
        {off && <path className={[styles.realTrack, styles.faint].join(' ')} d={off} strokeDasharray="3 4" />}
      </g>
    );
  };
  const settled = trailPieces(track ?? NO_TRAIL);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trackSettled = useMemo(() => (real && track ? kinds(settled, 'settled') : null), [real, settled, lawn, fit, wide, transit]);
  const trackLive = useMemo(() => {
    if (!real || !track) return null;
    const last = pieces(lately(track, total(LAST)), LAST);
    return (
      <>
        {kinds(track.slice(-1), 'live')}
        <g strokeWidth={1.9 * wide} style={DIM_TRACK}>
          {last.map((line, i) => (
            <path key={i} className={styles.realTrack} d={pathOf([line], fit)} style={{opacity: 0.92 * (1 - (i + 0.5) / LAST.length) ** 1.3}} />
          ))}
        </g>
      </>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, track, lawn, fit, wide, transit]);

  const doneCut = trailPieces(cutTrack);
  const planOn = real && planned && !!progress;
  const before = useMemo(() => (planOn ? cutSquares(runs, cut.blade) : null), [planOn, runs, cut]);
  const since = useMemo(() => (planOn ? cutSquares(trailCut(doneCut, cut), cut.blade) : null), [planOn, doneCut, cut]);
  const todo = useMemo(() => {
    if (!before || !since || !progress) return null;
    const next: {line: Point[]; from: number}[] = [];
    const rest: {key: string; d: string}[] = [];
    let gone = 0;
    progress.todo.forEach((points, i) => {
      const left = total(NEXT) - gone;
      let far: Point[] = points;
      if (left > 0) {
        const [near, after] = cutAt(points, left);
        next.push({line: near, from: gone});
        gone += length(near);
        far = after;
      }
      fromItsEnd(far).forEach((piece, m) => rest.push({key: `${progress.todo.length - i}:${m}`, d: leftOf(piece, before, since, fit)}));
    });
    const period = (DASH[0] + DASH[1]) * wide;
    // where the pieces of what comes next begin, the dashes stay where they are while the mower drives along them
    const bits = next.flatMap(({line, from}) => {
      let start = 0;
      const ends = NEXT.map((_, i) => total(NEXT.slice(0, i + 1)));
      const all = pieces(line, ends.map((e, i) => Math.max(0, e - Math.max(from, i ? ends[i - 1] : 0))));
      return all.map((piece) => {
        const at = from + start;
        start += length(piece);
        return {d: pathOf([piece], fit), shown: Math.min(1, (total(NEXT) - at) / (total(NEXT) - NEXT[0])), offset: ((((at - todoLength) * pxPerMeter) % period) + period) % period};
      });
    });
    const dashed = (className: string, key: string) => (
      <g key={key} strokeWidth={1.9 * wide} style={DIM_PLAN} strokeDasharray={DASH.map((d) => d * wide).join(' ')}>
        {bits.map((b, i) => (
          <path key={i} className={className} d={b.d} strokeDashoffset={b.offset} style={{opacity: b.shown}} />
        ))}
      </g>
    );
    return (
      <>
        <g strokeWidth={1.1 * wide} style={DIM_PLAN}>{rest.map((p) => p.d && <path key={p.key} className={[styles.realPlan, styles.later].join(' ')} d={p.d} />)}</g>
        <g transform={`translate(${fit.scale / pxPerMeter} ${fit.scale / pxPerMeter})`}>{dashed(styles.realPlanShade, 'shade')}</g>
        {dashed(styles.realPlan, 'next')}
      </>
    );
  }, [before, since, progress, todoLength, fit, wide, pxPerMeter]);

  return on && {light, cuts, stripes, lines: {trackSettled, trackLive, todo} satisfies RealLines};
}

// what's still tall along a piece of the plan as a path, kept by the piece's first point: while the mower drives only the one
// it's on is worked out again
const left = new WeakMap<Point, {last: Point; many: number; before: Squares; since: Squares; fit: Fit; d: string}>();
function leftOf(piece: Point[], before: Squares, since: Squares, fit: Fit): string {
  const [first, last, many] = [piece[0], piece[piece.length - 1], piece.length];
  const known = left.get(first);
  if (known?.last === last && known.many === many && known.before === before && known.since === since && known.fit === fit) return known.d;
  const d = pathOf(uncut(piece, {has: (at) => before.has(at) || since.has(at)}), fit);
  left.set(first, {last, many, before, since, fit, d});
  return d;
}

// the trail's first so many points, in its pieces
function firstPoints(trail: TrackChunks, many: number): TrackChunks {
  const out: TrackChunks[number][] = [];
  for (let i = 0, left = many; i < trail.length && left > 1; left -= trail[i].length - 1, i++) out.push(trail[i].slice(0, left));
  return out;
}

// the pieces of the trail that are done, the same list until the next one is
const done = new WeakMap<object, TrackChunks>();
function trailPieces(trail: TrackChunks): TrackChunks {
  const last = trail.at(-2);
  if (!last) return NO_TRAIL;
  let known = done.get(last);
  if (known?.length !== trail.length - 1) done.set(last, (known = trail.slice(0, -1)));
  return known!;
}
