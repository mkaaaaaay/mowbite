import {useEffect, useMemo, useRef, useState} from 'react';
import {boundsOf, fitIn, HEIGHT, SPAN, toScreenOf, viewFromMeters, viewToMeters, wholeView, WIDTH, type Bounds, type Fit, type Meters, type View} from './mapFrame';
import type {MapViewProps} from './mapViewProps';

// center and width in meters, so a changed map doesn't move what was looked at
const savedViews = new Map<string, Meters>();

export type MapViewState = ReturnType<typeof useMapView>;
// what's looked at: the map's fit in the square, the user's zoom and pan, a spot to show or the last visit's view, or
// the window round the mower while it's followed. frozen: the bounds while something is dragged. tall: how much of the
// square's height is seen
export function useMapView({map, mower, follow, followSpanMeters = 6, followShift = 0, zoomable, focus, focusSpan, viewKey}: MapViewProps, frozen: Bounds | undefined, tall: number) {
  // the user's zoom and pan, center and width in meters: a map that changes size (a point dragged past the edge,
  // a new area drawn outside) rescales the drawing, but what's looked at stays put
  const [viewMeters, setViewMeters] = useState<Meters | null>(null);
  // the view from the last visit, until zoomed, panned or reset. a spot to show wins over it
  const [restore, setRestore] = useState(() => (viewKey && !focus ? (savedViews.get(viewKey) ?? null) : null));
  // a new spot to show (a map kept open that gets another link) takes the view from what was zoomed to before
  const focusKey = focus ? `${focus.x},${focus.y}` : null;
  const [focused, setFocused] = useState(focusKey);
  if (focusKey !== focused) {
    setFocused(focusKey);
    if (focusKey) {
      setViewMeters(null);
      setRestore(null);
    }
  }
  // in follow mode zooming changes how many meters around the mower are shown
  const [followZoom, setFollowZoom] = useState(1);
  // follow mode switched off by hand, back on with the next drive
  const [free, setFree] = useState(false);
  if (free && !follow) setFree(false);
  const following = !!follow && !free;
  const followed = following && mower ? mower : null;
  // fitted to the map only, so the geometry doesn't change while the mower moves. follow mode
  // moves the view instead. not to the points being set: the view would jump and zoom with every one
  const fit = useMemo(() => boundsOf(map), [map]);
  const center = followed ?? mower ?? {x: 0, y: 0};
  const {minX, maxX, minY, maxY}: Bounds = frozen ??
    fit ?? {
      minX: center.x - followSpanMeters / 2,
      maxX: center.x + followSpanMeters / 2,
      minY: center.y - followSpanMeters / 2,
      maxY: center.y + followSpanMeters / 2,
    };

  const {scale, padX, padY} = fitIn({minX, maxX, minY, maxY});

  // the view between meters and svg units. setView may run from the wheel handler set up earlier, so it takes
  // the fit from a ref the last render left
  const drawn: Fit = useMemo(() => ({scale, padX, padY, minX, minY}), [scale, padX, padY, minX, minY]);
  const fitRef = useRef(drawn);
  useEffect(() => {
    fitRef.current = drawn;
  }, [drawn]);
  const view = viewMeters ? viewFromMeters(viewMeters, drawn) : null;
  const setView = (next: View | null | ((prev: View | null) => View)) =>
    setViewMeters((prev) => {
      const f = fitRef.current;
      const v = typeof next === 'function' ? next(prev ? viewFromMeters(prev, f) : null) : next;
      return v ? viewToMeters(v, f) : null;
    });

  const toScreen = toScreenOf(drawn);
  const toLocal = (sx: number, sy: number): [number, number] => [(sx - padX) / scale + minX, (HEIGHT - sy - padY) / scale + minY];

  // about 12 m around the focus point (or what's asked for), until the user zooms or pans themselves
  const home: View | null = focus
    ? (() => {
        const [fx, fy] = toScreen(focus.x, focus.y);
        const size = Math.min(WIDTH, (focusSpan ?? 12) * scale);
        return {x: fx - size / 2, y: fy - size / 2, size};
      })()
    : null;

  const restored = restore ? viewFromMeters(restore, drawn) : null;

  // what's shown: the user's zoom, the whole map, or in follow mode a window around the mower
  const base = view ?? restored ?? home ?? wholeView((maxY - minY) * scale, tall);
  let shown = base;
  if (following && followed) {
    const [sx, sy] = toScreen(followed.x, followed.y);
    const size = followSpanMeters * followZoom * scale;
    shown = {x: sx - size / 2, y: sy - size / 2 + followShift * size, size};
  }
  const glides = following && !!followed && !!fit;
  const glideSize = followSpanMeters * followZoom * scale;
  // what the frame shows, and what the svg draws: that, SPAN times as big round its middle when the map can be moved (OVERSCAN)
  const svgBox = zoomable && !glides ? {x: shown.x - (shown.size * (SPAN - 1)) / 2, y: shown.y - (shown.size * (SPAN - 1)) / 2, size: SPAN * shown.size} : shown;

  useEffect(() => {
    if (viewKey && viewMeters) savedViews.set(viewKey, viewMeters);
  }, [viewKey, viewMeters]);

  // keeps handles the same size at any zoom
  const k = shown.size / WIDTH;
  const pxPerMeter = scale / k;
  // back to the whole map, or to the window it started with round the mower
  const reset = () => {
    setView(null);
    setRestore(null);
    setFollowZoom(1);
    if (viewKey) savedViews.delete(viewKey);
  };
  return {
    bounds: {minX, maxX, minY, maxY}, drawn, fitRef, scale, toScreen, toLocal, view, setView, restore, reset, base, shown, svgBox, k, pxPerMeter,
    following, setFree, followed, followShift, followZoom, setFollowZoom, glides, glideSize,
  };
}
