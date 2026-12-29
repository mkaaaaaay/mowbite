'use client';

import {SatelliteSignalIcon} from '@/components/icons';
import StatusFacts from '@/components/StatusFacts';
import {shown} from '@/lib/dashboard';
import {mainOf, type Fact} from '@/lib/factRows';
import {tr} from '@/lib/i18n';
import type {GpsQuality} from '@/lib/status';
import {between, lookedAt, near, SMALL_LIMITS, turnedBy, zoomedBy, type Look} from '@/lib/mower3d/camera';
import {nameRound} from '@/lib/mower3d/parts';
import {aroundModel, placeOf} from '@/lib/mower3d/places';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import type {Camera} from '@/lib/mower3d/renderer';
import {useEffect, useImperativeHandle, useRef, type ReactNode, type Ref} from 'react';
import {connect} from './connect';
import styles from './Model.module.css';
import type {SmallModel} from './useGrow';
import {useLive, type Known} from './useLive';
import {usePinch} from './usePinch';
import {useRpm} from './useRpm';
import {useStage} from './useStage';

const LAWN = {field: 0.78, grass: 0.85};
// a bigger lawn with the station on it
const DOCK_LAWN = 1.15;
// back to how it's looked at normally this long after the last touch (ms), and how fast (1/s)
const BACK_MS = 10000;
const BACK_RATE = 4;
// how many of the satellite's arcs are full
const ARCS: Record<GpsQuality, number> = {fix: 2, float: 1, poor: 0, none: 0};

interface Props {
  mower: MowerKey;
  known: Known;
  // the values to show here, the temperatures and the blade's speed without those switched off (hidden)
  facts: Fact[];
  hidden: string[] | undefined;
  stopped: boolean;
  className?: string;
  // the 3D view lies over it
  covered: boolean;
  // the values as ever, where the device can't draw it
  rows: ReactNode;
  onOpen: () => void;
  // whether the device can draw it, once that's known
  onDrawn: (can: boolean) => void;
  ref: Ref<SmallModel>;
}

