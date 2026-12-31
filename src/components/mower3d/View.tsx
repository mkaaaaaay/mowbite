'use client';

import {Announced} from '@/components/Announced';
import {BladeIcon, CloseIcon, FromBelowIcon, ResetViewIcon, SlidersIcon} from '@/components/icons';
import {CommandButtons, type Command} from '@/components/MowerCommands';
import {Question, type Ask} from '@/components/Question';
import RemoteStop from '@/components/RemoteStop';
import ResetEmergency from '@/components/ResetEmergency';
import type {BladeStop} from '@/hooks/useBladeStop';
import {useJustTurned} from '@/hooks/useEmergencyReset';
import {useLayer} from '@/hooks/useLayer';
import {useMedia} from '@/hooks/useMedia';
import {setsOff, TAP_LOCK_MS} from '@/hooks/useMowerActions';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useCellular} from '@/lib/cellular';
import {shown} from '@/lib/dashboard';
import type {emergencyGuide} from '@/lib/emergencyGuide';
import {mainOf} from '@/lib/factRows';
import {useHostOffers} from '@/lib/hostOs';
import {tr, useLang} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import type {Settings} from '@/lib/settings';
import type {PartHours} from '@/lib/stats';
import {between, eased, LARGE_LIMITS, reachFor, slidBy, spinOf, spun, turnedBy, withStation, zoomedBy, type Look, type Reach} from '@/lib/mower3d/camera';
import {glowOf} from '@/lib/mower3d/glow';
import {lastLive} from '@/lib/mower3d/liveChannel';
import {MOWERS} from '@/lib/mower3d/mowers';
import {picked3d, type ViewKey} from '@/lib/mower3d/parts';
import type {MowerKey} from '@/lib/mower3d/pick';
import {labelSpots, outlineOf} from '@/lib/mower3d/places';
import {hideWhole, showWhole} from '@/lib/wholeScreen';
import {useEffect, useMemo, useRef, useState, type ReactNode, type RefObject} from 'react';
import {createPortal} from 'react-dom';
import Choice from './Choice';
import {connect} from './connect';
import Level, {type LevelHandle} from './Level';
import SpeedScale, {type SpeedHandle} from './SpeedScale';
import {useGrow, type SmallModel} from './useGrow';
import {cellText, partMarks, tintsFor, useGroups, type Group} from './useGroups';
import {useLive, type Known} from './useLive';
import {usePinch} from './usePinch';
import {useRpm} from './useRpm';
import {useStage} from './useStage';
import {useWheelSpeeds} from './useWheelSpeeds';
import styles from './View.module.css';

// how long a button's way to another look takes (s), and how fast the station comes into the picture (1/s)
const RIDE = 0.65;
const REACH_RATE = 3;
// looked at from lower than this it's from below (rad)
const BELOW = -0.25;

interface Props {
  mower: MowerKey;
  known: Known;
  parts: PartHours[];
  settings: Settings;
  small: RefObject<SmallModel | null>;
  // the dashboard's buttons with their locks, a drive announced in place of them, the question before the way home, and
  // why one is locked or what the mower answered
  commands: Command[];
  announced: boolean;
  ask: Ask | null;
  said: string | null;
  // an emergency stop to reset: what it says about it and the dashboard's reset with its locks, in place of the buttons
  stop: {title: string; guide: ReturnType<typeof emergencyGuide>; bladeStop: BladeStop | null; disabled: boolean; onReset: () => void} | null;
  onClose: () => void;
}

