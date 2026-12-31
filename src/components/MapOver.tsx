import type {MapArea} from '@/hooks/useMowerMap';
import {middleOf} from '@/lib/geometry';
import {fmt} from '@/lib/i18n';
import {isPin, pinAt} from '@/lib/mowerBody';
import type {Settings} from '@/lib/settings';
import type {Layer} from '@/lib/mapThings';
import {Fragment} from 'react';
import {ringAt, type GardenThings} from './gardenLook';
import {pointsAt, type At} from './mapFrame';
import {THING, type Dragging, type ThingHandles} from './mapHandles';
import {LiveDrag, LivePin, type LiveStore, type Snap} from './MapLive';
import styles from './MapView.module.css';
import type {MapViewProps} from './mapViewProps';

const OVERLAY_CLASS: Record<string, string> = {
  green: styles.overlayOutline,
  red: styles.overlayObstacle,
  blue: styles.overlayLive,
};

// over the map and the mower: the pins' rings, the picked area with its points and its picture's handles, the order's
// numbers, what's being drawn
export function MapOver({at: {toScreen, scale, k}, props, selectedArea, activeIndex, vertexR, dragging, gliding, glidingPin, live, snapMark, handles, look, uid, hidden, settings, showMidpoint}: {
  at: At;
  props: MapViewProps;
  selectedArea?: MapArea;
  // the point tapped, and how big the others are
  activeIndex: number | null;
  vertexR: number;
  dragging: Dragging | null;
  // one of the area's points or a pin being moved, drawn from where it is now (live)
  gliding: boolean;
  glidingPin?: MapArea;
  live: LiveStore;
  snapMark: Snap | null;
  handles: ThingHandles | null;
  look: GardenThings | null;
  uid: string;
  hidden: Set<Layer>;
  settings: Settings;
  // whether there's room for a point in the middle of an edge
  showMidpoint: (a: {x: number; y: number}, b: {x: number; y: number}) => boolean;
}) {
  const {map, selectedAreaId, decor, orderLabels, pickingPoints, sim, onInsertVertex, overlay, preview, pendingPoints, onInsertPending} = props;
  return (
    <>
      {/* decorating: a ring round the middle of each picture, the picked one has its frame or its area's outline */}
      {decor &&
        map.areas.map((a) => {
          const there = isPin(a) ? a.outline.length > 0 : look?.looks.has(a.id) && !hidden.has(a.properties.type as Layer);
          if (!there || a.id === selectedAreaId) return null;
          const {x: cx, y: cy, pl} = ringAt(a, look?.things ?? null, (p) => {
            const [x, y] = toScreen(p.x, p.y);
            return {x, y};
          });
          // round the picture when it's small, else a small one in its middle (and under a crown or a parasol)
          const r = Math.min(Math.max(pl && !pl.over ? Math.max(pl.w, pl.h) / 2 + 2 * k : 0, 7 * k), 14 * k);
          return (
            <g key={'pin' + a.id} className={styles.pinRing}>
              <circle cx={cx} cy={cy} r={r} />
              <circle cx={cx} cy={cy} r={r} />
            </g>
          );
        })}

      {selectedArea &&
        (gliding && dragging ? (
          <LiveDrag live={live} outline={selectedArea.outline} index={dragging.index} toScreen={toScreen} k={k} part="outline" />
        ) : (
          <>
            {/* a dark rim under it in the garden style */}
            <polygon points={pointsAt(selectedArea.outline, toScreen)} className={styles.selectedHalo} />
            <polygon points={pointsAt(selectedArea.outline, toScreen)} className={styles.selected} />
          </>
        ))}

      {orderLabels &&
        !hidden.has('order') &&
        map.areas.map((area) => {
          const n = orderLabels[area.id];
          if (!n || !area.outline.length) return null;
          const {x, y} = middleOf(area.outline);
          const [sx, sy] = toScreen(x, y);
          return (
            <g key={'n' + area.id} className={styles.orderLabel}>
              <circle cx={sx} cy={sy} r={8 * k} />
              <text x={sx} y={sy} fontSize={10 * k} dy="0.35em">
                {n}
              </text>
            </g>
          );
        })}


      {/* (not while decorating, nor while a simulated drive plays back on it: the mower and its trail would go under them) */}
      {selectedArea && !decor && !pickingPoints && !sim && (
        <>
          {onInsertVertex &&
            !gliding &&
            selectedArea.outline.map((p, i) => {
              const next = selectedArea.outline[(i + 1) % selectedArea.outline.length];
              if (!showMidpoint(p, next)) return null;
              const [sx, sy] = toScreen((p.x + next.x) / 2, (p.y + next.y) / 2);
              return <circle key={i} cx={sx} cy={sy} r={2 * k} className={styles.midpoint} />;
            })}

          {selectedArea.outline.map((p, i) => {
            if (gliding && i === dragging?.index) return null;
            const [sx, sy] = toScreen(p.x, p.y);
            return (
              <Fragment key={i}>
                <circle cx={sx} cy={sy} r={(i === activeIndex ? 4 : vertexR) * k} className={i === activeIndex ? styles.activeVertex : styles.vertex} />
              </Fragment>
            );
          })}
        </>
      )}

      {handles && (
        <g className={styles.thingHandles}>
          {handles.frame && <polygon points={handles.frame.map((q) => q.join(',')).join(' ')} className={styles.thingFrame} />}
          {handles.turn && (
            <g transform={`translate(${handles.turn[0]} ${handles.turn[1]})`}>
              <circle r={9 * k} className={styles.thingHandle} />
              <path
                d={`M${-4.5 * k} ${-1 * k}A${4.5 * k} ${4.5 * k} 0 1 1 ${-1 * k} ${4.4 * k}M${-4.6 * k} ${-4.4 * k}L${-4.5 * k} ${-1 * k}L${-1.2 * k} ${-1.4 * k}`}
                className={styles.thingIcon}
              />
            </g>
          )}
          <g transform={`translate(${handles.size[0]} ${handles.size[1]})`}>
            <circle r={9 * k} className={styles.thingHandle} />
            <path
              d={`M${-4 * k} ${4 * k}L${4 * k} ${-4 * k}M${0.5 * k} ${-4 * k}H${4 * k}V${-0.5 * k}M${-4 * k} ${0.5 * k}V${4 * k}H${-0.5 * k}`}
              className={styles.thingIcon}
            />
          </g>
          {dragging?.areaId === THING && selectedAreaId && (
            <text
              className={styles.thingLabel}
              x={(dragging.index === 0 && handles.turn ? handles.turn : handles.size)[0]}
              y={(dragging.index === 0 && handles.turn ? handles.turn : handles.size)[1] - 14 * k}
              fontSize={11 * k}
            >
              {dragging.index === 0 ? `${settings.lookTurns?.[selectedAreaId] ?? 0}°` : `${fmt(settings.lookSizes?.[selectedAreaId] ?? 0, 1)} m`}
            </text>
          )}
        </g>
      )}

      {gliding && selectedArea && dragging && (
        <LiveDrag live={live} outline={selectedArea.outline} index={dragging.index} toScreen={toScreen} k={k} part="point" />
      )}
      {glidingPin && look?.things.get(glidingPin.id) && (
        <LivePin live={live} thing={look.things.get(glidingPin.id)!} uid={uid} from={pinAt(glidingPin)} scale={scale} toScreen={toScreen} k={k} />
      )}
      {snapMark && (
        <circle
          className={snapMark.corner ? styles.snapCorner : styles.snapEdge}
          cx={toScreen(snapMark.x, snapMark.y)[0]}
          cy={toScreen(snapMark.x, snapMark.y)[1]}
          r={(snapMark.corner ? 7 : 5) * k}
        />
      )}

      {overlay?.map((line, i) => {
        if (line.points.length < 2) return null;
        const pts = pointsAt(line.points, toScreen);
        const cls = OVERLAY_CLASS[line.color] ?? styles.overlayLive;
        return line.closed ? (
          <polygon key={'ov' + i} points={pts} className={cls} />
        ) : (
          <polyline key={'ov' + i} points={pts} className={cls} />
        );
      })}

      {preview?.map((piece, i) => (
        <polygon
          key={'piece' + i}
          points={pointsAt(piece, toScreen)}
          className={[styles.pieceA, styles.pieceB, styles.pieceC][i] ?? styles.pieceB}
        />
      ))}

      {pendingPoints && pendingPoints.length >= 2 && (
        <polyline
          points={pointsAt(pendingPoints, toScreen)}
          className={styles.splitLine}
        />
      )}
      {onInsertPending &&
        pendingPoints?.slice(1).map((next, i) => {
          const p = pendingPoints[i];
          if (!showMidpoint(p, next)) return null;
          const [sx, sy] = toScreen((p.x + next.x) / 2, (p.y + next.y) / 2);
          return <circle key={'m' + i} cx={sx} cy={sy} r={2.5 * k} className={styles.midpoint} />;
        })}
      {pendingPoints?.map((p, i) => {
        const [sx, sy] = toScreen(p.x, p.y);
        return <circle key={i} cx={sx} cy={sy} r={5 * k} className={styles.splitPoint} />;
      })}
    </>
  );
}
