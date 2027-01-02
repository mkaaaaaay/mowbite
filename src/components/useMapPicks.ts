import type {MapArea, Point} from '@/hooks/useMowerMap';
import {containsPoint} from '@/lib/geometry';
import {isPin, pinAt} from '@/lib/mowerBody';
import {frameOpen} from '@/lib/frameOpen';
import {nearestOnOutline, snapPoint} from '@/lib/snapAreas';
import type {Layer} from '@/lib/mapThings';
import type {RefObject} from 'react';
import {pictureTapped, type GardenThings} from './gardenLook';
import {WIDTH} from './mapFrame';
import type {Handle, ThingHandles} from './mapHandles';
import type {MapViewProps} from './mapViewProps';
import type {MapViewState} from './useMapView';

export type MapPicks = ReturnType<typeof useMapPicks>;
// what of the map is under a finger or the mouse: the point of the map, an area, a point of an outline or of the line
// being drawn, a pin, a handle of a picture
export function useMapPicks({map, selectedAreaId, onSelectArea, onMoveVertex, onInsertVertex, pickingPoints, pendingPoints, onMovePending, onInsertPending, snap, decor}: MapViewProps, {toScreen, toLocal, pxPerMeter, shown: view}: MapViewState, {svgRef, frameRef, areas, selectedArea, hidden, look, handles, editing}: {
  svgRef: RefObject<SVGSVGElement | null>;
  frameRef: RefObject<HTMLDivElement | null>;
  // big ones first
  areas: MapArea[];
  selectedArea?: MapArea;
  hidden: Set<Layer>;
  look: GardenThings | null;
  handles: ThingHandles | null;
  // not while the coverage is shown
  editing: boolean;
}) {
  // the width the map takes on screen (px): the frame's, the svg is bigger
  const framePx = () => (frameRef.current ?? svgRef.current)?.getBoundingClientRect().width || 1;
  // px on screen in meters
  const meters = (px: number) => px / ((pxPerMeter * framePx()) / WIDTH);

  const clientToSvg = (clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const local = pt.matrixTransform(ctm.inverse());
    return [local.x, local.y];
  };

  const clientToLocal = (clientX: number, clientY: number): [number, number] | null => {
    const p = clientToSvg(clientX, clientY);
    return p ? toLocal(p[0], p[1]) : null;
  };

  // not switched off in the layers
  const shown = (a: MapArea) => !hidden.has(a.properties.type as Layer);

  // clicking the selected area again goes to the next one shown underneath
  const selectAt = (clickedId: string, clientX: number, clientY: number) => {
    const local = clientToLocal(clientX, clientY);
    if (clickedId !== selectedAreaId || !local) {
      onSelectArea?.(clickedId);
      return;
    }
    const stack = areas.filter((a) => !isPin(a) && shown(a) && containsPoint(a.outline, local[0], local[1])).reverse();
    const i = stack.findIndex((a) => a.id === selectedAreaId);
    if (stack.length > 1) onSelectArea?.(stack[(i + 1) % stack.length].id);
  };

  // a point being dragged or set put onto the nearest corner or edge of another area within reach (snap on, without alt
  // held), with the place it went to marked. A line being drawn to split an area or cut a shape out of it doesn't snap
  // onto that area, nor onto a neighbour's corner or edge on its outline or across it: put onto its edge or over it, the
  // line wouldn't cross it and a shape would touch it. a pin and an area not settled yet aren't snapped onto,
  // and nothing snaps while decorating
  const snapAt = (x: number, y: number, exclude: string | null, touch: boolean) => {
    const svg = svgRef.current;
    if (!snap?.on || !svg || decor) return null;
    const reach = meters(touch ? 20 : 10);
    const others = map.areas.filter((a) => a.id !== exclude && !isPin(a) && !frameOpen(a) && shown(a)).map((a) => a.outline);
    const s = snapPoint({x, y}, others, reach);
    const cut = pickingPoints ? map.areas.find((a) => a.id === exclude) : undefined;
    if (s && cut && ((nearestOnOutline(cut.outline, s)?.d ?? 1) < 0.002 || containsPoint(cut.outline, s.x, s.y) !== containsPoint(cut.outline, x, y))) return null;
    return s;
  };

  // midpoints are only offered where there's room for them
  const showMidpoint = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y) * pxPerMeter >= 30;

  // nearest vertex or edge midpoint within finger/mouse reach, handles themselves are too small to hit. closed: also the
  // middle between the last point and the first
  const nearestHandle = (points: Point[], [x, y]: [number, number], touch: boolean, mids: boolean, closed: boolean): Handle | null => {
    let best: Handle | null = null;
    let bestDist = meters(touch ? 22 : 12);
    const offer = (mid: boolean, index: number, at: Point) => {
      const d = Math.hypot(at.x - x, at.y - y);
      if (d >= bestDist) return;
      bestDist = d;
      best = {mid, index, x: at.x, y: at.y};
    };
    points.forEach((p, i) => {
      offer(false, i, p);
      const next = points[closed ? (i + 1) % points.length : i + 1];
      if (mids && next && showMidpoint(p, next)) offer(true, i, {x: (p.x + next.x) / 2, y: (p.y + next.y) / 2});
    });
    return best;
  };
  // (decorating leaves the areas' shapes alone)
  const pickHandle = (clientX: number, clientY: number, touch: boolean) => {
    const local = clientToLocal(clientX, clientY);
    if (!local || !selectedArea || !onMoveVertex || pickingPoints || decor) return null;
    return nearestHandle(selectedArea.outline, local, touch, !!onInsertVertex, true);
  };
  // same for the points of a line that's being drawn (split, new area)
  const pickPending = (clientX: number, clientY: number, touch: boolean) => {
    const local = clientToLocal(clientX, clientY);
    if (!local || !pickingPoints || !pendingPoints?.length || !onMovePending) return null;
    return nearestHandle(pendingPoints, local, touch, !!onInsertPending, false);
  };
  // decorating with no picture to set: the pin or the area's picture a press or a tap hits (gardenLook pictureTapped, a
  // finger's 24 px round its middle at least)
  const pickPicture = (clientX: number, clientY: number) => {
    const p = decor && !decor.armed ? clientToSvg(clientX, clientY) : null;
    if (!p) return null;
    const at = (q: Point) => {
      const [x, y] = toScreen(q.x, q.y);
      return {x, y};
    };
    return pictureTapped(areas.filter((a) => isPin(a) || shown(a)), look, at, {x: p[0], y: p[1]}, (24 * view.size) / framePx());
  };
  // the same for a pin only, and where it stands: it goes along with the finger
  const pickPin = (clientX: number, clientY: number) => {
    const hit = pickPicture(clientX, clientY);
    const a = hit?.pin && map.areas.find((x) => x.id === hit.id);
    return hit && a ? {id: a.id, d: hit.d, at: pinAt(a)} : null;
  };
  // a press on a marker near a point of the area being edited (or near a pin) moves it: the marker only takes it otherwise
  const grabbable = (e: React.PointerEvent) =>
    editing &&
    !!(
      pickPending(e.clientX, e.clientY, e.pointerType !== 'mouse') ||
      (selectedArea && pickHandle(e.clientX, e.clientY, e.pointerType !== 'mouse')) ||
      pickPin(e.clientX, e.clientY)
    );
  // a press on one of the picture's handles: which one and how far from it (svg units), null for none in reach
  const pickThingHandle = (clientX: number, clientY: number, touch: boolean): {kind: 'turn' | 'size'; d: number} | null => {
    const p = clientToSvg(clientX, clientY);
    const svg = svgRef.current;
    if (!p || !svg || !handles) return null;
    const reach = ((touch ? 22 : 12) * view.size) / framePx();
    const far = (q: [number, number] | null) => (q ? Math.hypot(q[0] - p[0], q[1] - p[1]) : Infinity);
    const [turn, size] = [far(handles.turn), far(handles.size)];
    if (Math.min(turn, size) > reach) return null;
    return turn <= size ? {kind: 'turn', d: turn} : {kind: 'size', d: size};
  };
  return {meters, clientToSvg, clientToLocal, selectAt, snapAt, showMidpoint, pickHandle, pickPending, pickPicture, pickPin, pickThingHandle, grabbable};
}
