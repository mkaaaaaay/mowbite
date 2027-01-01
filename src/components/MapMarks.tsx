import {bodyShape, type MowerBody} from '@/lib/mowerBody';
import {justSeen} from '@/lib/obstacles';
import {layerOn, type Layer} from '@/lib/mapThings';
import {useMemo} from 'react';
import {pathOf, pointsAt, type At, type Fit} from './mapFrame';
import styles from './MapView.module.css';
import type {MapViewProps} from './mapViewProps';
import {obstacleMark} from './ObstacleGlyph';

// what's drawn over everything else: the check's spots and bodies, the obstacles seen, the markers
export function MapMarks({at: {toScreen, scale, k}, fit, props, body, hidden, marginLabels, grabbable}: {
  at: At;
  fit: Fit;
  props: MapViewProps;
  body: MowerBody | null | undefined;
  hidden: Set<Layer>;
  // the places where the body came too close with their cm
  marginLabels: boolean;
  // a press there moves a point of the map instead
  grabbable: (e: React.PointerEvent) => boolean;
}) {
  const {leftPieces, navErrors, bodySpace, turnPlaces, fitPlaces, fitPicked, onFitPick, jumpPlaces, marginPlaces, bodySpots, obstacles, obstaclePicked, onObstaclePick, markers, onMarkerPick} = props;
  // what the collision check found and fixed in the plan shown
  const checksOn = layerOn(hidden, 'checks');
  // the room the body has, built again only when it or the view changes, not on every pan frame or position
  const bodySpacePath = useMemo(
    () => (bodySpace?.length ? pathOf(bodySpace, fit, true) : null),
    [bodySpace, fit],
  );
  // a spot that tells what it is when tapped, like a dot of the collision check: the map doesn't pan or deselect from it
  const pickable = (pick: (() => void) | undefined) =>
    pick
      ? {
          onPointerDown: (e: React.PointerEvent) => !grabbable(e) && e.stopPropagation(),
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            pick();
          },
        }
      : {};
  return (
    <>
      {leftPieces?.map((piece, i) => (
        <polygon key={'left' + i} className={styles.leftPiece} points={pointsAt(piece, toScreen)} />
      ))}
      {navErrors?.map((p, i) => {
        const [x, y] = toScreen(p.x, p.y);
        const r = 7 * k;
        return <path key={'nav' + i} className={styles.navError} d={`M ${x - r} ${y - r} L ${x + r} ${y + r} M ${x - r} ${y + r} L ${x + r} ${y - r}`} />;
      })}
      {checksOn && bodySpacePath && <path className={styles.bodySpace} d={bodySpacePath} />}
      {/* small and the same size at any zoom, the plan stays readable under them */}
      {checksOn &&
        turnPlaces?.map((p, i) => {
          const [x, y] = toScreen(p.x, p.y);
          return <circle key={'turn' + i} className={styles.turnPlace} cx={x} cy={y} r={4 * k} />;
        })}
      {checksOn &&
        body &&
        fitPlaces?.[fitPicked ?? -1]?.pose &&
        (() => {
          const pose = fitPlaces[fitPicked!].pose!;
          const shape = bodyShape(body, pose.x, pose.y, pose.yaw);
          // turning on the spot the body sweeps round the rear axle: how far its farthest point reaches then
          const reach = Math.max(...shape.corners.map((c) => Math.hypot(c.x - pose.x, c.y - pose.y)));
          const [cx, cy] = toScreen(pose.x, pose.y);
          return (
            <>
              {pose.spin && <circle className={styles.fitSweep} cx={cx} cy={cy} r={reach * scale} />}
              <polygon className={styles.fitBody} points={pointsAt(shape.corners, toScreen)} />
            </>
          );
        })()}
      {checksOn && fitPlaces?.map((p, i) => {
        // where the body would have stuck out, once the planner tells
        const [x, y] = toScreen(p.pose?.x ?? p.x, p.pose?.y ?? p.y);
        const dot = <circle className={[p.m > 0 ? styles.fitSkip : styles.fitPlace, i === fitPicked ? styles.fitPicked : ''].join(' ')} cx={x} cy={y} r={4 * k} />;
        if (!p.pose || !onFitPick) return <g key={'fit' + i}>{dot}</g>;
        return (
          <g
            key={'fit' + i}
            className={styles.fitPick}
            // a dot is small for a finger: a bigger round to hit, the map doesn't pan or deselect from it
            onPointerDown={(e) => !grabbable(e) && e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onFitPick(i === fitPicked ? null : i);
            }}
          >
            <circle cx={x} cy={y} r={16 * k} fill="transparent" stroke="none" />
            {dot}
          </g>
        );
      })}
      {/* the path jumps there: no layer, always on the map */}
      {jumpPlaces?.map((p, i) => {
        const [x, y] = toScreen(p.x, p.y);
        const r = 6 * k;
        return <path key={'jump' + i} className={styles.jumpPlace} d={`M ${x - r} ${y - r} L ${x + r} ${y + r} M ${x - r} ${y + r} L ${x + r} ${y - r}`} />;
      })}
      {!hidden.has('margins') &&
        marginPlaces?.map((p, i) => {
          const [x, y] = toScreen(p.x, p.y);
          return (
            <g key={'margin' + i} className={styles.marginPlace}>
              <circle cx={x} cy={y} r={2.5 * k} />
              {/* the numbers only zoomed in, over the whole garden they lie on top of each other */}
              {marginLabels && (
                <text x={x + 4 * k} y={y} dy="0.35em" fontSize={9 * k} strokeWidth={2.5 * k}>
                  {Math.round(p.m * 100)} cm
                </text>
              )}
            </g>
          );
        })}
      {body &&
        bodySpots?.map((s, i) => {
          const shape = bodyShape(body, s.x, s.y, s.yaw);
          return (
            <polygon
              key={'body' + i}
              className={styles.bodyOut}
              points={pointsAt(shape.corners, toScreen)}
            />
          );
        })}
      {obstacles?.map((o) => {
        const [x, y] = toScreen(o.x, o.y);
        const picked = o.id === obstaclePicked;
        return (
          <g
            key={'seen' + o.id}
            className={[styles.seen, onObstaclePick ? styles.seenPick : ''].join(' ')}
            data-obstacle={o.id}
            {...pickable(onObstaclePick && (() => onObstaclePick(picked ? null : o.id)))}
          >
            {!!o.keep_out_r && <circle className={styles.keptOut} cx={x} cy={y} r={o.keep_out_r * scale} data-kept-out />}
            <circle className={styles.seenGround} cx={x} cy={y} r={Math.max(o.r * scale, 4 * k)} />
            {justSeen(o) && <circle className={styles.seenPulse} cx={x} cy={y} r={22 * k} />}
            {/* a sign is small for a finger: a bigger round to hit */}
            <circle className={styles.seenHit} cx={x} cy={y} r={18 * k} />
            <g className={styles.seenMark}>
              <g transform={`translate(${x} ${y}) scale(${0.85 * k})`}>{obstacleMark(o.kind, picked ? 3.5 : 1.8)}</g>
            </g>
          </g>
        );
      })}
      {/* last, so a spot at the dock isn't hidden under the mower */}
      {markers?.map((m, i) => {
        const [mx, my] = toScreen(m.x, m.y);
        return (
          <g
            key={'mk' + i}
            className={[styles.marker, onMarkerPick ? styles.markerPick : ''].join(' ')}
            {...pickable(onMarkerPick && (() => onMarkerPick(i)))}
          >
            <circle cx={mx} cy={my} r={20 * k} className={styles.markerPulse} />
            <circle cx={mx} cy={my} r={6 * k} />
          </g>
        );
      })}
    </>
  );
}
