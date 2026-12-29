import {createEaser} from '@/lib/poseEaser';
import type {liveGlide} from '@/hooks/useMowerPosition';
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';
import {toScreenOf} from './mapFrame';
import type {MapViewState} from './useMapView';

// the svg while it glides along the mower: GLIDE frames wide, slid along by a transform. a new anchor draws all of it
// again, on a phone that's a stutter: the gpu only rasters what's near the frame, a wider one costs little and comes seldom
const GLIDE = 4;
export const GLIDING: React.CSSProperties = {position: 'absolute', left: 0, top: 0, width: `${GLIDE * 100}%`, height: `${GLIDE * 100}%`, transformOrigin: '0 0'};

export type MapGlide = ReturnType<typeof useMapGlide>;
// following the mower: the map slid along under its frame with it
export function useMapGlide({followed, followShift, toScreen, fitRef, glides, glideSize, followZoom, svgBox}: MapViewState, {livePoses, frameRef, sheetRef}: {
  livePoses: ReturnType<typeof liveGlide>;
  // the frame, and what moves under it: both layers of the map
  frameRef: RefObject<HTMLDivElement | null>;
  sheetRef: RefObject<HTMLDivElement | null>;
}) {
  // the zoom a pinch asks for while the map glides along the mower: shown by scaling what's drawn (slide) until it's
  // drawn at that zoom, every move of the fingers drawn again stuttered for seconds
  const pinchZoomRef = useRef<number | null>(null);
  const [followEaser] = useState(createEaser);
  useEffect(() => {
    followEaser.push(livePoses ? null : followed);
  }, [followEaser, followed, livePoses]);
  // following with the geometry fitted to the map: the map is drawn once for GLIDE windows around an anchor and
  // only slid along under its frame every frame (a css transform, the phone's gpu moves it without drawing anything
  // again). Drawn again with a new anchor once the mower got too far from it. Each new viewBox drew the whole map again
  // and stuttered on phones. also without zoom, the record page's remote follows the mower like that
  const [anchor, setAnchor] = useState<{x: number; y: number; size: number} | null>(null);
  const [gx, gy] =
    anchor && anchor.size === glideSize ? [anchor.x, anchor.y] : followed ? toScreen(followed.x, followed.y) : [0, 0];
  // what the svg shows while gliding, for the frame loop: the anchor in svg units and the window's size
  const glideRef = useRef<{x: number; y: number; size: number; zoom: number; fixed: boolean; asked: boolean} | null>(null);
  // (read by the frame loop)
  const shiftRef = useRef(followShift);
  useEffect(() => {
    shiftRef.current = followShift;
  }, [followShift]);
  const anchored = !!anchor && anchor.size === glideSize;
  // what the svg draws: while it glides all of it round the anchor, the frame moves on over it with the mower. the grid
  // and the imagery cover that, lines or tiles coming and going with the frame would draw the whole ground again each time
  const drawnBox = glides ? {x: gx - (GLIDE / 2) * glideSize, y: gy - (GLIDE / 2) * glideSize, size: GLIDE * glideSize} : svgBox;
  const lastSlide = useRef<[number, number, number] | null>(null);
  // how wide the frame is, px: asked for in every frame the page would be laid out once more each time
  const widthRef = useRef(1);
  // the time of the frame being shown, slid again at that time after a render (see MowerMarker)
  const slidAt = useRef<number | null>(null);
  // slides the map so the eased mower is in the middle of the frame, asks for a new anchor when it gets near the edge
  // of what's drawn
  const slide = useCallback(
    (now: number = slidAt.current ?? performance.now()) => {
      const g = glideRef.current;
      const svg = sheetRef.current;
      const p = (livePoses ?? followEaser).at(now);
      if (!g || !svg || !p) return;
      const [sx, sy] = toScreenOf(fitRef.current)(p.x, p.y);
      const width = widthRef.current;
      // a pinch not drawn yet: what's drawn scaled to it round the mower
      const z = pinchZoomRef.current === null ? 1 : pinchZoomRef.current / g.zoom;
      const unit = width / (g.size * z);
      const tx = width / 2 - (sx - (g.x - (GLIDE / 2) * g.size)) * unit;
      const ty = width / 2 - shiftRef.current * width - (sy - (g.y - (GLIDE / 2) * g.size)) * unit;
      const last = lastSlide.current;
      if (!last || Math.abs(tx - last[0]) > 0.02 || Math.abs(ty - last[1]) > 0.02 || z !== last[2]) {
        svg.style.transform = `translate3d(${tx}px, ${ty}px, 0)${z === 1 ? '' : ` scale(${1 / z})`}`;
        lastSlide.current = [tx, ty, z];
      }
      // (no anchor of its own yet it goes with the mower's position: kept where it is now)
      if (!g.asked && !g.fixed) {
        g.asked = true;
        setAnchor({x: g.x, y: g.y, size: g.size});
      } else if (!g.asked && Math.max(Math.abs(sx - g.x), Math.abs(sy - g.y)) > (GLIDE / 2 - z / 2 - 0.15) * g.size) {
        g.asked = true;
        setAnchor({x: sx, y: sy, size: g.size});
      }
    },
    [followEaser, livePoses, fitRef, sheetRef],
  );
  // the anchor drawn and the slide that goes with it in the same frame, the map doesn't jump when it's drawn again
  useLayoutEffect(() => {
    glideRef.current = glides ? {x: gx, y: gy, size: glideSize, zoom: followZoom, fixed: anchored, asked: false} : null;
    // drawn at the zoom the pinch asked for (or it doesn't glide any more): no scaling left
    if (!glides || pinchZoomRef.current === followZoom) pinchZoomRef.current = null;
    lastSlide.current = null;
    widthRef.current = frameRef.current?.clientWidth || 1;
    if (glides) slide();
    else if (sheetRef.current) sheetRef.current.style.transform = '';
  }, [glides, gx, gy, glideSize, followZoom, anchored, slide, frameRef, sheetRef]);
  useEffect(() => {
    if (!glides) return;
    let frame = 0;
    const tick = (now: number) => {
      slidAt.current = now;
      slide(now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const box = frameRef.current;
    const ro = new ResizeObserver(() => {
      widthRef.current = box?.clientWidth || 1;
      slide();
    });
    if (box) ro.observe(box);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [glides, slide, frameRef]);
  return {drawnBox, glideRef, pinchZoomRef};
}
