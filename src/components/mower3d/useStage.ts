import {loadModels, type LoadedModels, type ModelSize} from '@/lib/mower3d/models';
import type {Mower3d} from '@/lib/mower3d/mower';
import type {Tilt} from '@/lib/mower3d/liveChannel';
import {createMotion, type Live} from '@/lib/mower3d/motion';
import {createRenderer, type Camera, type Quality, type Renderer, type Scene} from '@/lib/mower3d/renderer';
import {useCallback, useEffect, useRef, type RefObject} from 'react';
import {useLoaded} from './useLoaded';
import {gauge, usePictures, type Pictures, type StageState} from './usePictures';

// Keeps drawing the mower on a canvas while it's seen: loads the model, asks for what's to draw and gives way where it's
// too much for the device

interface Stage {
  mower: Mower3d;
  size: ModelSize;
  live: (now: number) => Live;
  // what's else to draw in this picture than the mower as it stands
  arrange?: (scene: Scene, models: LoadedModels, dt: number) => Scene;
  // how it's looked at in this picture, dt: s since the last one, now: its time (ms)
  camera: (scene: Scene, dt: number, now: number) => Camera;
  // after a picture, for what stands over the canvas
  drawn?: (project: Renderer['project'], speed: number, tilt: Tilt | null) => void;
  // every picture the screen shows for now, whatever the size
  quick?: () => boolean;
  // something lies over all of it
  covered?: boolean;
}

// what a device can take step by step, and where the next stage starts: a step above the last one's, the device may only have
// been busy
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
// ms between two pictures at least, 0 for all the screen shows: about 20 a second do for the small one
const EVERY: Record<ModelSize, number> = {large: 0, small: 45};
// one function for each mower and size
const loads = new Map<Mower3d, Record<ModelSize, () => Promise<LoadedModels>>>();
export function loadOf(mower: Mower3d, size: ModelSize) {
  let load = loads.get(mower);
  if (!load) loads.set(mower, (load = {large: () => loadModels(mower, 'large'), small: () => loadModels(mower, 'small')}));
  return load[size];
}

export function useStage(canvas: RefObject<HTMLCanvasElement | null>, stage: Stage): {state: StageState; redraw: () => void} {
  const {mower, size} = stage;
  const models = useLoaded(loadOf(mower, size));
  const latest = useRef(stage);
  useEffect(() => {
    latest.current = stage;
  });

  const begin = useCallback(
    (el: HTMLCanvasElement, calm: boolean): Pictures | null => {
      const r = createRenderer(el, mower, models!, {blades: STEPS[size][0].blades, fine: size === 'large'});
      if (!r) return null;
      const motion = createMotion(calm, mower, models!);
      const can = gauge(STEPS[size].length, Math.max(0, reached[size] - 1), (step) => (reached[size] = step));
      return {
        pause: () => (latest.current.quick?.() ? 0 : EVERY[size]),
        // (once anyway, the 3D view shrinks into it)
        rests: () => !!latest.current.covered,
        draw(now, took) {
          const s = latest.current;
          if (!calm) can.took(took);
          const dt = Math.min(0.1, took / 1000);
          const stood = motion.step(now, s.live(now));
          const scene = s.arrange?.(stood, models!, dt) ?? stood;
          r.draw(scene, s.camera(scene, dt, now), STEPS[size][can.step()], calm ? 0 : motion.air());
          s.drawn?.(r.project, motion.speed(), motion.tilt());
        },
        free: r.free,
      };
    },
    [mower, models, size],
  );
  return usePictures(canvas, models && begin);
}
