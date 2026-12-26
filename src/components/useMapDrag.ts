import {tick} from '@/lib/haptics';
import {isPin} from '@/lib/mowerBody';
import {pressGone} from '@/lib/pointerPress';
import {looksOf, saveSettings, settingsStore, withLooks, type KeptLooks, type Settings} from '@/lib/settings';
import {useEffect, useRef, useState, type RefObject} from 'react';
import type {GardenThing} from './gardenLook';
import {PENDING, THING, type Active, type Dragging, type Gesture, type Handle, type Held, type Pointers, type Press, type ThingHandles} from './mapHandles';
import {liveStore} from './MapLive';
import type {MapViewProps} from './mapViewProps';
import type {MapPicks} from './useMapPicks';
import type {MapViewState} from './useMapView';

// a drag that starts with this press, not moved yet
const pressed = (e: Press) => ({
  pointerId: e.pointerId,
  startX: e.clientX,
  startY: e.clientY,
  lastX: e.clientX,
  lastY: e.clientY,
  moved: false,
  touch: e.pointerType !== 'mouse',
});

export type MapDrag = ReturnType<typeof useMapDrag>;
// a point, a pin or a handle of a picture dragged, from being picked up until it's let go
export function useMapDrag(
  {map, selectedAreaId, zoomable, onDragStart, onDragging, onDragCancel, onMoveVertex, onInsertVertex, onMovePending, onInsertPending, onRemovePending}: MapViewProps,
  {bounds: {minX, maxX, minY, maxY}, scale}: MapViewState,
  {clientToSvg, clientToLocal, snapAt}: MapPicks,
  {svgRef, frameRef, pointersRef, gestureRef, dragging, setDragging, setHeld, active, setActive, handles, pickedThing, settings}: {
    svgRef: RefObject<SVGSVGElement | null>;
    frameRef: RefObject<HTMLDivElement | null>;
    pointersRef: RefObject<Pointers>;
    gestureRef: RefObject<Gesture>;
    dragging: Dragging | null;
    setDragging: (d: Dragging | null) => void;
    setHeld: (h: Held | null) => void;
    active: Active | null;
    setActive: (a: Active | null) => void;
    handles: ThingHandles | null;
    pickedThing?: GardenThing;
    settings: Settings;
  },
) {
  // the window listeners of a drag in place (they come with the effect after the drag started)
  const dragListening = useRef(false);
  // where the point being dragged snapped to
  const [snapMark, setSnapMark] = useState<{x: number; y: number; corner: boolean} | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    moved: boolean;
    touch: boolean;
    // an edge midpoint was grabbed, the new point only gets added once the finger moves (or on a tap)
    insert: {x: number; y: number} | null;
    // where the point was before, for putting a drawn point back
    orig: {x: number; y: number} | null;
    // a pin being moved: how far its middle is from the finger, it doesn't jump to it
    off: {x: number; y: number} | null;
    // a point of an area: where it was moved to last, it's put there once it's let go (see live)
    at?: {x: number; y: number};
  }>({pointerId: -1, startX: 0, startY: 0, lastX: 0, lastY: 0, moved: false, touch: false, insert: null, orig: null, off: null});
  // a point of an area being dragged: where it is now, drawn by what reads it (LiveDrag, LiveLoupe), not the whole map
  const [live] = useState(liveStore);
  // finger position while dragging on touch, drives the loupe
  const [finger, setFinger] = useState<{x: number; y: number; width: number} | null>(null);
  // what a picture's handle started from: its middle (svg), its size (m), how far from the middle the finger was and what
  // was kept for the picture (put back when it turns out to be a pinch)
  const thingDrag = useRef<{kind: 'turn' | 'size'; areaId: string; cx: number; cy: number; size: number; dist: number; reaches: boolean; was: KeptLooks} | null>(
    null,
  );
  const startThingDrag = (e: Press, kind: 'turn' | 'size') => {
    if (!handles || !pickedThing || !selectedAreaId) return;
    const p = clientToSvg(e.clientX, e.clientY);
    const {pl} = handles;
    thingDrag.current = {
      kind,
      areaId: selectedAreaId,
      cx: pl.cx,
      cy: pl.cy,
      size: settings.lookSizes?.[selectedAreaId] ?? Math.max(pl.w, pl.h) / pickedThing.m,
      dist: p ? Math.max(1e-6, Math.hypot(p[0] - pl.cx, p[1] - pl.cy)) : 1,
      reaches: handles.reaches,
      was: looksOf(settingsStore.snapshot(), [selectedAreaId]),
    };
    dragRef.current = {...pressed(e), insert: null, orig: null, off: null};
    gestureRef.current.moved = true; // eat the click that follows
    setDragging({areaId: THING, index: kind === 'turn' ? 0 : 1, bounds: {minX, maxX, minY, maxY}});
  };

  const startDrag = (e: Press, areaId: string, hit: Handle) => {
    const at = {x: hit.x, y: hit.y};
    const from = map.areas.some((a) => a.id === areaId && isPin(a)) ? clientToLocal(e.clientX, e.clientY) : null;
    dragRef.current = {
      ...pressed(e),
      insert: hit.mid ? at : null,
      orig: hit.mid ? null : at,
      off: from ? {x: hit.x - from[0], y: hit.y - from[1]} : null,
    };
    gestureRef.current.moved = true; // eat the click that follows
    if (e.pointerType === 'touch') tick();
    setDragging({areaId, index: hit.mid ? hit.index + 1 : hit.index, bounds: {minX, maxX, minY, maxY}});
    setHeld(areaId === PENDING ? null : {map, bounds: {minX, maxX, minY, maxY}});
  };

  // a second finger while a point is held means the first one was the start of a pinch
  const cancelDrag = (e: React.PointerEvent<Element>) => {
    if (!dragging) return;
    const d = dragRef.current;
    if (dragging.areaId === THING) {
      // what the handle changed goes back
      const was = thingDrag.current?.was;
      const cur = settingsStore.snapshot();
      if (d.moved && was && withLooks(cur, was) !== cur) saveSettings(withLooks(cur, was));
      thingDrag.current = null;
    } else if (d.moved) {
      // a moved point only reaches the map when let go, an added one is in it already
      if (dragging.areaId !== PENDING) {
        if (d.insert) onDragCancel?.();
      } else if (d.insert) onRemovePending?.(dragging.index);
      else if (d.orig) onMovePending?.(dragging.index, d.orig.x, d.orig.y);
    }
    d.at = undefined;
    live.set(null);
    setDragging(null);
    setHeld(null);
    setFinger(null);
    setActive(null);
    onDragging?.(false);
    const first = d.pointerId;
    d.pointerId = -1;
    if (!zoomable) return;
    pointersRef.current.clear();
    pointersRef.current.set(first, {x: d.lastX, y: d.lastY});
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    gestureRef.current = {moved: true, pinchDist: null};
  };

  // a tap on a point (a finger let go before it picked it up): like a click on it, the point gets its delete button,
  // the middle of an edge a new point
  const tapHandle = (areaId: string, hit: Handle) => {
    gestureRef.current.moved = true; // not a click on the map as well
    if (hit.mid) {
      if (areaId === PENDING) onInsertPending?.(hit.index + 1, hit.x, hit.y);
      else onInsertVertex?.(areaId, hit.index + 1, hit.x, hit.y);
      setActive(null);
    } else if (areaId !== PENDING) {
      const same = active?.areaId === areaId && active.index === hit.index;
      setActive(same ? null : {areaId, index: hit.index});
    }
  };
  // let go in the moment between a point being picked up and its listeners being there: the drag ends here
  const dropUnheard = (pointerId: number) => {
    const d = dragRef.current;
    if (!dragging || dragListening.current || d.pointerId !== pointerId) return;
    d.pointerId = -1;
    thingDrag.current = null;
    setDragging(null);
    setHeld(null);
    setFinger(null);
    onDragging?.(false);
  };

  useEffect(() => {
    if (!dragging) return;

    const addPoint = (x: number, y: number) => {
      if (dragging.areaId === PENDING) onInsertPending?.(dragging.index, x, y);
      else onInsertVertex?.(dragging.areaId, dragging.index, x, y);
    };

    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (e.pointerId !== d.pointerId) return;
      // a mouse let go where its up didn't come here: the point stays where it was last
      if (e.pointerType === 'mouse' && pressGone(e)) return onUp(e);
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      // a picture's handle: turned in steps of 5°, sized in steps of 10 cm, kept with the app's settings once the step
      // changes (each save draws the garden again)
      if (dragging.areaId === THING) {
        const t = thingDrag.current;
        const p = clientToSvg(e.clientX, e.clientY);
        if (!d.moved) {
          if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < (d.touch ? 6 : 3)) return;
          d.moved = true;
          onDragging?.(true);
        }
        if (!t || !p) return;
        const cur = settingsStore.snapshot();
        if (t.kind === 'turn') {
          const deg = (Math.atan2(p[1] - t.cy, p[0] - t.cx) * 180) / Math.PI + (t.reaches ? 0 : 90);
          const turn = (Math.round((((deg % 360) + 360) % 360) / 5) * 5) % 360;
          if (cur.lookTurns?.[t.areaId] !== turn) saveSettings({...cur, lookTurns: {...cur.lookTurns, [t.areaId]: turn}});
        } else {
          const size = Math.max(0.1, Math.round(t.size * (Math.hypot(p[0] - t.cx, p[1] - t.cy) / t.dist) * 10) / 10);
          if (cur.lookSizes?.[t.areaId] !== size) saveSettings({...cur, lookSizes: {...cur.lookSizes, [t.areaId]: size}});
        }
        return;
      }
      if (!d.moved) {
        // a finger needs a bit more way, so the second finger of a pinch comes in before anything changes
        if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < (d.touch ? 10 : 4)) return;
        d.moved = true;
        // adding a point takes its own undo snapshot, drawn points aren't in the map history at all
        if (d.insert) addPoint(d.insert.x, d.insert.y);
        else if (dragging.areaId !== PENDING) onDragStart?.();
        if (dragging.areaId !== PENDING) onDragging?.(true);
      }
      const local = clientToLocal(e.clientX, e.clientY);
      const s = local && !e.altKey ? snapAt(local[0], local[1], dragging.areaId === PENDING ? (selectedAreaId ?? null) : dragging.areaId, d.touch) : null;
      const [x, y] = s ? [s.x, s.y] : local ? [local[0] + (d.off?.x ?? 0), local[1] + (d.off?.y ?? 0)] : [0, 0];
      const rect = (frameRef.current ?? svgRef.current)?.getBoundingClientRect();
      const at = d.touch && rect ? {x: e.clientX - rect.left, y: e.clientY - rect.top, width: rect.width} : null;
      // a point of an area or a pin: only it goes along, the map gets it once it's let go
      if (dragging.areaId !== PENDING) {
        if (!local || !onMoveVertex) return;
        d.at = {x, y};
        live.set({x, y, snap: s, finger: at});
        return;
      }
      setSnapMark(s);
      if (local) onMovePending?.(dragging.index, x, y);
      if (at) setFinger(at);
    };
    // the point of an area moved where it was let go
    const putDown = () => {
      const d = dragRef.current;
      if (d.at && d.moved && dragging.areaId !== PENDING) onMoveVertex?.(dragging.areaId, dragging.index, d.at.x, d.at.y);
      d.at = undefined;
      live.set(null);
    };
    const end = () => {
      const d = dragRef.current;
      setDragging(null);
      // moved, it's let go once its garden is worked out (useMapGarden). a pin's picture right away where it went
      if (!d.moved || d.off) setHeld(null);
      setFinger(null);
      setSnapMark(null);
      onDragging?.(false);
    };
    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (e.pointerId !== d.pointerId) return;
      // handled, a repeated up for the same finger does nothing
      d.pointerId = -1;
      if (dragging.areaId === THING) {
        thingDrag.current = null;
        setDragging(null);
        onDragging?.(false);
        return;
      }
      putDown();
      if (!d.moved && d.insert) {
        // a tap on an edge midpoint adds the point there
        addPoint(d.insert.x, d.insert.y);
        setActive(null);
      } else if (!d.moved && dragging.areaId !== PENDING && !d.off) {
        const same = active?.areaId === dragging.areaId && active.index === dragging.index;
        setActive(same ? null : {areaId: dragging.areaId, index: dragging.index});
      } else {
        setActive(null);
      }
      end();
    };
    const onCancel = (e: PointerEvent) => {
      if (e.pointerId !== dragRef.current.pointerId) return;
      dragRef.current.pointerId = -1;
      putDown();
      end();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    dragListening.current = true;
    return () => {
      dragListening.current = false;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, scale, minX, minY]);
  return {dragRef, live, finger, snapMark, startThingDrag, startDrag, cancelDrag, tapHandle, dropUnheard};
}
