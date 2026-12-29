'use client';

import CameraView from '@/components/CameraView';
import {BladeOffIcon, CloseIcon, RotateIcon, SpeedIcon, WarningIcon} from '@/components/icons';
import DrivePad from '@/components/DrivePad';
import InfoTip from '@/components/InfoTip';
import Joystick from '@/components/Joystick';
import PressButton from '@/components/PressButton';
import RemoteStop from '@/components/RemoteStop';
import ResetEmergency from '@/components/ResetEmergency';
import MapView from '@/components/MapView';
import Segments, {type Segment} from '@/components/Segments';
import {afterBladeStop, useBladeStop} from '@/hooks/useBladeStop';
import {useDriveHints} from '@/hooks/useDriveHints';
import {chooseCamera, useCameras} from '@/hooks/useCameras';
import {useEmergencyReasons} from '@/hooks/useEmergencyReasons';
import {useRecentRuns} from '@/hooks/useRecentRuns';
import {emergencySince} from '@/lib/roslog';
import {useEmergencyReset, useJustReset, useJustStopped} from '@/hooks/useEmergencyReset';
import type {OverlayLine} from '@/hooks/useMapOverlay';
import {useMedia} from '@/hooks/useMedia';
import {useMowerActions} from '@/hooks/useMowerActions';
import {useMowerMap} from '@/hooks/useMowerMap';
import {datumFromParams, numParam, useMowerParams} from '@/hooks/useMowerParams';
import {useMowerPosition} from '@/hooks/useMowerPosition';
import {useSensorValue} from '@/hooks/useMowerSensors';
import {isLive, liveNow, useMowerState} from '@/hooks/useMowerState';
import {cameraParts} from '@/lib/camera';
import {emergencyText, explain, resetRefusedText, stopReleaseText} from '@/lib/events';
import {useMowbiteOs, useOsPlatform, useStopRelease} from '@/lib/mowerOs';
import {readStored, writeStored} from '@/lib/mowers';
import {fmt, tr} from '@/lib/i18n';
import {ACTION, PARAM} from '@/lib/openmower';
import {GPS_QUALITY_LABEL, gpsQuality, staleText} from '@/lib/status';
import {driveLimits, sendDrive, TURN_PER_SPEED} from '@/lib/teleop';
import {useCallback, useEffect, useRef, useState} from 'react';
import styles from './DriveView.module.css';

// the classes of the card and the bars for what a page puts in them (buttons, chips, lines)
export {styles as driveStyles};

// the sideways layout drawn turned, for a phone that doesn't turn the page itself (one choice for every page that drives)
const TURNED_KEY = 'recordTurned';
// sideways the map's zoom steps, times the span the page asks for
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];
// sideways the pads' size, the stack between them takes the rest
const PAD = 128;
// upright the mower that much of the map's width above its middle, in the part the pill and the stick leave free; on a
// narrow phone the stick is under the map, the mower a little under its middle, clear of what's said at the top
const SHIFT = 0.14;
const SHIFT_NARROW = -0.15;
const NARROW = '(max-width: 379px)';
// the map or a camera's picture under the stick (one choice for every page that offers it)
const VIEW_KEY = 'driveView';

type Draw = NonNullable<React.ComponentProps<typeof MapView>['draw']>;

export interface Driving {
  // the state the page drives in (recording mode unless it says otherwise)
  mode: string;
  // in that state, connected, no emergency and not right after its reset: only then the stick drives
  canDrive: boolean;
  // the mower's steps in m/s and the one picked (its place among them)
  speeds: number[];
  speed: number;
  setSpeed: (i: number) => void;
  // the stick, -1…1: x to the right, y forward. a pad moves one of them, the other pad keeps the other
  onStick: (x: number, y: number) => void;
  onPad: (axis: 'x' | 'y', v: number) => void;
  stop: () => void;
  // when the stick last sent something to drive (performance.now), 0 never
  movedAt: React.RefObject<number>;
  // held sideways on a phone (or turned): the remote control over the whole screen
  remote: boolean;
  turned: boolean;
  turnSideways: (on: boolean) => void;
}

