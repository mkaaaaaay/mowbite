'use client';

import {BladeIcon} from '@/components/icons';
import {useMedia} from '@/hooks/useMedia';
import {shown} from '@/lib/dashboard';
import {mainOf} from '@/lib/factRows';
import {tr} from '@/lib/i18n';
import {between, cameRound, dockLawn, followed, lookedAt, near, onStage, SMALL_LAWN, SMALL_LIMITS, spinOf, spun, swingOf, turnedBy, zoomedBy, type Follow, type Look} from '@/lib/mower3d/camera';
import {nameRound} from '@/lib/mower3d/parts';
import {glowOf, type Glow} from '@/lib/mower3d/glow';
import type {Around} from '@/lib/mower3d/places';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import type {Camera} from '@/lib/mower3d/renderer';
import {useEffect, useImperativeHandle, useRef, type Ref} from 'react';
import styles from './Model.module.css';
import type {SmallModel} from './useGrow';
import {useLive, type Known} from './useLive';
import {usePinch} from './usePinch';
import {useRpm} from './useRpm';
import {useStage} from './useStage';

// back to how it's looked at normally this long after the last touch (ms), and how fast (1/s)
const BACK_MS = 10000;
const BACK_RATE = 4;

interface Props {
  mower: MowerKey;
  known: Known;
  // the values to show here, the blade's speed unless it's switched off (hidden)
  around: Around;
  hidden: string[] | undefined;
  // the 3D view lies over it
  covered: boolean;
  onOpen: () => void;
  // why a part glows, the card gets dark round it then
  onGlow: (why: Glow['why'] | null) => void;
  // the device can't draw it
  onCant: () => void;
  ref: Ref<SmallModel>;
}

// the mower in the status card with its values on it. a tap opens the 3D view
export default function Model({mower: key, known, around, hidden, covered, onOpen, onGlow, onCant, ref}: Props) {
  const mower = MOWERS[key];
  const {small, docked} = mower.views;
  // over all of the status card with its head and buttons on it, without fresh data none of its values
  const {live, stopped} = known;
  const glow = glowOf(mower, known);
  const blade = useRpm();
  const rpm = blade.fact && shown(hidden, blade.fact.key, blade.fact.warn) ? blade.fact : null;
  const speed = stopped ? undefined : around.speed;

  const box = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // the stage without what the head has more, its values stand by it
  const base = useRef<HTMLDivElement>(null);
  // turned: how it's looked at since a finger was last on it (touched, as the pictures count time), else null: by itself, round
  // to the look in the station by so much of the way (0..1). spin: it goes on turning (rad/s)
  const look = useRef<{turned: Look | null; touched: number; held: boolean; round: number | null; spin: number}>({turned: null, touched: 0, held: false, round: null, spin: 0});
  const itself = () => (docked ? between(small, docked.small, look.current.round ?? +known.charger) : small);
  const drawn = useRef<Camera | null>(null);
  const follow = useRef<Follow | null>(null);
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const read = useLive(mower, known, blade.rpm, glow, null, false);
  const {state, redraw} = useStage(canvas, {
    mower,
    size: 'small',
    covered,
    live: read,
    quick: () => !!look.current.spin,
    camera: (scene, dt, now) => {
      const l = look.current;
      if (l.held || l.spin || !l.touched) l.touched = now;
      if (l.turned && l.spin) ({look: l.turned, spin: l.spin} = spun(l.turned, l.spin, dt));
      l.round = cameRound(l.round, known, scene.dock, dt, calm);
      const home = itself();
      if (l.turned && now - l.touched > BACK_MS) {
        l.turned = near(l.turned, home) ? null : between(l.turned, home, 1 - Math.exp(-dt * BACK_RATE));
        redraw();
      }
      const at = l.turned ?? home;
      const {turned, close} = lookedAt(at, home);
      box.current?.toggleAttribute('data-turned', turned);
      box.current?.toggleAttribute('data-close', close);
      const [el, under] = [canvas.current, base.current];
      const seen = el && under?.clientHeight ? onStage(at, el.clientWidth, under.clientHeight, el.clientHeight) : at;
      follow.current = followed(follow.current, scene.pose.heading, now / 1000);
      return (drawn.current = {...seen, ...SMALL_LAWN, yaw: seen.yaw + (calm ? 0 : swingOf(follow.current)), ...(scene.dock && {field: dockLawn(scene.dock, !!docked)})});
    },
  });
  useEffect(() => {
    if (state === 'unsupported') onCant();
  }, [state, onCant]);
  const why = glow?.why ?? null;
  useEffect(() => {
    onGlow(why);
    return () => onGlow(null);
  }, [why, onGlow]);
  useImperativeHandle(ref, () => ({
    place() {
      const el = box.current;
      const at = el?.getBoundingClientRect();
      const seen = at && at.bottom > 0 && at.top < window.innerHeight && at.height > 0;
      return el && seen && drawn.current ? {box: at, round: parseFloat(getComputedStyle(el).borderTopLeftRadius), camera: drawn.current} : null;
    },
  }), []);
  const change = (next: Look) => {
    look.current = {...look.current, turned: next, touched: 0, held: true, spin: 0};
    redraw();
  };
  const halt = () => {
    look.current.spin = 0;
  };
  usePinch(
    box,
    {
      down: halt,
      turn: (dx, dy) => change(turnedBy(look.current.turned ?? itself(), dx, dy, SMALL_LIMITS)),
      zoom: (f) => change(zoomedBy(look.current.turned ?? itself(), f, SMALL_LIMITS)),
      done: (swing) => {
        look.current = {...look.current, touched: 0, held: false, spin: calm ? 0 : spinOf(swing, SMALL_LIMITS)};
      },
      tap: () => {
        halt();
        onOpen();
      },
    },
    true,
  );

  const beside = (side: 'left' | 'right') => (
    <div className={`${styles.side} ${styles[side]}`}>
      {around[side].map((f) => (
        <div key={f.key} className={`${styles.value} ${f.warn ? styles.warn : ''}`}>
          {nameRound(f.key) ? tr(nameRound(f.key)!) : f.label}
          <strong>{mainOf(f.value)}</strong>
        </div>
      ))}
    </div>
  );
  return (
    <div className={styles.model} data-model3d={state} data-glow={glow?.why}>
      <button ref={box} type="button" className={styles.open} data-no-swipe aria-label={tr('Open 3D view')}>
        <canvas ref={canvas} aria-hidden />
      </button>
      <div ref={base} className={styles.base}>
        {live && (
          <>
            {beside('left')}
            {beside('right')}
            {speed && (
              <div className={`${styles.value} ${styles.foot} ${styles.left} ${styles.speed}`} data-dark>
                <Reading value={speed.value} />
              </div>
            )}
            {rpm && (
              <div className={[styles.value, styles.foot, styles.right, rpm.warn ? styles.warn : ''].join(' ')} data-dark>
                <BladeIcon size={17} />
                <Reading value={rpm.value} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// the number stands out from its unit
function Reading({value}: {value: string}) {
  const at = value.lastIndexOf(' ');
  return (
    <span>
      <strong>{value.slice(0, at)}</strong>
      {value.slice(at)}
    </span>
  );
}
