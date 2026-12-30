'use client';

import {CubeIcon, PulseIcon, SparkIcon, WarningIcon} from '@/components/icons';
import RemoteStop from '@/components/RemoteStop';
import {useLayer} from '@/hooks/useLayer';
import {useMedia} from '@/hooks/useMedia';
import {TAP_LOCK_MS} from '@/hooks/useMowerActions';
import {tr, useLang} from '@/lib/i18n';
import {answerModelNews} from '@/lib/modelNews';
import {SMALL_LAWN} from '@/lib/mower3d/camera';
import type {Live} from '@/lib/mower3d/motion';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import {useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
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

// offers the dashboard in 3D with the own mower on it. onCant: the device can't draw it
export default function News({mower: key, onCant}: {mower: MowerKey; onCant: () => void}) {
  useLang();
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

  useEffect(() => {
    if (state === 'unsupported') onCant();
  }, [state, onCant]);

  // a tap meant for what was there before doesn't answer it
  const opened = useRef(0);
  const answer = (on: boolean) => {
    if (performance.now() - opened.current > TAP_LOCK_MS) answerModelNews(on);
  };
  useEffect(() => {
    opened.current = performance.now();
  }, []);
  const sheet = useRef<HTMLElement>(null);
  useLayer(sheet, () => answer(false));

  const title = tr('Your dashboard in 3D');
  return createPortal(
    <div className={styles.backdrop} data-no-swipe onClick={() => answer(false)}>
      <section ref={sheet} tabIndex={-1} className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} data-dark onClick={(e) => e.stopPropagation()}>
        <div className={styles.picture} data-model3d={state}>
          <canvas ref={canvas} aria-hidden />
        </div>
        <span className={styles.badge}>
          <SparkIcon size={13} />
          {tr('badge: New')}
        </span>
        <div className={styles.text}>
          <h2>{title}</h2>
          <p>{tr('An alternative dashboard with a live model of your mower.')}</p>
          <ul>
            <li>
              <PulseIcon size={24} />
              {tr('Moves along live')}
            </li>
            <li>
              <CubeIcon size={24} />
              {tr('From every side')}
            </li>
            <li>
              <WarningIcon size={24} />
              {tr("Shows what's wrong")}
            </li>
          </ul>
          <button type="button" className={styles.on} onClick={() => answer(true)}>
            {tr('Turn on now')}
          </button>
          <button type="button" className={styles.later} data-flat onClick={() => answer(false)}>
            {tr('Not now')}
          </button>
        </div>
      </section>
      <RemoteStop />
    </div>,
    document.body,
  );
}
