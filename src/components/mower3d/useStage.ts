import {useMedia} from '@/hooks/useMedia';
import {loadModels, type LoadedModels, type ModelSize} from '@/lib/mower3d/models';
import type {Mower3d} from '@/lib/mower3d/mower';
import type {Tilt} from '@/lib/mower3d/liveChannel';
import {createMotion, type Live} from '@/lib/mower3d/motion';
import {createRenderer, type Camera, type Quality, type Renderer, type Scene} from '@/lib/mower3d/renderer';
import {useCallback, useEffect, useRef, useState, type RefObject} from 'react';
import {useLoaded} from './useLoaded';

// Keeps drawing the mower on a canvas while it's seen: loads the model, asks for what's to draw and gives way where it's
// too much for the device

type StageState = 'loading' | 'ready' | 'unsupported';

interface Stage {
  mower: Mower3d;
  size: ModelSize;
  live: (now: number) => Live;
  // how it's looked at in this picture, dt: s since the last one, now: its time (ms)
  camera: (scene: Scene, dt: number, now: number) => Camera;
  // after a picture, for what stands over the canvas
  drawn?: (project: Renderer['project'], speed: number, tilt: Tilt | null) => void;
  // every picture the screen shows for now, whatever the size
  quick?: () => boolean;
  // something lies over all of it
  covered?: boolean;
}

// one step down where a picture takes longer than SLOW (ms), and where the next stage starts: a step above the last one's,
// the device may only have been busy
const STEPS: Record<ModelSize, Quality[]> = {
  large: [
    {blades: 6000, sharpness: 2, falling: 1},
    {blades: 3500, sharpness: 1.6, falling: 1},
    {blades: 1700, sharpness: 1.25, falling: 0.5},
    {blades: 800, sharpness: 1, falling: 0.5},
  ],
  small: [{blades: 2600, sharpness: 2, falling: 1}],
};
const reached: Record<ModelSize, number> = {large: 0, small: 0};
const SLOW = 27;
// ms between two pictures at least, 0 for all the screen shows: about 20 a second do for the small one
const EVERY: Record<ModelSize, number> = {large: 0, small: 45};
// a device set to less motion gets a picture only when there's something new, at most this often (ms)
const CALM_MS = 200;
// one function for each mower and size
const loads = new Map<Mower3d, Record<ModelSize, () => Promise<LoadedModels>>>();
function loadOf(mower: Mower3d, size: ModelSize) {
  let load = loads.get(mower);
  if (!load) loads.set(mower, (load = {large: () => loadModels(mower, 'large'), small: () => loadModels(mower, 'small')}));
  return load[size];
}

export function useStage(canvas: RefObject<HTMLCanvasElement | null>, stage: Stage): {state: StageState; redraw: () => void} {
  const {mower, size} = stage;
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const models = useLoaded(loadOf(mower, size));
  const [state, setState] = useState<StageState>('loading');
  // a canvas that lost its context (the device needed it) starts over
  const [round, setRound] = useState(0);
  const news = useRef(true);
  const latest = useRef(stage);
  useEffect(() => {
    latest.current = stage;
    news.current = true;
  });

  useEffect(() => {
    const el = canvas.current;
    if (!el || !models) return;
    let renderer: Renderer | null = null;
    try {
      renderer = createRenderer(el, mower, models, {blades: STEPS[size][0].blades, fine: size === 'large'});
    } catch {
      // (a shader the device can't take)
    }
    const r = renderer;
    const told = setTimeout(() => setState(r ? 'ready' : 'unsupported'), 0);
    if (!r) return () => clearTimeout(told);

    const motion = createMotion(calm, mower, models);
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    let mean = 16;
    let step = Math.max(0, reached[size] - 1);
    news.current = true;
    const draw = (now: number) => {
      const s = latest.current;
      const took = now - last;
      const pause = calm ? CALM_MS : s.quick?.() ? 0 : EVERY[size];
      if (took < pause) {
        frame = requestAnimationFrame(draw);
        return;
      }
      // (a little before it's due, it waits for the screen then)
      if (pause) timer = setTimeout(() => (frame = requestAnimationFrame(draw)), pause - 8);
      else frame = requestAnimationFrame(draw);
      // (once anyway, the 3D view shrinks into it)
      if ((s.covered && last) || (calm && !news.current)) return;
      last = now;
      news.current = false;
      if (!calm && took < 250) {
        mean += (took - mean) * 0.04;
        if (mean > SLOW && step < STEPS[size].length - 1) {
          reached[size] = ++step;
          mean = 16;
        }
      }
      const scene = motion.step(now, s.live(now));
      r.draw(scene, s.camera(scene, Math.min(0.1, took / 1000), now), STEPS[size][step], calm ? 0 : motion.air());
      s.drawn?.(r.project, motion.speed(), motion.tilt());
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
      if (!el.isConnected) r.free();
    };
  }, [canvas, mower, models, size, calm, round]);

  return {state, redraw: useCallback(() => void (news.current = true), [])};
}
