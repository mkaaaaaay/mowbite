import {useMedia} from '@/hooks/useMedia';
import {usePoll} from '@/hooks/usePoll';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {ASK_MS, askLive, lastLive} from '@/lib/mower3d/liveChannel';
import type {Mower3d} from '@/lib/mower3d/mower';
import {MOWERS} from '@/lib/mower3d/mowers';
import {STILL} from '@/lib/mower3d/motion';
import type {MowerKey} from '@/lib/mower3d/pick';
import {penOn, type Now, type Play, type Shown, type ShowName} from '@/lib/mower3d/play';
import {byLive, playMove} from '@/lib/mower3d/playMove';
import {playPress} from '@/lib/mower3d/playPress';
import {isLift} from '@/lib/mower3d/presses';
import {frameOf, isMove, type Frame} from '@/lib/mower3d/shows';
import {RPC} from '@/lib/openmower';
import {useEffect, useEffectEvent, useRef} from 'react';
import styles from './Show.module.css';
import {useStage} from './useStage';

// a part done is drawn that long on a still one, the mower is put down by then (ms)
const SETTLED_MS = 4000;

const playOf = (frame: Frame, mower: Mower3d, show: ShowName): Play => (isMove(show) ? playMove(frame, show) : playPress(frame, mower, show));

// The own mower on a dark stage that shows what to do with it and goes along with what it measures. onCant: the device can't
// draw it
export default function Show({mower: key, shown, onCant}: {mower: MowerKey; shown: Shown; onCant: () => void}) {
  const mower = MOWERS[key];
  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  const frame = useRef<Frame>(null);
  const play = useRef<Play>(null);
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const {show, got, waits} = shown;

  // how it stands comes over the live channel
  const live = waits && (byLive(show) || isLift(show));
  const channel = !!useRpcMethods()?.has(RPC.liveSubscribe);
  usePoll(async () => {
    if (live && channel) await askLive();
  }, ASK_MS);
  const now = (): Now => ({shown, calm, tilt: live ? (lastLive()?.tilt ?? null) : null});

  useEffect(() => {
    play.current = null;
  }, [show]);

  const {state, redraw} = useStage(canvas, {
    mower,
    size: 'small',
    live: () => STILL,
    arrange: (scene, models, dt) => {
      frame.current ??= frameOf(models);
      play.current ??= playOf(frame.current, mower, show);
      return play.current.arrange(scene, now(), dt);
    },
    camera: () => play.current!.camera(now()),
    drawn: (project) => {
      const pen = over.current && penOn(over.current);
      if (!pen) return;
      const angle = play.current!.over(pen, project, now());
      const words = angle === null ? '' : `${Math.round(angle)}°`;
      if (said.current && said.current.textContent !== words) said.current.textContent = words;
    },
    quick: () => true,
  });
  // (a still one is drawn only for something new)
  useEffect(() => {
    if (!calm || !(live || got)) return;
    const until = live ? Infinity : performance.now() + SETTLED_MS;
    const timer = setInterval(() => (performance.now() < until ? redraw() : clearInterval(timer)), 250);
    return () => clearInterval(timer);
  }, [calm, live, got, redraw]);

  const cant = useEffectEvent(onCant);
  useEffect(() => {
    if (state === 'unsupported') cant();
  }, [state]);
  return (
    <div className={styles.show} data-model3d={state} data-show={show} aria-hidden>
      <canvas ref={canvas} />
      <canvas ref={over} />
      {got ? (
        <svg className={styles.got} viewBox="-19 -19 38 38">
          <path d="M-8 0.5L-2.5 6L8.5 -5.5" />
        </svg>
      ) : (
        <span ref={said} className={styles.angle} data-angle />
      )}
    </div>
  );
}
