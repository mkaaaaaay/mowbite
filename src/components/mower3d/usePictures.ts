import {useMedia} from '@/hooks/useMedia';
import {useCallback, useEffect, useRef, useState, type RefObject} from 'react';

// Keeps drawing on a canvas while it's seen, and starts over with one that lost its context

export type StageState = 'loading' | 'ready' | 'unsupported';

export interface Pictures {
  // ms between two pictures at least, 0 for all the screen shows
  pause?(): number;
  // nothing to draw for now, the first one is drawn anyway
  rests?(): boolean;
  // now: its time, took: since the last one (ms). false: it's too much for the device, no more of them
  draw(now: number, took: number): boolean | void;
  free(): void;
}

// a device set to less motion gets a picture only when there's something new, at most this often (ms)
const CALM_MS = 200;
// a picture that takes longer is too much for the device (ms)
const SLOW = 27;
// even the lowest step is too much then (ms)
const HOPELESS = 100;
// a gap that long is a pause, that many in a row are pictures that take so long (the first one always has one)
const GAP = 250;
const GAPS = 4;

// steps down through what a device can take, one each time it's too slow. onDown: with the new step
export function gauge(steps: number, first: number, onDown: (step: number) => void) {
  let [step, mean, gaps] = [first, 16, 0];
  return {
    step: () => step,
    // false once even the lowest step is too much
    took(ms: number): boolean {
      gaps = ms >= GAP ? gaps + 1 : 0;
      if (gaps) return gaps < GAPS;
      mean += (ms - mean) * 0.04;
      if (mean <= SLOW) return true;
      if (step >= steps - 1) return mean < HOPELESS;
      mean = 16;
      onDown(++step);
      return true;
    },
  };
}

// begin: always the same function for the same pictures, null while there's something missing for them. it gives null where
// the device can't
export function usePictures(canvas: RefObject<HTMLCanvasElement | null>, begin: ((el: HTMLCanvasElement, calm: boolean) => Pictures | null) | null): {state: StageState; redraw: () => void} {
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const [state, setState] = useState<StageState>('loading');
  // a canvas that lost its context (the device needed it) starts over
  const [round, setRound] = useState(0);
  const news = useRef(true);
  useEffect(() => {
    news.current = true;
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el || !begin) return;
    let begun: Pictures | null = null;
    try {
      begun = begin(el, calm);
    } catch {
      // (a shader the device can't take)
    }
    const pictures = begun;
    const told = setTimeout(() => setState(pictures ? 'ready' : 'unsupported'), 0);
    if (!pictures) return () => clearTimeout(told);

    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    news.current = true;
    const draw = (now: number) => {
      const took = now - last;
      const pause = calm ? CALM_MS : (pictures.pause?.() ?? 0);
      if (took < pause) {
        frame = requestAnimationFrame(draw);
        return;
      }
      // (a little before it's due, it waits for the screen then)
      if (pause) timer = setTimeout(() => (frame = requestAnimationFrame(draw)), pause - 8);
      else frame = requestAnimationFrame(draw);
      if ((last && pictures.rests?.()) || (calm && !news.current)) return;
      last = now;
      news.current = false;
      if (pictures.draw(now, took) !== false) return;
      stop();
      setState('unsupported');
    };
    const stop = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
    const watch = new IntersectionObserver(([e]) => {
      stop();
      if (e.isIntersecting) frame = requestAnimationFrame(draw);
    });
    watch.observe(el);
    const lost = (e: Event) => {
      e.preventDefault();
      stop();
    };
    const back = () => setRound((n) => n + 1);
    el.addEventListener('webglcontextlost', lost);
    el.addEventListener('webglcontextrestored', back);
    return () => {
      clearTimeout(told);
      watch.disconnect();
      stop();
      el.removeEventListener('webglcontextlost', lost);
      el.removeEventListener('webglcontextrestored', back);
      // (drawn on again right away otherwise)
      if (!el.isConnected) pictures.free();
    };
  }, [canvas, begin, calm, round]);

  return {state, redraw: useCallback(() => void (news.current = true), [])};
}
