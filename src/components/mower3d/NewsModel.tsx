import {useMedia} from '@/hooks/useMedia';
import {SMALL_LAWN} from '@/lib/mower3d/camera';
import {STILL} from '@/lib/mower3d/motion';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import {useEffect, useEffectEvent, useRef} from 'react';
import styles from './News.module.css';
import {useStage} from './useStage';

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
