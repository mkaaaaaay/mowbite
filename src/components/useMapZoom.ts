import {startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {SPAN, WHOLE, WIDTH, type View} from './mapFrame';
import type {MapGlide} from './useMapGlide';
import type {MapViewState} from './useMapView';

const MAX_ZOOM = 40;
// a view's size within them, and following how many times the window round the mower
const sizeLimits = (size: number) => Math.min(WIDTH * 4, Math.max(WIDTH / MAX_ZOOM, size));
const followLimits = (zoom: number) => Math.min(8, Math.max(0.25, zoom));
// what moves under the frame of a map that can be moved
export const OVERSCAN: React.CSSProperties = {
  position: 'absolute',
  left: `${(-(SPAN - 1) / 2) * 100}%`,
  top: `${(-(SPAN - 1) / 2) * 100}%`,
  width: `${SPAN * 100}%`,
  height: `${SPAN * 100}%`,
  transformOrigin: `${((SPAN - 1) / 2 / SPAN) * 100}% ${((SPAN - 1) / 2 / SPAN) * 100}%`,
};

// while the map moves or its lanes turn the grass and the leaves wait (Grass.module.css): behind the frosted cards each of
// their frames blurs the cards again, and the map stutters. only they are told (data-waits): a mark on the page's root
// styles every element of the page again at the start and the end of each move
const waiting = (on: boolean) =>
  document.querySelectorAll('[data-waits]').forEach((el) => (on ? el.setAttribute('data-map-moving', '') : el.removeAttribute('data-map-moving')));
let holds = 0;
// holds them until the function it returns is called, with several holds until the last one ends
export function pageWaits() {
  holds += 1;
  waiting(true);
  return () => {
    holds -= 1;
    if (!holds) waiting(false);
  };
}

export type MapZoom = ReturnType<typeof useMapZoom>;
// panned and zoomed, by the fingers, the wheel and the buttons
export function useMapZoom({base, setView, following, followZoom, setFollowZoom, glides}: MapViewState, {glideRef, pinchZoomRef}: MapGlide, {zoomable, svgEl, frameRef, sheetRef, clientToSvg}: {
  zoomable: boolean;
  svgEl: SVGSVGElement | null;
  frameRef: RefObject<HTMLDivElement | null>;
  sheetRef: RefObject<HTMLDivElement | null>;
  clientToSvg: (clientX: number, clientY: number) => [number, number] | null;
}) {
  const move = useRef<{timer?: ReturnType<typeof setTimeout>; end: () => void} | null>(null);
  const still = () => {
    clearTimeout(move.current?.timer);
    move.current?.end();
    move.current = null;
  };
  const moving = () => {
    move.current ??= {end: pageWaits()};
    clearTimeout(move.current.timer);
    move.current.timer = setTimeout(still, 400);
  };
  useEffect(() => still, []);
  // zoom by factor (<1 = in) keeping the svg point (px, py) where it is on screen
  const zoomAt = (factor: number, px: number, py: number) => {
    moving();
    if (following) {
      setFollowZoom((z) => followLimits(z * factor));
      return;
    }
    setView((prev) => {
      const v = prev ?? base ?? WHOLE;
      const size = sizeLimits(v.size * factor);
      const f = size / v.size;
      return {x: px - (px - v.x) * f, y: py - (py - v.y) * f, size};
    });
  };

  // a pinch while the map glides along the mower: the zoom asked for, drawn at it once the fingers are off or the scaled
  // map would show its edges or get blurred
  const pinchFollow = (factor: number) => {
    moving();
    const to = followLimits((pinchZoomRef.current ?? followZoom) * factor);
    pinchZoomRef.current = to;
    const drawn = glideRef.current?.zoom ?? followZoom;
    if (to / drawn > 1.5 || to / drawn < 1 / 3) setFollowZoom(to);
  };

  const zoomCenter = (factor: number) => {
    const frame = frameRef.current;
    if (zoomable && !following && !glides && frame) return zoomShift(factor, frame.clientWidth / 2, frame.clientWidth / 2, true);
    const v = base ?? WHOLE;
    zoomAt(factor, v.x + v.size / 2, v.y + v.size / 2);
  };

  // the wheel's zoom round the pointer, as a shift unless the view goes with the mower
  const wheel = useRef<(factor: number, clientX: number, clientY: number) => void>(() => {});
  useEffect(() => {
    // on the sheet both layers lie on, so it zooms over the markers on the layer above too
    const sheet = sheetRef.current;
    if (!zoomable || !svgEl || !sheet) return;

    // react's onWheel is passive, can't preventDefault the page scroll there
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      wheel.current(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY);
    };
    sheet.addEventListener('wheel', onWheel, {passive: false});
    return () => sheet.removeEventListener('wheel', onWheel);
  }, [zoomable, svgEl, sheetRef]);

  // a pan or a pinch moves the map that's drawn by a css transform (the phone's gpu moves it, nothing is drawn again), the
  // view is set from it when the fingers let go and before they reach the edge of what's drawn round the view: a map full
  // of pictures drawn again for every move of a finger stuttered
  // the view is set in a transition, react draws it in pieces and the fingers go on moving the map meanwhile. until it's
  // drawn the map on screen is the one before, moved by what was set (pending) and then by the shift since: a finger
  // moving before it was drawn (with two fingers that's the other one, in the same frame) jumped back to the old view
  type Shift = {tx: number; ty: number; s: number};
  const shift = useRef<Shift | null>(null);
  // the shifts set as views and not drawn yet, oldest first, each with the view and its number (drawnShift once drawn)
  const pending = useRef<(Shift & {view: View; n: number})[]>([]);
  const [drawnShift, setDrawnShift] = useState(0);
  // the last number given, counted on when pending is emptied: a shift still being drawn never shares one with a newer
  const lastShift = useRef(0);
  // the view drawn, for an ease or a timer started a few renders ago
  const drawnView = useRef(base);
  useLayoutEffect(() => {
    drawnView.current = base;
  });
  // the map on screen moved by the pending shifts and the one since, one after the other
  const moved = (): Shift =>
    [...pending.current, shift.current ?? {tx: 0, ty: 0, s: 1}].reduce((a, b) => ({tx: b.tx + b.s * a.tx, ty: b.ty + b.s * a.ty, s: b.s * a.s}), {tx: 0, ty: 0, s: 1});
  const show = () => {
    const sheet = sheetRef.current;
    // (while it glides along the mower the transform is useMapGlide's)
    if (!sheet || glideRef.current) return;
    const m = moved();
    sheet.style.transform = !pending.current.length && !shift.current ? '' : `translate(${m.tx}px, ${m.ty}px) scale(${m.s})`;
  };
  const commitShift = () => {
    const sh = shift.current;
    const frame = frameRef.current;
    shift.current = null;
    if (!sh || !frame) return;
    const last = pending.current.at(-1);
    const v = last?.view ?? drawnView.current ?? WHOLE;
    const unit = v.size / (frame.clientWidth || 1);
    const view = {x: v.x - (sh.tx / sh.s) * unit, y: v.y - (sh.ty / sh.s) * unit, size: sizeLimits(v.size / sh.s)};
    const n = ++lastShift.current;
    pending.current = [...pending.current, {...sh, view, n}];
    startTransition(() => {
      setView(view);
      setDrawnShift(n);
    });
  };
  // moved by dx, dy (px), scaled by f round q (px from the frame's corner) within the zoom's limits. drawn again only
  // once the frame gets near the edge of what's drawn (OVERSCAN: from -w/2 to 3w/2 at scale 1) or it's six times as big
  // and blurred
  const nudge = (dx: number, dy: number, f = 1, qx = 0, qy = 0) => {
    const svg = sheetRef.current;
    const frame = frameRef.current;
    if (!svg || !frame) return;
    const sh = (shift.current ??= {tx: 0, ty: 0, s: 1});
    const size = (pending.current.at(-1)?.view ?? drawnView.current ?? WHOLE).size / sh.s;
    f = size / sizeLimits(size / f);
    sh.tx = f * (sh.tx - qx) + qx + dx;
    sh.ty = f * (sh.ty - qy) + qy + dy;
    sh.s *= f;
    show();
    // against what's drawn now, the view before the pending ones
    const {tx, ty, s} = moved();
    const w = frame.clientWidth || 1;
    const covers = (t: number) => t - (s * w * (SPAN - 1)) / 2 <= -0.05 * w && t + (s * w * (SPAN + 1)) / 2 >= 1.05 * w;
    if (!covers(tx) || !covers(ty) || s > 6) commitShift();
  };
  // a button's or the wheel's zoom by factor (<1 = in) round q (px from the frame's corner) as a shift, the view set
  // from it once it's there. a button's eases out over a few frames, a click during it adds to what's left (a css
  // transition would have it drawn at the end's size first), the wheel's goes at once and is set a moment after its last
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settle = useRef(commitShift);
  const easing = useRef({left: 0, frame: 0, qx: 0, qy: 0});
  const zoomShift = (factor: number, qx: number, qy: number, ease: boolean) => {
    moving();
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    if (!ease) {
      nudge(0, 0, 1 / factor, qx, qy);
      settleTimer.current = setTimeout(() => {
        settleTimer.current = null;
        settle.current();
      }, 200);
      return;
    }
    const z = easing.current;
    Object.assign(z, {left: z.left - Math.log(factor), qx, qy});
    if (z.frame) return;
    let last: number | null = null;
    const step = (now: number) => {
      // each frame a part of what's left, most of it in the first 150 ms
      const d = Math.abs(z.left) < 0.004 ? z.left : z.left * (1 - Math.exp(-Math.max(0, now - (last ?? now - 16)) / 50));
      last = now;
      z.left -= d;
      nudge(0, 0, Math.exp(d), z.qx, z.qy);
      z.frame = z.left ? requestAnimationFrame(step) : 0;
      if (!z.frame) settle.current();
    };
    z.frame = requestAnimationFrame(step);
  };
  useLayoutEffect(() => {
    settle.current = commitShift;
    wheel.current = (factor, clientX, clientY) => {
      const box = frameRef.current?.getBoundingClientRect();
      if (box && !following && !glides) return zoomShift(factor, clientX - box.left, clientY - box.top, false);
      const p = clientToSvg(clientX, clientY);
      if (p) zoomAt(factor, p[0], p[1]);
    };
  });
  // a zoom still easing or waiting to be set dropped
  const stopZoom = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    cancelAnimationFrame(easing.current.frame);
    // (hidden by MapKeeper the ref stays: a frame left set would stop every later zoom)
    Object.assign(easing.current, {frame: 0, left: 0});
  }, []);
  useEffect(() => stopZoom, [stopZoom]);
  // following the mower the frame loop slides the map (useMapGlide): a zoom still easing or waiting to be set is dropped, and
  // so are the shifts not drawn yet
  useLayoutEffect(() => {
    if (!glides) return;
    stopZoom();
    shift.current = null;
    pending.current = [];
  }, [glides, stopZoom]);
  // the views set from shifts drawn: only the shift since on the map, in the same frame
  useLayoutEffect(() => {
    if (!pending.current.some((p) => p.n <= drawnShift)) return;
    pending.current = pending.current.filter((p) => p.n > drawnShift);
    show();
  });
  return {moving, zoomAt, pinchFollow, zoomCenter, nudge, commitShift};
}
