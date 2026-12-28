import type {MapArea} from '@/hooks/useMowerMap';
import {takesPress} from '@/lib/pointerPress';
import {useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {WHOLE} from './mapFrame';
import {PENDING, type Dragging, type Gesture, type Handle, type Pointers, type Press, type ThingHandles} from './mapHandles';
import type {MapViewProps} from './mapViewProps';
import type {MapDrag} from './useMapDrag';
import type {MapGlide} from './useMapGlide';
import type {MapPicks} from './useMapPicks';
import type {MapViewState} from './useMapView';
import type {MapZoom} from './useMapZoom';

// a finger on a point picks it up after resting this long, moving at once it pans the map: fingers are big and points
// close together, panning shouldn't drag one along by accident. A mouse picks it up right away
const HOLD_MS = 300;
// px a finger may wobble before it pans, a mouse 4
const TOUCH_SLOP = 8;
// "hold to move" when a finger slid off a point and panned instead (only fingers wait, a mouse picks it up at once),
// not more than every 20 s so panning across a few points doesn't keep bringing it up
let holdHintAt = 0;
function wantHoldHint() {
  if (Date.now() - holdHintAt < 20000) return false;
  holdHintAt = Date.now();
  return true;
}

// the pointer on the map: a press picks something up, a finger resting on it a moment, else it pans and two fingers pinch
export function useMapPointers(
  {zoomable, decor, onSelectArea}: MapViewProps,
  {base, setView, toScreen, following, followZoom, setFollowZoom, glides}: MapViewState,
  {pinchZoomRef}: MapGlide,
  {moving, zoomAt, pinchFollow, nudge, commitShift}: MapZoom,
  {clientToSvg, pickHandle, pickPending, pickPin, pickThingHandle}: MapPicks,
  {dragRef, startThingDrag, startDrag, cancelDrag, tapHandle, dropUnheard}: MapDrag,
  {svgRef, frameRef, pointersRef, gestureRef, dragging, selectedArea, handles, editing}: {
    svgRef: RefObject<SVGSVGElement | null>;
    frameRef: RefObject<HTMLDivElement | null>;
    pointersRef: RefObject<Pointers>;
    gestureRef: RefObject<Gesture>;
    dragging: Dragging | null;
    selectedArea?: MapArea;
    handles: ThingHandles | null;
    editing: boolean;
  },
) {
  // a finger resting on a point or on a pin (decorating), until it picks it up (HOLD_MS) or turns out to pan
  const hold = useRef<{press: Press; areaId: string; hit: Handle; pin?: boolean; timer: ReturnType<typeof setTimeout>} | null>(null);
  const dropHold = () => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };
  useEffect(() => () => dropHold(), []);
  const [holdHint, setHoldHint] = useState(false);
  useEffect(() => {
    if (!holdHint) return;
    const t = setTimeout(() => setHoldHint(false), 2500);
    return () => clearTimeout(t);
  }, [holdHint]);
  const onPointerDown = (e: React.PointerEvent<Element>) => {
    const touch = e.pointerType !== 'mouse';
    if (dragging) {
      if (touch && dragRef.current.touch && e.pointerId !== dragRef.current.pointerId) cancelDrag(e);
      return;
    }
    // a point only goes along with the main button, another one pans
    const main = takesPress(e);
    // a second finger while one rests on a point: a pinch
    if (hold.current && e.pointerId !== hold.current.press.pointerId) dropHold();

    // (a picture to set picked: a tap by the picked pin sets it, its handles take nothing)
    const thingHit = main && editing && handles && !decor?.armed && pointersRef.current.size === 0 ? pickThingHandle(e.clientX, e.clientY, touch) : null;
    const pendingHit = main && editing && pointersRef.current.size === 0 ? pickPending(e.clientX, e.clientY, touch) : null;
    const hit = main && editing && !pendingHit && selectedArea && pointersRef.current.size === 0 ? pickHandle(e.clientX, e.clientY, touch) : null;
    const pinHit = main && editing && !pendingHit && !hit && pointersRef.current.size === 0 ? pickPin(e.clientX, e.clientY) : null;
    // the picture's handle only when it's closer than the point or edge's middle in reach (its size handle sits right by a
    // corner) or than a pin's middle
    const at = thingHit && hit ? clientToSvg(e.clientX, e.clientY) : null;
    const [hx, hy] = hit ? toScreen(hit.x, hit.y) : [0, 0];
    if (thingHit && !(at && Math.hypot(hx - at[0], hy - at[1]) <= thingHit.d) && !(pinHit && pinHit.d < thingHit.d)) {
      startThingDrag(e, thingHit.kind);
      return;
    }
    // a pin goes along by its middle, picked as it's picked up
    const grab = pendingHit
      ? {areaId: PENDING, hit: pendingHit}
      : hit && selectedArea
        ? {areaId: selectedArea.id, hit}
        : pinHit
          ? {areaId: pinHit.id, hit: {mid: false, index: 0, ...pinHit.at}, pin: true}
          : null;
    if (grab && (e.pointerType !== 'touch' || !zoomable)) {
      if (grab.pin) onSelectArea?.(grab.areaId);
      startDrag(e, grab.areaId, grab.hit);
      return;
    }
    if (grab) {
      const press = {pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType};
      hold.current = {
        press,
        ...grab,
        timer: setTimeout(() => {
          const h = hold.current;
          hold.current = null;
          if (!h) return;
          // the finger stays on the point: from now on it moves the point, not the map
          pointersRef.current.delete(h.press.pointerId);
          if (h.pin) onSelectArea?.(h.areaId);
          startDrag(h.press, h.areaId, h.hit);
        }, HOLD_MS),
      };
    }

    if (!zoomable) return;
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pointersRef.current.size === 1) gestureRef.current = {moved: false, pinchDist: null};
    // the second finger: the pinch goes from how far apart they are now, its first move zooms already
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      gestureRef.current.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      gestureRef.current.pinchMid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    }
  };
  const onPointerMove = (e: React.PointerEvent<Element>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!zoomable || !prev || dragging) return;
    // a mouse let go where its up didn't come here: the pan ended there
    if (e.pointerType === 'mouse' && e.buttons === 0) return onPointerEnd(e);
    const svg = svgRef.current;
    if (!svg) return;

    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    const pts = [...pointersRef.current.values()];

    if (pts.length >= 2) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const [mx, my] = [(pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2];
      const mid = clientToSvg(mx, my);
      const box = frameRef.current?.getBoundingClientRect();
      const last = gestureRef.current.pinchMid ?? [mx, my];
      if (gestureRef.current.pinchDist && following && glides) pinchFollow(gestureRef.current.pinchDist / dist);
      else if (gestureRef.current.pinchDist && following && mid) zoomAt(gestureRef.current.pinchDist / dist, mid[0], mid[1]);
      else if (gestureRef.current.pinchDist && box && !glides) {
        moving();
        // scaled round where the fingers' middle was and moved along with it: what's under the fingers stays there
        nudge(mx - last[0], my - last[1], dist / gestureRef.current.pinchDist, last[0] - box.left, last[1] - box.top);
      }
      gestureRef.current = {moved: true, pinchDist: dist, pinchMid: [mx, my]};
      return;
    }

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    if (!gestureRef.current.moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? TOUCH_SLOP : 4)) {
      // not a pan yet, don't eat the click
      pointersRef.current.set(e.pointerId, prev);
      return;
    }
    gestureRef.current.moved = true;
    // a finger that rested on a point and moves away pans, it doesn't pick the point up any more
    if (hold.current && wantHoldHint()) setHoldHint(true);
    dropHold();
    if (following) return; // the view is pinned to the mower
    moving();
    if (glides || !frameRef.current) {
      const v = base ?? WHOLE;
      const unitsPerPx = v.size / svg.getBoundingClientRect().width;
      setView({...v, x: v.x - dx * unitsPerPx, y: v.y - dy * unitsPerPx});
    } else nudge(dx, dy);
  };

  const onPointerEnd = (e: {pointerId: number; type: string}) => {
    dropUnheard(e.pointerId);
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) gestureRef.current = {...gestureRef.current, pinchDist: null, pinchMid: undefined};
    // a pinch while it glides drawn at its zoom once the fingers are off
    if (pointersRef.current.size < 2 && pinchZoomRef.current !== null) {
      if (pinchZoomRef.current === followZoom) pinchZoomRef.current = null;
      else setFollowZoom(pinchZoomRef.current);
    }
    if (pointersRef.current.size === 0) commitShift();
    const h = hold.current;
    if (h && h.press.pointerId === e.pointerId) {
      dropHold();
      if (e.type !== 'pointerup' || gestureRef.current.moved) return;
      // a tap on a pin picks it, not a click on the map as well
      if (h.pin) {
        gestureRef.current.moved = true;
        onSelectArea?.(h.areaId);
      } else tapHandle(h.areaId, h.hit);
    }
  };
  // a mouse let go outside the frame: its up goes to what's under it there, the pan ends all the same
  const pointerEnd = useRef(onPointerEnd);
  useLayoutEffect(() => {
    pointerEnd.current = onPointerEnd;
  });
  useEffect(() => {
    const onUp = (e: PointerEvent) => {
      if (pointersRef.current.has(e.pointerId)) pointerEnd.current(e);
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [pointersRef]);
  return {onPointerDown, onPointerMove, onPointerEnd, holdHint};
}
