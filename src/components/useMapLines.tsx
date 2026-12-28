import {roundBends, type BladeCut} from '@/lib/mowerBody';
import type {PlanPiece} from '@/lib/mowPlan';
import {layerOn, type Layer, type PlanStyle} from '@/lib/mapThings';
import {useMemo} from 'react';
import {gardenFit, pathOf, pointsOf, type Fit} from './mapFrame';
import {trailRuns, trailSwath, type Run, type Strips} from './mapTrail';
import styles from './MapView.module.css';
import type {MapViewProps} from './mapViewProps';
import {SimTrail} from './SimTrail';
import type {MapGarden} from './useMapGarden';

// points in a piece of what's left of the plan (todoPieces)
const TODO_PIECE = 40;

// the strip the blade cut
const strips = (st: Strips, cut: BladeCut | null, scale: number) =>
  st.lines && cut ? (
    <g className={styles.swath} strokeWidth={cut.blade * scale}>
      <path d={st.lines} />
      <path className={styles.swathEnd} d={st.ends} />
    </g>
  ) : null;
// the track's pieces, solid with the blade on
const runLines = (runs: Run[], hidden: Set<Layer>) =>
  runs
    .filter((run) => run.blades || !hidden.has('transit'))
    .map((run, i) => <polyline key={'run' + i} points={run.points} className={run.blades ? styles.track : styles.transit} />);

