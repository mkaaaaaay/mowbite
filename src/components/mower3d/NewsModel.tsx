import {useMedia} from '@/hooks/useMedia';
import {SMALL_LAWN} from '@/lib/mower3d/camera';
import type {Live} from '@/lib/mower3d/motion';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import {useEffect, useEffectEvent, useRef} from 'react';
import styles from './News.module.css';
import {useStage} from './useStage';

// the mower by itself in the light of the studio, nothing of what it sends
const STILL: Live = {
  data: true,
  pose: null,
  speed: 0,
  dock: null,
  docked: false,
  tilt: null,
  wheels: null,
  rpm: 0,
  lifted: false,
  glow: null,
  led: null,
  charge: 1,
  tints: null,
  track: false,
  logo: true,
  mown: null,
  light: null,
  weather: null,
};
// once round in this long (s)
const ROUND = 30;

// the own mower, turning. onCant: the device can't draw it
export function NewsModel({mower: key, onReady, onCant}: {mower: MowerKey; onReady: () => void; onCant: () => void}) {
  const mower = MOWERS[key];
  const {start, small} = mower.views;
  const canvas = useRef<HTMLCanvasElement>(null);
  const turned = useRef(0);
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const {state} = useStage(canvas, {
    mower,
    size: 'small',
    live: () => STILL,
    camera: (_, dt) => {
      if (!calm) turned.current += (dt / ROUND) * 2 * Math.PI;
      return {...small, yaw: start.yaw + turned.current, pitch: 0.24, distance: small.distance * 1.18, ...SMALL_LAWN};
    },
  });
  const ready = useEffectEvent(onReady);
  const cant = useEffectEvent(onCant);
  useEffect(() => {
    if (state === 'ready') ready();
    if (state === 'unsupported') cant();
  }, [state]);
  return (
    <div className={styles.model} data-model3d={state}>
      <canvas ref={canvas} aria-hidden />
    </div>
  );
}