// the mower in 3D over the whole screen
export default function View({mower: key, known, parts, settings, small, commands, announced, ask, said, stop, onClose}: Props) {
  useLang();
  const mower = MOWERS[key];
  const {views} = mower;
  const outline = useMemo(() => outlineOf(mower), [mower]);
  const {live, facts, battery} = known;
  // in a station that hides it from the front it's looked at from behind
  const start = (known.charger && views.docked ? views.docked : views).start;
  const [group, setGroup] = useState<Group['key'] | null>(null);
  const [choosing, setChoosing] = useState(false);
  const cellular = useHostOffers(RPC.hostCellularGet);
  const cell = cellText(useCellular(cellular));
  const calm = useMedia('(prefers-reduced-motion: reduce)');
  const {off} = picked3d(settings);
  const on = (key: ViewKey, warn?: boolean) => shown(off, key, warn);
  const blade = useRpm();
  const channel = !!useRpcMethods()?.has(RPC.liveSubscribe);
  const groups = useGroups(mower, known, blade, cell, useWheelSpeeds(channel));
  const open = live ? groups.find((g) => g.key === group) : undefined;
  // from below the maintenance of what's to see there, a group picked goes before it
  const [below, setBelow] = useState(false);
  const marks = open?.marks ?? (live && below ? partMarks(mower, parts) : []);

  const glow = glowOf(mower, known);
  const layer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grow = useGrow(layer, canvas, small, calm, onClose);
  const lines = useRef<SVGSVGElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const scale = useRef<SpeedHandle>(null);
  const level = useRef<LevelHandle>(null);
  // spin: let go with a swing it goes on turning (rad/s)
  const look = useRef<{at: Look; ride: {from: Look; to: Look; done: number} | null; spin: number; reach: Reach}>({at: start, ride: null, spin: 0, reach: {x: 0, y: 0}});
  const read = useLive(mower, known, blade.rpm, glow, open ? tintsFor(open.key, known.temps) : null, on('track'));
  const {state, redraw} = useStage(canvas, {
    mower,
    size: 'large',
    live: read,
    camera: (scene, dt) => {
      const l = look.current;
      if (l.ride) {
        l.ride.done = Math.min(1, l.ride.done + dt / RIDE);
        l.at = between(l.ride.from, l.ride.to, eased(l.ride.done));
        if (l.ride.done === 1) l.ride = null;
      }
      if (l.spin) ({look: l.at, spin: l.spin} = spun(l.at, l.spin, dt));
      l.reach = reachFor(l.reach, scene.dock, calm ? 1 : Math.min(1, dt * REACH_RATE));
      const under = l.at.pitch < BELOW;
      if (under !== below) setBelow(under);
      return grow.camera({...withStation(l.at, l.reach), grass: 1});
    },
    drawn: (project, speed, tilt) => {
      scale.current?.show(speed);
      level.current?.show(tilt, lastLive()?.accel ?? null);
      const box = canvas.current;
      const all = [...(labels.current?.children ?? [])] as HTMLElement[];
      if (!box || !marks.length || all.length !== marks.length) return;
      const spots = all.map((el, i) => ({at: project(marks[i].at), width: el.offsetWidth, height: el.offsetHeight}));
      const top = Math.min(...outline.map((p) => project(p)[1]));
      labelSpots(spots, box.clientWidth, box.clientHeight, top).forEach(([x, y], i) => {
        const {at, width, height} = spots[i];
        all[i].style.transform = `translate(${x}px, ${y}px)`;
        const line = lines.current?.children[i];
        if (line) connect(line, [x + width / 2, y < at[1] ? y + height : y], at);
      });
    },
  });
  const halt = () => {
    look.current.spin = 0;
  };
  const change = (to: Look) => {
    halt();
    look.current.at = to;
    look.current.ride = null;
    redraw();
  };
  const ride = (to: Look) => {
    if (calm) return change(to);
    halt();
    look.current.ride = {from: look.current.at, to, done: 0};
  };
  const fromBelow = () => {
    setGroup(null);
    ride(views.below);
  };
  usePinch(
    canvas,
    {
      down: halt,
      turn: (dx, dy) => change(turnedBy(look.current.at, dx, dy, LARGE_LIMITS)),
      zoom: (f) => change(zoomedBy(look.current.at, f, LARGE_LIMITS)),
      slide: (dx, dy) => change(slidBy(look.current.at, dx, dy, canvas.current?.clientHeight || 1)),
      done: (swing) => {
        look.current.spin = calm ? 0 : spinOf(swing, LARGE_LIMITS);
      },
      doubleTap: () => ride(start),
    },
    false,
  );

  const leave = () => {
    setChoosing(false);
    halt();
    grow.leave();
  };
  const root = useRef<HTMLDivElement>(null);
  useLayer(root, () => (choosing ? setChoosing(false) : ask ? ask.onCancel() : leave()));
  useEffect(() => {
    const el = root.current;
    // what has to stay in reach is drawn in it (blade off while mowing by hand)
    showWhole(el);
    return () => {
      hideWhole(el);
    };
  }, []);

  // the second tap of the one that opened the view, asked for the way home or called that off mustn't set the mower off
  // or reset an emergency stop
  const [justOpened, setJustOpened] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setJustOpened(false), TAP_LOCK_MS);
    return () => clearTimeout(t);
  }, []);
  const justAsked = useJustTurned(!!ask);
  const justUnasked = useJustTurned(!ask);
  const buttons = commands.map((c) => ({
    ...c,
    disabled: c.disabled || (justUnasked && setsOff(c.id)),
    onTap: () => (setsOff(c.id) && justOpened ? undefined : c.onTap()),
  }));

  const value = (text: string) => (live ? text : '–');
  const fact = (key: string) => facts.find((f) => f.key === key);
  const pill = (key: ViewKey, label: ReactNode, text: string | undefined, warn?: boolean) =>
    text !== undefined &&
    on(key, warn) && (
      <span key={key} className={warn && live ? styles.warn : undefined}>
        {label}
        <strong>{value(text)}</strong>
      </span>
    );
  const [gps, wifi, voltage] = [fact('gps'), fact('wifi'), fact('battery')];
  const turning = live && blade.fact && on('rpm', blade.fact.warn) ? blade.fact : null;
  const missing = state === 'unsupported' ? tr("This device can't show the 3D view.") : !live ? tr('No data from the mower right now') : state !== 'ready' ? tr('Loading view…') : null;
  const notes = [missing, said].filter((n) => n !== null);
  // where the reset says why it doesn't go from away
  const [whyNot, setWhyNot] = useState<HTMLElement | null>(null);
  const button = (label: string, icon: ReactNode, onClick: () => void, due = false) => (
    <button type="button" className={styles.round} aria-label={due ? `${label}, ${tr('Maintenance due')}` : label} title={label} data-due={due ? '' : undefined} onClick={onClick}>
      {icon}
    </button>
  );
  // (events still bubble up to the page through react)
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();

  return createPortal(
    <div ref={root} tabIndex={-1} className={styles.view} role="dialog" aria-modal="true" aria-label={tr('3D view')} data-no-swipe data-view3d={state} onPointerDown={keep} onTouchStart={keep}>
      <div ref={layer} className={styles.layer} data-glow={glow?.why}>
        <div className={styles.stage}>
          <canvas ref={canvas} aria-hidden />
          <div className={styles.over}>
            <svg ref={lines} className={styles.lines} aria-hidden>
              {marks.map((m) => (
                <g key={m.key} className={m.warn ? styles.warnLine : undefined}>
                  <path />
                  <circle r="3.2" />
                </g>
              ))}
            </svg>
            <div ref={labels}>
              {marks.map((m) => (
                <div key={m.key} className={m.warn ? `${styles.mark} ${styles.markWarn}` : styles.mark}>
                  <small>{m.label}</small>
                  {m.value}
                  {m.lines?.map((l) => (
                    <i key={l}>{l}</i>
                  ))}
                </div>
              ))}
            </div>
            <div className={styles.top}>
              <h2>{tr('3D view')}</h2>
              {button(tr('view: Show'), <SlidersIcon />, () => setChoosing(!choosing))}
              {button(tr('View from below'), <FromBelowIcon />, fromBelow, parts.some((p) => p.due))}
              {button(tr('Reset view'), <ResetViewIcon />, () => ride(start))}
              {button(tr('Close'), <CloseIcon />, leave)}
            </div>
            <div className={styles.pills}>
              {pill(
                'gps',
                <>
                  <i data-gps={live ? known.gps : 'none'} />
                  GPS
                </>,
                gps && mainOf(gps.value),
                gps?.warn,
              )}
              {pill('battery', tr('Battery'), `${battery}\u202f%`)}
              {turning ? pill('rpm', <BladeIcon size={15} />, turning.value, turning.warn) : pill('wifi', tr('Wi-Fi'), wifi && mainOf(wifi.value), wifi?.warn)}
              {pill('cell', tr('Mobile data'), cell)}
              {pill('voltage', tr('Voltage'), voltage?.value, voltage?.warn)}
            </div>
            {live && state === 'ready' && on('speed') && <SpeedScale ref={scale} />}
            {live && state === 'ready' && channel && on('tilt') && !stop && !notes.length && <Level ref={level} />}
            {(stop || notes.length > 0) && (
              <div className={stop ? `${styles.note} ${styles.stopped}` : styles.note} role="status" data-dark>
                {stop && (
                  <>
                    <strong className={styles.stopTitle}>{stop.title}</strong>
                    {stop.guide.refused && <strong>{stop.guide.refused}</strong>}
                    {stop.guide.steps.map((s) => (
                      <span key={s}>{s}</span>
                    ))}
                    <div ref={setWhyNot} />
                  </>
                )}
                {notes.map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className={styles.foot} data-dark>
          {ask ? (
            <Question ask={{...ask, disabled: ask.disabled || justAsked}} className={styles.ask} yesClass={styles.go} />
          ) : (
            <>
              {state !== 'unsupported' && (
                <div className={styles.groups} role="group" aria-label={tr('view: Show')}>
                  {groups.map((g) => (
                    <button key={g.key} type="button" aria-pressed={open?.key === g.key} disabled={!live || state !== 'ready'} onClick={() => setGroup(g.key === group ? null : g.key)}>
                      {g.label}
                    </button>
                  ))}
                </div>
              )}
              <div className={styles.buttonRow}>
                {stop ? (
                  <ResetEmergency
                    bladeStop={stop.bladeStop}
                    red={styles.reset}
                    plain={styles.resetLater}
                    disabled={stop.disabled || justOpened}
                    onReset={stop.onReset}
                    icon={20}
                    noteIn={whyNot}
                  />
                ) : announced ? (
                  <Announced slim />
                ) : (
                  <CommandButtons commands={buttons} slim />
                )}
              </div>
            </>
          )}
        </div>
        {choosing && <Choice settings={settings} without={[...(cellular ? [] : ['cell' as const]), ...(channel ? [] : ['tilt' as const])]} logo={!!mower.logo} onDone={() => setChoosing(false)} />}
      </div>
      <RemoteStop />
    </div>,
    document.body,
  );
}