// driving by hand with the stick: what it sends a tenth of a second at a time until it's let go, the speed steps, the
// sideways layout. show: the remote control only while the page drives. mode: the state it drives in. limit: the
// fastest the mower takes forward and back now (m/s), full stick is that much then
export function useDrive({
  show = true,
  onMove,
  mode = 'AREA_RECORDING',
  limit,
}: {show?: boolean; onMove?: () => void; mode?: string; limit?: () => {forward: number; reverse: number} | null} = {}): Driving {
  const link = useMowerState();
  const {state} = link;
  // no fresh state also stops it: the wifi can be gone a while before the connection counts as lost. right after an
  // emergency reset it waits a moment: the stick takes the reset button's place, a second tap there mustn't drive
  const justReset = useJustReset(!!state?.emergency);
  const canDrive = state?.current_state === mode && isLive(link) && !state?.emergency && !justReset;

  // held sideways on a phone: a pad for forward and back on the left and one for steering on the right. turned: the
  // same drawn a quarter turn for a phone whose page doesn't turn (a tablet held sideways is wide enough as it is)
  const sideways = useMedia('(orientation: landscape) and (max-height: 500px)');
  const portrait = useMedia('(orientation: portrait)');
  const [turnedOn, setTurnedOn] = useState(() => {
    try {
      return localStorage.getItem(TURNED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const turnSideways = (on: boolean) => {
    setTurnedOn(on);
    try {
      localStorage.setItem(TURNED_KEY, on ? '1' : '0');
    } catch {}
  };
  const turned = turnedOn && !sideways && portrait;
  const remote = show && (sideways || turned);

  // the mower's steps, the one picked kept by its place: a mower known later drives at its own value there
  const {speeds, turn} = driveLimits(useOsPlatform());
  const [speed, setSpeed] = useState(1);
  const speedRef = useRef({v: speeds[1], turn});
  useEffect(() => {
    speedRef.current = {v: speeds[speed], turn};
  });
  const moveRef = useRef(onMove);
  const limitRef = useRef(limit);
  useEffect(() => {
    moveRef.current = onMove;
    limitRef.current = limit;
  });
  const movedAt = useRef(0);
  const stick = useRef({x: 0, y: 0});
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stick.current = {x: 0, y: 0};
    sendDrive(0, 0);
  };
  const send = () => {
    // (the state's age checked as each one goes out, the page's mark comes late)
    if (!liveNow()) return stop();
    const {x, y} = stick.current;
    // gentle near the middle, full speed only at the edge
    const curve = (v: number) => Math.sign(v) * Math.abs(v) ** 1.6;
    // (within the limit the step goes as far as it, the turn follows the speed that's left)
    const lim = limitRef.current?.();
    const {v: step, turn} = speedRef.current;
    const v = lim ? Math.min(step, y < 0 ? lim.reverse : lim.forward) : step;
    movedAt.current = performance.now();
    sendDrive(curve(y) * v, -curve(x) * Math.min(v * TURN_PER_SPEED, turn));
  };
  const onStick = (x: number, y: number) => {
    stick.current = {x, y};
    moveRef.current?.();
    if (x === 0 && y === 0) return stop();
    if (!timer.current) {
      send();
      timer.current = setInterval(send, 100);
    }
  };
  const onPad = (axis: 'x' | 'y', v: number) => onStick(axis === 'x' ? v : stick.current.x, axis === 'y' ? v : stick.current.y);
  // emergency, a lost connection or the mode ending stop it as well. so does a switch between upright, sideways and
  // turned: the stick or pad under the finger is gone then without having been let go
  useEffect(() => {
    if (!timer.current) return;
    clearInterval(timer.current);
    timer.current = null;
    stick.current = {x: 0, y: 0};
    sendDrive(0, 0);
  }, [canDrive, remote, turned]);
  // leaving the page, putting the phone away or the window losing focus (a menu over it) stops the mower
  useEffect(() => {
    const away = (e: Event) => {
      if ((e.type === 'visibilitychange' && !document.hidden) || !timer.current) return;
      clearInterval(timer.current);
      timer.current = null;
      stick.current = {x: 0, y: 0};
      sendDrive(0, 0);
    };
    document.addEventListener('visibilitychange', away);
    window.addEventListener('blur', away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('blur', away);
      if (timer.current) {
        clearInterval(timer.current);
        sendDrive(0, 0);
      }
    };
  }, []);
  return {mode, canDrive, speeds, speed, setSpeed, onStick, onPad, stop, movedAt, remote, turned, turnSideways};
}

// how long the camera's picture has stood still in whole seconds, from 1 on (null under that and before its first
// picture): onPicture is told each new one, counted only while on
function usePictureStill(on: boolean): {still: number | null; onPicture: (at: number) => void} {
  const last = useRef<number | null>(null);
  const [still, setStill] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    last.current = null;
    const t = setInterval(() => {
      const n = last.current === null ? 0 : Math.floor((performance.now() - last.current) / 1000);
      setStill(n >= 1 ? n : null);
    }, 250);
    return () => {
      clearInterval(t);
      setStill(null);
    };
  }, [on]);
  const onPicture = useCallback((at: number) => void (last.current = at), []);
  return {still, onPicture};
}

// how far the part being driven got, big under what to do now: green, filling up, ✓ once there
function Meter({share, label}: {share: number; label: string}) {
  const full = share >= 1;
  return (
    <span className={[styles.meter, full ? styles.meterFull : ''].join(' ')}>
      <span className={styles.meterTrack}>
        <span className={styles.meterFill} style={{width: `${Math.round(Math.min(1, share) * 100)}%`}} />
      </span>
      <b>
        {full ? '✓ ' : ''}
        {label}
      </b>
    </span>
  );
}

// driving by hand on a page (recording, the calibration, mowing by hand): upright the map following the mower with what to do now at the
// top and the stick on it, under it the page's card; sideways the remote control over the whole screen. what to do now
// shows only for a moment (useDriveHints), what holds stays while it holds
export default function DriveView({
  drive,
  say,
  step,
  keep,
  tips,
  redo,
  missed,
  bar,
  ok,
  status,
  live: recording,
  span,
  draw,
  overlay,
  gpsHint,
  line,
  children,
  foot,
  note,
  warn,
  close,
  bottom,
  blade,
  bladeOff,
  remoteRef,
  camera,
  tone,
  stopButton,
  away,
  offlineNote,
}: {
  drive: Driving;
  // what to do now: on the map at the top, sideways at the top in the middle, from opening and each new step until the
  // stick moves (a tap on the pill shows it again). keep: it holds now and stays. tips: amber lines that go with it. redo:
  // it says what to do better, it stays until the next tap or move
  say: React.ReactNode;
  step: string;
  keep?: boolean;
  tips?: React.ReactNode;
  redo?: boolean;
  // under it while they hold: lines in amber (the driveStyles.missed class), the bar while something is counted. ok: green
  // for a moment once it's right (with keep while it holds)
  missed?: React.ReactNode;
  bar?: {share: number; label: string} | null;
  ok?: boolean;
  // sideways the step in the green pill, its dot blinking while something is recorded
  status: string;
  live?: boolean;
  // how many metres the map shows across around the mower, what's drawn on it, the recorder's lines
  span: number;
  draw?: Draw;
  overlay?: OverlayLine[];
  // upright: said after the gps without an rtk fix, the other end of the gps line, the card, after the sideways button
  gpsHint?: string;
  line?: React.ReactNode;
  children?: React.ReactNode;
  foot?: React.ReactNode;
  // sideways: in place of what to do now while it holds, an answer to a button in the middle (until the next tap or move),
  // the cross at the top right, the bar at the bottom
  note?: React.ReactNode;
  warn?: React.ReactNode;
  close?: {label: string; asking?: boolean; onClick: () => void};
  bottom?: React.ReactNode;
  // about the blade: while it turns its (i) at the end of what to do now; in an emergency stop that came with it a
  // sentence in its box in place of how to reset it and go on (without one there, the plain sentence)
  blade?: {info: React.ReactNode; stop: React.ReactNode};
  // sideways the blade's off at the top left: always there, the same place and size whatever it says, and it always
  // switches off. the step's pill goes next to it, on a narrow screen under it
  bladeOff?: {turning: boolean; disabled: boolean; onClick: () => void};
  // the sideways layout, for dialogs to show over it turned with it
  remoteRef?: (el: HTMLDivElement | null) => void;
  // a camera's picture can take the map's place, on a mower with cameras. watched: how long it stood still is said over it
  camera?: boolean | 'watched';
  // hand: the blade turns (or may) while mowing by hand: the pill and the dot in its red. stop: the pill names an
  // emergency stop, in the stop's red
  tone?: 'hand' | 'stop';
  // sideways too the stop button, in the remote control under its right pad (mowing by hand: the blade goes on turning
  // once the stick is let go)
  stopButton?: boolean;
  // upright in place of the stick while the mower isn't in the page's mode (recording mode: how to start it again)
  away?: React.ReactNode;
  // without the connection, in place of that the mower stops by itself
  offlineNote?: string | null;
}) {
  const link = useMowerState();
  const {state} = link;
  const live = isLive(link);
  const {hasAction, publishAction} = useMowerActions();
  const map = useMowerMap();
  const params = useMowerParams();
  const position = useMowerPosition() ?? state?.pose;
  const recent = useRecentRuns(state?.current_state);
  const why = useEmergencyReasons(!!state?.emergency, emergencySince(recent?.today));
  const {refused, reset} = useEmergencyReset(!!state?.emergency);
  const stopRelease = useStopRelease();
  const justReset = useJustReset(!!state?.emergency);
  const justStopped = useJustStopped(!!state?.emergency);
  const bladeStop = useBladeStop();
  const stopNote = blade?.stop ?? (bladeStop && afterBladeStop(bladeStop));
  const [zoom, setZoom] = useState(2);
  const narrow = useMedia(NARROW);
  const cams = useCameras();
  const [view, setView] = useState(() => readStored<string>(VIEW_KEY) ?? 'map');
  const cameras = camera && cams.on && cams.list?.length ? cams.list : null;
  const onCamera = !!cameras && view === 'camera';
  // the map first ('' for it), then each camera
  const views: Segment<string>[] | null = cameras && [{key: '', text: tr('Map')}, ...cameraParts(cameras)];
  const viewAt = onCamera ? (cams.camera?.id ?? '') : '';
  const show = (id: string) => {
    const v = id ? 'camera' : 'map';
    if (id) chooseCamera(id);
    setView(v);
    writeStored(VIEW_KEY, v);
  };
  // the picture standing still: said with the way to the map, the picture dimmed. nothing else happens by it
  const {still, onPicture} = usePictureStill(camera === 'watched' && onCamera);
  const stillNote = still !== null && (
    <div className={styles.still} role="status">
      <span>{tr('Picture frozen for {n} s', {n: still})}</span>
      <button onClick={() => show('')}>{tr('To the map')}</button>
    </div>
  );
  const watch = camera === 'watched' ? onPicture : undefined;

  // the gps's own accuracy (OpenMower's idle leaves the gps out of its position)
  const gpsAcc = useSensorValue('om_gps_accuracy', (v) => (v !== undefined && Number.isFinite(parseFloat(v)) ? parseFloat(v) : null));
  const acc = gpsAcc ?? state?.pose.pos_accuracy;
  const os = useMowbiteOs();
  const gpsQ = gpsQuality(acc, numParam(params, PARAM.maxPositionAccuracy, os));
  const gpsText = `GPS · ${gpsQ === 'none' ? tr('no fix') : `${fmt(acc! * 100, 1)} cm · ${tr(GPS_QUALITY_LABEL[gpsQ])}`}`;
  // without the connection the last values aren't the gps now: since when instead
  const gpsLine = !live ? (link.resuming ? tr('connecting…') : staleText(link, os)) : gpsQ === 'fix' || !gpsHint ? gpsText : `${gpsText}. ${gpsHint}`;
  // the emergency stop is reset right here, driving goes on where it stopped. held back for a moment, it's where the stick was
  const reason = why ? emergencyText(why) : '';
  const alarm = (
    <>
      <div className={styles.alarmText}>
        <strong>{reason ? tr('Emergency stop: {reason}', {reason}) : tr('Emergency stop')}</strong>
        {(refused || !stopNote) && (
          <span>
            {refused ? `${resetRefusedText(refused)}. ${explain(refused)}` : tr('Free the mower, then reset the emergency stop so it can drive again.')}
            {stopRelease && !stopNote && ` ${stopReleaseText(stopRelease)}`}
          </span>
        )}
        {stopNote && (
          <p className={styles.alarmBlade} data-blade-note>
            {stopNote}
          </p>
        )}
      </div>
      <ResetEmergency bladeStop={bladeStop} plain={styles.resetLater} disabled={!live || justStopped} onReset={reset} icon={18} />
    </>
  );
  // the sideways layout: the page's ref and the (i)'s place
  const remoteEl = useRef<HTMLDivElement | null>(null);
  const setRemote = useCallback(
    (el: HTMLDivElement | null) => {
      remoteEl.current = el;
      remoteRef?.(el);
    },
    [remoteRef],
  );
  const hints = useDriveHints({step, ok: !!ok, answer: warn ? (typeof warn === 'string' ? warn : 'warn') : null, redo: !!redo});
  const saying = keep || hints.say || hints.redo || (!!ok && hints.ok);
  const green = !!ok && (keep || hints.ok);
  const bladeInfo = blade?.info && (
    <InfoTip className={styles.bladeInfo} within={remoteEl} onOpen={hints.hold}>
      {blade.info}
    </InfoTip>
  );
  // shown: what of it shows now. a box with nothing left fades out with what it said and keeps its room
  const shown = !!((saying && (say || bladeInfo || tips)) || missed || bar);
  const off = shown && !saying ? styles.off : undefined;
  const words = (say || bladeInfo) && (
    <span className={off} data-hint data-blade-note={bladeInfo ? '' : undefined}>
      {say}
      {bladeInfo && <> {bladeInfo}</>}
    </span>
  );
  const tipLines = tips && <span className={[styles.tips, off].join(' ')}>{tips}</span>;
  const hasBox = !!(say || bladeInfo || tips || missed || bar);
  // the stick or a pad moved: the hint and an answer go
  const moved = (v: number) => v !== 0 && drive.canDrive && hints.moved();
  // the step at the top left, a tap shows the hint again
  // (next to the blade's off its room can be short: of a step with a length after it only the length shows there)
  const cut = status.lastIndexOf(' · ') + 3;
  const toneStyle = tone === 'hand' ? styles.hand : tone === 'stop' ? styles.stopped : '';
  const pill = (className: string, short = false) => (
    <button className={className} aria-label={`${status} · ${tr('Show the hint')}`} onClick={hints.show}>
      <i />
      {short ? (
        <span className={styles.stepWords}>
          {cut > 2 && <span className={styles.stepName}>{status.slice(0, cut)}</span>}
          <span>{cut > 2 ? status.slice(cut) : status}</span>
        </span>
      ) : (
        status
      )}
    </button>
  );
  const offWords = [tr('Blade running · Off'), tr('Blade off')];
  const offline = offlineNote ?? tr('No connection to the mower, it stops by itself. Once the connection is back, let go and press again to drive.');
  // with the emergency stop's box, over it: why its buttons are grey
  const offlineStop = !live && tr("No connection to the mower, the buttons work again once it's back.");
  const speeds = drive.speeds.map((v, i) => ({key: i, text: fmt(v, 2)}));

  if (drive.remote)
    return (
      <div
        ref={setRemote}
        className={[
          styles.remote,
          drive.turned ? styles.turned : '',
          state?.emergency ? styles.stopped : '',
          bladeOff ? styles.withBladeOff : '',
        ].join(' ')}
        style={{'--pad-size': `${PAD}px`} as React.CSSProperties}
        data-no-swipe
      >
        <div className={[styles.remoteMap, still !== null ? styles.pictureStill : ''].join(' ')}>
          {onCamera ? (
            <CameraView plain fill onPicture={watch} />
          ) : map && (
            <MapView
              map={map}
              mower={position ?? undefined}
              emergency={!!state?.emergency}
              follow
              followSpanMeters={span * ZOOMS[zoom]}
              overlay={overlay}
              datum={datumFromParams(params)}
              draw={draw}
              mapStyle="plain"
              bare
            />
          )}
        </div>
        <div className={styles.topBar}>
          {bladeOff && (
            <PressButton
              className={[styles.bladeOff, bladeOff.turning ? styles.bladeTurning : ''].join(' ')}
              aria-label={tr('Turn the blade off')}
              disabled={bladeOff.disabled}
              onPress={bladeOff.onClick}
              now
            >
              <BladeOffIcon size={18} />
              <span className={styles.bladeOffWords}>
                {offWords.map((words, i) => (
                  <span key={words} className={i === (bladeOff.turning ? 0 : 1) ? undefined : styles.unseen} aria-hidden>
                    {words}
                  </span>
                ))}
              </span>
            </PressButton>
          )}
          {pill(
            [styles.status, recording ? styles.live : '', toneStyle, bladeOff ? styles.stepPill : ''].join(' '),
            !!bladeOff,
          )}
          {live && gpsQ !== 'fix' && (
            <span className={styles.gpsWarn}>
              {bladeOff && <WarningIcon size={16} />}
              <span>{gpsText}</span>
            </span>
          )}
          <span className={styles.grow} />
          {/* (the zoom before the view: it goes with a camera, the view's buttons then stay where they were tapped) */}
          {!onCamera && (
            <div className={styles.chips}>
              <button aria-label={tr('Zoom out')} disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}>
                −
              </button>
              <button aria-label={tr('Zoom in')} disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
                +
              </button>
            </div>
          )}
          {views && (
            <div className={styles.chips} role="group" aria-label={tr('View')}>
              {views.map((v) => (
                <button
                  key={v.key}
                  className={v.key === viewAt ? styles.on : undefined}
                  aria-pressed={v.key === viewAt}
                  aria-label={v.name}
                  onClick={() => show(v.key)}
                >
                  {v.text}
                </button>
              ))}
            </div>
          )}
          <div className={styles.chips} title={tr('Speed m/s')}>
            <SpeedIcon size={16} />
            {speeds.map((s) => (
              <button
                key={s.key}
                className={s.key === drive.speed ? styles.on : undefined}
                aria-pressed={s.key === drive.speed}
                onClick={() => drive.setSpeed(s.key)}
              >
                {s.text}
              </button>
            ))}
          </div>
          {drive.turned && (
            <button className={styles.square} aria-label={tr('Portrait')} title={tr('Portrait')} onClick={() => drive.turnSideways(false)}>
              <RotateIcon size={20} />
            </button>
          )}
          {close && (
            <PressButton className={[styles.square, close.asking ? styles.squareAsk : ''].join(' ')} aria-label={close.label} title={close.label} onPress={close.onClick}>
              <CloseIcon size={20} />
            </PressButton>
          )}
        </div>
        {/* the emergency stop's box takes the room of the step while it's there */}
        {!state?.emergency && (stillNote || note || hasBox) && (
          <div
            className={[
              styles.remoteNote,
              bar && !note ? styles.noteWide : '',
              green && !note ? styles.noteOk : '',
              stillNote || note || shown ? '' : styles.gone,
            ].join(' ')}
            data-hint-box
          >
            {stillNote}
            {note ?? (
              <>
                {words}
                {tipLines}
                {missed}
              </>
            )}
            {!note && bar && <Meter {...bar} />}
          </div>
        )}
        <div className={[styles.pad, styles.padLeft].join(' ')}>
          <DrivePad
            axis="y"
            size={PAD}
            turned={drive.turned}
            disabled={!drive.canDrive}
            onMove={(v) => {
              moved(v);
              if (drive.canDrive) drive.onPad('y', v);
            }}
          />
        </div>
        <div className={[styles.pad, styles.padRight].join(' ')}>
          <DrivePad
            axis="x"
            size={PAD}
            turned={drive.turned}
            disabled={!drive.canDrive}
            onMove={(v) => {
              moved(v);
              if (drive.canDrive) drive.onPad('x', v);
            }}
          />
        </div>
        {/* one stack from the bottom up, between the pads: what comes goes on top, the buttons stay where they are */}
        <div className={styles.bottomBar}>
          <div className={styles.notes}>
            {state?.emergency ? (
              <>
                {offlineStop && <p className={styles.remoteWarn}>{offlineStop}</p>}
                <div className={styles.remoteWarn}>{alarm}</div>
              </>
            ) : !live ? (
              <p className={styles.remoteWarn}>{offline}</p>
            ) : (
              warn && hints.answer && <p className={styles.remoteWarn}>{warn}</p>
            )}
          </div>
          {bottom}
        </div>
        {stopButton && <RemoteStop sideways />}
      </div>
    );

  return (
    <div className={styles.drive}>
      <section
        className={[styles.map, onCamera || narrow ? styles.onCamera : '', narrow && !onCamera ? styles.narrow : '', still !== null ? styles.pictureStill : ''].join(' ')}
      >
        {onCamera ? (
          <CameraView plain onPicture={watch} />
        ) : map && (
          <MapView
            map={map}
            mower={position ?? undefined}
            emergency={!!state?.emergency}
            follow
            followSpanMeters={span}
            followShift={narrow ? SHIFT_NARROW : SHIFT}
            zoomable
            boxed
            overlay={overlay}
            datum={datumFromParams(params)}
            draw={draw}
            mapStyle="plain"
          />
        )}
        <div className={styles.head}>
          {pill([styles.status, styles.pill, recording ? styles.live : '', toneStyle].join(' '))}
          {stillNote}
          {/* the emergency stop's box takes the room of the step while it's there, as sideways */}
          {!state?.emergency && hasBox && (
            <div className={[styles.say, green ? styles.sayDone : '', bar ? styles.sayWide : '', shown ? '' : styles.gone].join(' ')} data-hint-box>
              <div className={styles.sayBody}>
                {words}
                {tipLines}
                {missed}
                {bar && <Meter {...bar} />}
              </div>
            </div>
          )}
        </div>
        {/* on a phone held upright: the two pads held sideways drive straighter than the stick, a tap turns it there */}
        {drive.canDrive && (
          <button className={[styles.sidewaysHint, hints.say ? '' : styles.gone].join(' ')} onClick={() => drive.turnSideways(true)}>
            <RotateIcon size={16} />
            {tr('Landscape recommended')}
          </button>
        )}
        <div className={styles.stick}>
          {state?.emergency ? (
            <>
              {offlineStop && <p className={styles.alarm}>{offlineStop}</p>}
              <div className={styles.alarm}>{alarm}</div>
            </>
          ) : !live ? (
            <p className={styles.alarm}>{offline}</p>
          ) : state?.current_state !== drive.mode ? (
            // (left elsewhere meanwhile: driving by hand needs it again. held back right after an emergency reset like
            // the stick, it's where the reset button was)
            (away ?? (
              <div className={styles.alarm}>
                <span>{tr('The mower is not in recording mode, the joystick does nothing.')}</span>
                <button disabled={!hasAction(ACTION.startRecording) || justReset} onClick={() => publishAction(ACTION.startRecording)}>
                  {tr('Start recording mode')}
                </button>
              </div>
            ))
          ) : (
            <Joystick
              size={140}
              disabled={!drive.canDrive}
              onMove={(x, y) => {
                moved(x || y);
                if (drive.canDrive) drive.onStick(x, y);
              }}
            />
          )}
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.line}>
          <span className={live && gpsQ === 'fix' ? undefined : styles.warn}>{gpsLine}</span>
          {line}
        </div>
        {views && (
          <div className={styles.pick}>
            <span className={styles.dim}>{tr('View')}</span>
            <Segments label={tr('View')} options={views} value={viewAt} onPick={show} />
          </div>
        )}
        {children}
        <div className={styles.pick}>
          <span className={styles.dim}>{tr('Speed m/s')}</span>
          <Segments label={tr('Speed m/s')} options={speeds} value={drive.speed} onPick={drive.setSpeed} />
        </div>
        <div className={styles.phoneOnly}>
          <button onClick={() => drive.turnSideways(true)}>
            <RotateIcon size={18} />
            {tr('Landscape')}
          </button>
          <p className={styles.dim}>{tr('Two pads like a remote-controlled car. Turning the phone switches the view by itself.')}</p>
        </div>
        {foot}
      </section>
    </div>
  );
}