// the lines on the map: the plan, the strip the blade cut and the track, what's settled apart from what grows while the
// mower drives
export function useMapLines({track, pastTrack, beforeTrack, pieces, stripes, loops, openLoops, progress, sim}: MapViewProps, {fit, blade, hidden, covered, planStyle, night, scene, edges}: {
  fit: Fit;
  // null: its size isn't known
  blade: BladeCut | null;
  hidden: Set<Layer>;
  // the coverage is on
  covered: boolean;
  planStyle: PlanStyle;
  // halloween night
  night: boolean;
} & Pick<MapGarden, 'scene' | 'edges'>) {
  const trackRuns = useMemo(() => trailRuns(track, fit), [track, fit]);

  // the strip the blade cut along the live trail and a recorded job (the garden's lawn growing back shows it itself), a
  // simulated drive has it in any case. not over the coverage, whose colours it would change
  const simCut = layerOn(hidden, 'swath') && !covered ? blade : null;
  const cut = !scene?.parts.growth || !!pastTrack?.length || !!beforeTrack?.length ? simCut : null;
  const swath = useMemo(() => trailSwath(cut, track, pastTrack, beforeTrack, fit), [cut, track, pastTrack, beforeTrack, fit]);
  // the track is thinner on the strip and on the coverage. halloween night it glows like ectoplasm
  const trackClass = [cut || covered ? styles.thin : '', night ? styles.spooky : ''].filter(Boolean).join(' ') || undefined;

  // the plan and the tracks only change with their data, panning and zooming just move the viewBox: kept as they are,
  // a frame of a gesture doesn't build hundreds of paths again
  // with the plan in pieces the outline passes and lanes are one path, the turns and the drives between the parts
  // their own, each switched off on its own
  const turnsOn = layerOn(hidden, 'planTurns');
  const transitOn = layerOn(hidden, 'planTransit');
  const mopUpOn = layerOn(hidden, 'planMopUp');
  const piecePaths = useMemo(() => {
    if (!pieces?.length) return null;
    const of = (types: PlanPiece['type'][], mopUp?: boolean) => {
      const list = pieces.filter((q) => types.includes(q.type) && (mopUp === undefined ? mopUpOn || !q.mopUp : !!q.mopUp === mopUp)).map((q) => q.points);
      return list.length ? pathOf(list, fit) : '';
    };
    const lanes: PlanPiece['type'][] = ['perimeter', 'lane'];
    return {
      mowed: of(lanes, false),
      turns: of(['turn'], false),
      mopUp: mopUpOn ? of(turnsOn ? [...lanes, 'turn'] : lanes, true) : '',
      transit: of(['transit']),
    };
  }, [pieces, mopUpOn, turnsOn, fit]);
  const stripesPath = useMemo(
    () => (!piecePaths && stripes?.length ? pathOf(stripes, fit) : ''),
    [piecePaths, stripes, fit],
  );
  const loopsPath = useMemo(
    () => (!piecePaths && loops?.length ? pathOf(loops, fit, !openLoops) : ''),
    [piecePaths, loops, openLoops, fit],
  );
  // what's left of the plan in pieces of TODO_PIECE points, counted from the end of each of its paths (and the paths from
  // the last): while the mower drives only the piece it's on changes, one path of all of it was rastered again every pose
  const todoPieces = useMemo(() => {
    if (!progress) return null;
    const out: {key: string; d: string}[] = [];
    progress.todo.forEach((pts, i) => {
      for (let m = 0, end = pts.length; end > 1; m++, end -= TODO_PIECE)
        out.push({key: `${progress.todo.length - i}:${m}`, d: pathOf([pts.slice(Math.max(0, end - TODO_PIECE - 1), end)], fit)});
    });
    return out;
  }, [progress, fit]);
  const swathSettled = useMemo(() => strips(swath.settled, cut, fit.scale), [swath.settled, cut, fit.scale]);
  const swathLive = useMemo(() => strips(swath.live, cut, fit.scale), [swath.live, cut, fit.scale]);
  // the mow before, only drawn again when it or the fit changes, not with every point of the trail
  const beforeLines = useMemo(
    () =>
      (beforeTrack ?? [])
        .filter((seg) => seg.blades && seg.points.length >= 2)
        .map((seg) => pointsOf(roundBends(seg.points), fit)),
    [beforeTrack, fit],
  );
  // the trail's pieces that are done and the recorded tracks, and the piece that grows
  const trackSettled = useMemo(
    () =>
      hidden.has('track') ? null : (
        <g className={trackClass}>
          {beforeLines.map((points, i) => (
            <polyline key={'before' + i} points={points} className={styles.trackBefore} />
          ))}
          {runLines(trackRuns.settled, hidden)}
          {pastTrack?.map((seg, i) =>
            seg.points.length >= 2 && (seg.blades || !hidden.has('transit')) ? (
              <polyline
                key={'past' + i}
                points={pointsOf(roundBends(seg.points), fit)}
                className={seg.blades ? styles.track : styles.transit}
              />
            ) : null,
          )}
        </g>
      ),
    [hidden, trackRuns.settled, pastTrack, beforeLines, fit, trackClass],
  );
  const trackLive = useMemo(
    () => (hidden.has('track') ? null : <g className={trackClass}>{runLines(trackRuns.live, hidden)}</g>),
    [hidden, trackRuns.live, trackClass],
  );
  // the plan's lanes and loops, under the dock and the track
  const planLines = (
    <>
      {loopsPath && !hidden.has('stripes') && <path className={styles.stripes} d={loopsPath} />}
      {stripesPath && !hidden.has('stripes') && <path className={styles.stripes} d={stripesPath} />}
      {piecePaths && !hidden.has('stripes') && (
        <>
          {piecePaths.mowed && <path className={styles.stripes} d={piecePaths.mowed} />}
          {turnsOn && piecePaths.turns && <path className={[styles.stripes, styles.planTurns].join(' ')} d={piecePaths.turns} />}
          {piecePaths.mopUp && <path className={[styles.stripes, styles.planMopUp].join(' ')} d={piecePaths.mopUp} />}
          {transitOn && piecePaths.transit && <path className={styles.planTransit} d={piecePaths.transit} />}
        </>
      )}
    </>
  );
  // the real edges, the strip the blade cut and the track of the pieces that are done, and what's left to mow with the
  // strip and the track of the piece that grows
  // with the garden's stones along the lawns' real edges only the obstacles' line (the loupe has no stones)
  const settledOf = (stones: boolean) => (
    <>
      {edges && (stones ? edges.obstacleLine : edges.line) && <path className={styles.realEdge} d={stones ? edges.obstacleLine : edges.line} />}
      {swathSettled}
      {trackSettled}
    </>
  );
  const settledLines = settledOf(!!scene?.stones);
  const liveLines = (
    <>
      {todoPieces && !hidden.has('stripes') && todoPieces.map((p) => <path key={p.key} className={[styles.planTodo, styles[planStyle]].join(' ')} d={p.d} />)}
      {swathLive}
      {trackLive}
      {sim && !hidden.has('track') && (
        <SimTrail frames={sim.frames} clock={sim.clock} fit={gardenFit(fit)} cut={simCut} thin={!!simCut || covered} transit={!hidden.has('transit')} />
      )}
    </>
  );
  return {planLines, settledOf, settledLines, liveLines, cut: !!cut};
}