// the mower in the status card with its values round it. a tap opens the 3D view
export default function Model({mower: key, known, facts, hidden, stopped, className, covered, rows, onOpen, onDrawn, ref}: Props) {
  const mower = MOWERS[key];
  const {small} = mower.views;
  const {live} = known;
  const blade = useRpm();
  const seen = (f: Fact) => shown(hidden, f.key, f.warn);
  const temps = known.temps.filter(seen);
  const around = aroundModel(blade.fact && seen(blade.fact) ? [...facts, blade.fact] : facts, temps);

  const box = useRef<HTMLButtonElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const lines = useRef<SVGSVGElement>(null);
  const corners = useRef(new Map<string, HTMLElement>());
  // touched: when a finger was last on it, as the pictures count time
  const look = useRef({look: small, touched: 0, held: false});
  const drawn = useRef<Camera | null>(null);
  const read = useLive(mower, known, blade.rpm, null, false);
  const {state, redraw} = useStage(canvas, {
    mower,
    size: 'small',
    covered,
    live: read,
    camera: (scene, dt, now) => {
      const l = look.current;
      if (l.held || !l.touched) l.touched = now;
      if (l.look !== small && now - l.touched > BACK_MS) {
        l.look = near(l.look, small) ? small : between(l.look, small, 1 - Math.exp(-dt * BACK_RATE));
        redraw();
      }
      const {turned, close} = lookedAt(l.look, small);
      box.current?.toggleAttribute('data-turned', turned);
      box.current?.toggleAttribute('data-close', close);
      return (drawn.current = {...l.look, ...LAWN, ...(scene.dock && {field: DOCK_LAWN})});
    },
    // a line from each value to its part
    drawn: (project) => {
      const top = canvas.current?.getBoundingClientRect();
      if (!top) return;
      const all = [...(lines.current?.children ?? [])] as SVGGElement[];
      const ways = all.map((g) => {
        const at = placeOf(mower, g.dataset.key!);
        const value = corners.current.get(g.dataset.key!)?.getBoundingClientRect();
        if (!at || !value) return null;
        const right = value.left - top.left > top.width / 2;
        return {from: [(right ? value.left - 6 : value.right + 6) - top.left, value.bottom - top.top - 8] as const, to: project(at)};
      });
      ways.forEach((w, i) => w && connect(all[i], w.from, w.to));
    },
  });
  useEffect(() => onDrawn(state !== 'unsupported'), [state, onDrawn]);
  useImperativeHandle(ref, () => ({
    place() {
      const el = box.current;
      const at = el?.getBoundingClientRect();
      const seen = at && at.bottom > 0 && at.top < window.innerHeight && at.height > 0;
      return el && seen && drawn.current ? {box: at, round: parseFloat(getComputedStyle(el).borderTopLeftRadius), camera: drawn.current} : null;
    },
  }), []);
  const change = (next: Look) => {
    look.current = {look: next, touched: 0, held: true};
    redraw();
  };
  usePinch(
    box,
    {
      turn: (dx, dy) => change(turnedBy(look.current.look, dx, dy, SMALL_LIMITS)),
      zoom: (f) => change(zoomedBy(look.current.look, f, SMALL_LIMITS)),
      done: () => {
        look.current = {...look.current, touched: 0, held: false};
      },
      tap: onOpen,
    },
    true,
  );

  if (state === 'unsupported') return rows;
  const value = (f: Fact) => (live ? mainOf(f.value) : '–');
  // (into and out of the dock it's off on purpose: no fix and no warning)
  const gpsOff = !live || (known.gps === 'none' && !around.gps?.warn);
  const gpsSaid = around.gps && `${around.gps.label}: ${live ? around.gps.value : '–'}`;
  const corner = (side: 'left' | 'right') =>
    around[side].map((f, i) => (
      <div
        key={f.key}
        ref={(el) => {
          if (el) corners.current.set(f.key, el);
          else corners.current.delete(f.key);
        }}
        className={[styles.value, styles[side], i ? styles.low : styles.high, f.warn ? styles.warn : ''].join(' ')}
      >
        {nameRound(f.key) ? tr(nameRound(f.key)!) : f.label}
        <strong>{value(f)}</strong>
      </div>
    ));
  return (
    <div className={className}>
      <div className={styles.model} data-model3d={state}>
        <button ref={box} type="button" className={styles.open} data-no-swipe aria-label={tr('Open 3D view')}>
          <canvas ref={canvas} aria-hidden />
        </button>
        <svg ref={lines} className={styles.lines} aria-hidden>
          {live &&
            [...around.left, ...around.right].map(
              (f) =>
                placeOf(mower, f.key) && (
                  <g key={f.key} data-key={f.key} className={f.warn ? styles.warnLine : undefined}>
                    <path />
                    <circle r="2.6" />
                  </g>
                ),
            )}
        </svg>
        {corner('left')}
        {corner('right')}
        {around.gps && (
          <div
            className={[styles.value, styles.middle, styles.high, styles.gps].join(' ')}
            role="img"
            aria-label={gpsSaid}
            title={gpsSaid}
            data-gps={gpsOff ? 'off' : known.gps}
            data-warn={(live && around.gps.warn) || undefined}
          >
            <SatelliteSignalIcon arcs={gpsOff ? 0 : ARCS[known.gps]} />
            <strong>{value(around.gps)}</strong>
          </div>
        )}
        {live && (around.speed || around.rpm) && (
          <div className={[styles.value, styles.middle, styles.low].join(' ')}>
            {around.rpm && <span className={around.rpm.warn ? styles.warn : styles.rpm}>{around.rpm.value}</span>}
            {around.speed && <strong className={styles.speed}>{around.speed.value}</strong>}
          </div>
        )}
      </div>
      <StatusFacts facts={around.facts} temps={around.temps} stopped={stopped} stale={!live} />
    </div>
  );
}
