import {eased, growing} from '@/lib/mower3d/camera';
import {clamp} from '@/lib/mower3d/matrix';
import type {Camera} from '@/lib/mower3d/renderer';
import {useCallback, useLayoutEffect, useRef, type RefObject} from 'react';

// The 3D view grows out of the dashboard's small model and shrinks back into it

// the small model as it was drawn last, round: its corners (px). null while it can't be seen
export interface SmallModel {
  place: () => {box: DOMRect; round: number; camera: Camera} | null;
}

// how long the way takes (s), and from where on the values show again
const GROWS = 0.42;
const SHRINKS = 0.32;
const SHOWS = 0.72;
// a picture that took longer doesn't make it jump (s)
const LONGEST = 0.05;

// layer: all of the view that grows, canvas: the picture in it. calm: at once
export function useGrow(layer: RefObject<HTMLElement | null>, canvas: RefObject<HTMLCanvasElement | null>, small: RefObject<SmallModel | null>, calm: boolean, onClose: () => void) {
  // how far it has grown (0..1), and whether it's on the way back
  const way = useRef({share: 1, back: false});
  const frame = useRef(0);

  // close: on the way back, called at its end
  const go = useCallback(
    (close?: () => void) => {
      const w = way.current;
      const back = !!close;
      w.back = back;
      // (on the way back it stays small until it's gone)
      const end = () => {
        if (close) return close();
        w.share = 1;
        layer.current?.removeAttribute('data-growing');
        layer.current?.removeAttribute('style');
      };
      const show = () => {
        const el = layer.current;
        const from = small.current?.place();
        if (!el || !from || w.share === (back ? 0 : 1)) return false;
        const {box, round} = from;
        const rest = 1 - eased(w.share);
        const inset = [box.top, window.innerWidth - box.right, window.innerHeight - box.bottom, box.left].map((v) => `${(v * rest).toFixed(1)}px`);
        el.style.setProperty('clip-path', `inset(${inset.join(' ')} round ${(round * rest).toFixed(1)}px)`);
        el.style.setProperty('opacity', `${Math.min(1, 0.25 + w.share * 4)}`);
        el.toggleAttribute('data-growing', back || w.share < SHOWS);
        return true;
      };
      let last = performance.now();
      const step = (now: number) => {
        const dt = clamp((now - last) / 1000, 0, LONGEST);
        last = now;
        w.share = clamp(w.share + (back ? -dt / SHRINKS : dt / GROWS));
        if (show()) frame.current = requestAnimationFrame(step);
        else end();
      };
      cancelAnimationFrame(frame.current);
      step(last);
    },
    [layer, small],
  );

  const start = useRef(calm);
  useLayoutEffect(() => {
    if (!start.current && small.current?.place()) {
      way.current.share = 0;
      go();
    }
    return () => cancelAnimationFrame(frame.current);
  }, [go, small]);

  return {
    leave: () => {
      if (calm) onClose();
      else if (!way.current.back) go(onClose);
    },
    // how it's looked at on the way there
    camera: (to: Camera): Camera => {
      const from = way.current.share < 1 && small.current?.place();
      const at = from && canvas.current?.getBoundingClientRect();
      return from && at ? growing(from.camera, from.box, to, at, eased(way.current.share)) : to;
    },
  };
}
