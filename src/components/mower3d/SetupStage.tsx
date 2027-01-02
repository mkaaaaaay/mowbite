import type {LoadedModels} from '@/lib/mower3d/models';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import {penOn} from '@/lib/mower3d/play';
import {playAntenna, type AntennaShown} from '@/lib/mower3d/playAntenna';
import {playBoard, playHardware, type BoardShown, type HardwareShown} from '@/lib/mower3d/playBoard';
import {playBlade} from '@/lib/mower3d/playBlade';
import {playBody, type BodyShown} from '@/lib/mower3d/playBody';
import {playChain} from '@/lib/mower3d/playChain';
import {playDisc, type DiscShown} from '@/lib/mower3d/playDisc';
import {playDriving, type DrivingShown} from '@/lib/mower3d/playDriving';
import {playFirmware, type FirmwareShown} from '@/lib/mower3d/playFirmware';
import {playGarden, type GardenShown} from '@/lib/mower3d/playGarden';
import {playGround} from '@/lib/mower3d/playGround';
import {playLatch, playLink, playMeasured} from '@/lib/mower3d/playMeasure';
import {playPlatform, type PlatformShown} from '@/lib/mower3d/playPlatform';
import {playCorrection, playFix, type CorrectionShown, type FixShown} from '@/lib/mower3d/playSky';
import {playRelease, type ReleaseShown} from '@/lib/mower3d/playRelease';
import {playStopMoving, playWheels} from '@/lib/mower3d/playWheels';
import {playUpdates, type UpdatesShown} from '@/lib/mower3d/playUpdates';
import {playWheelSet, type WheelSetShown} from '@/lib/mower3d/playWheelSet';
import type {Work} from '@/lib/mower3d/propped';
import {focalOf} from '@/lib/mower3d/renderer';
import {between, swung, type Moment, type Shot, type StageMower, type StagePlay} from '@/lib/mower3d/stage';
import {createStageRenderer, type StageQuality} from '@/lib/mower3d/stageRenderer';
import {useCallback, useEffect, useEffectEvent, useRef, useState} from 'react';
import styles from './SetupStage.module.css';
import {useLoaded} from './useLoaded';
import {gauge, usePictures, type Pictures} from './usePictures';
import {loadOf} from './useStage';

interface Shown {
  disc: DiscShown;
  wheel_set: WheelSetShown;
  antenna: AntennaShown;
  body: BodyShown;
  platform: PlatformShown;
  hardware: HardwareShown;
  board: BoardShown;
  correction: CorrectionShown;
  fix: FixShown;
  firmware: FirmwareShown;
  wheels: Work;
  stop_moving: Work;
  no_command: Work;
  silence: Work;
  driver_end: Work;
  setpoint: Work;
  link: Work;
  latch: Work;
  // (passed: what every measurement of passed)
  measured: ReleaseShown;
  blade: Work;
  ground: Work;
  release: ReleaseShown;
  updates: UpdatesShown;
  driving: DrivingShown;
  garden: GardenShown;
}
type Kind = keyof Shown;
// What a step shows. mower: the one it's shown on, null for none, undefined until it's known. saved: the mower has it
export type StageScene = {[K in Kind]: {kind: K; mower: MowerKey | null | undefined; shown: Shown[K]; saved: boolean}}[Kind];

// the reflection goes first where it's too much for the device, then the dust and the sharpness
const STEPS: StageQuality[] = [
  {sharpness: 2, mirror: true, dust: true},
  {sharpness: 2, mirror: false, dust: true},
  {sharpness: 1.5, mirror: false, dust: false},
];
// (past the last one it's drawn no more)
let reached = 0;
const noModels = async () => ({});
// from one step to the next (s)
const OVER = 1.3;

const ON_ONE = {
  antenna: playAntenna,
  hardware: playHardware,
  board: playBoard,
  correction: playCorrection,
  fix: playFix,
  firmware: playFirmware,
  wheels: playWheels,
  stop_moving: playStopMoving,
  no_command: (on: StageMower) => playChain(on, 'no_command'),
  silence: (on: StageMower) => playChain(on, 'silence'),
  driver_end: (on: StageMower) => playChain(on, 'driver_end'),
  setpoint: (on: StageMower) => playChain(on, 'setpoint'),
  link: playLink,
  latch: playLatch,
  measured: playMeasured,
  blade: playBlade,
  ground: playGround,
  release: playRelease,
  updates: playUpdates,
  driving: playDriving,
  garden: playGarden,
  wheel_set: playWheelSet,
};
function playOf({kind, mower, shown}: StageScene, models: LoadedModels): StagePlay<Shown[Kind]> {
  const on = mower ? {mower: MOWERS[mower], models} : null;
  if (kind === 'body') return playBody(on);
  if (kind === 'platform') return playPlatform(on, mower ?? null);
  return kind === 'disc' ? playDisc(on!, shown) : ON_ONE[kind](on!);
}

// The dark stage of the setup and of the firmware's update: it stays while the steps on it change. onCant: the device can't draw it
export default function SetupStage({scene, onCant}: {scene: StageScene; onCant: () => void}) {
  const {kind, mower, saved} = scene;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  // (the small one has too little of its underside and of what's picked up close)
  const models = useLoaded<LoadedModels | object>(mower ? loadOf(MOWERS[mower], kind === 'disc' || kind === 'wheel_set' ? 'large' : 'small') : noModels);
  const [begun, setBegun] = useState(false);
  if (models && !begun) setBegun(true);
  const latest = useRef({scene, models});
  useEffect(() => {
    latest.current = {scene, models};
  });

  const begin = useCallback((el: HTMLCanvasElement, calm: boolean): Pictures | null => {
    if (reached >= STEPS.length) return null;
    const r = createStageRenderer(el);
    if (!r) return null;
    const font = getComputedStyle(el).fontFamily;
    const can = gauge(STEPS.length, Math.max(0, reached - 1), (step) => (reached = step));
    const moment: Moment = {time: 0, stood: 0, saved: null, dt: 0, calm};
    // what's on it, its last picture and the last one of the step before
    let on: {scene: StageScene; of: string; play: StagePlay<Shown[Kind]>} | null = null;
    let [last, before]: (Shot | null)[] = [null, null];
    return {
      draw(_now, took) {
        const {scene, models} = latest.current;
        if (!calm && !can.took(took)) {
          reached = STEPS.length;
          return false;
        }
        // what was there stays until the models of the next one are, and until it's gone itself where it goes first
        const of = `${scene.kind} ${scene.mower}`;
        const goes = !calm && on?.scene.kind === scene.kind && on.play.gone?.() === false;
        if (on && (on.of === of || goes)) on.scene = scene;
        else if (models) {
          const play = playOf(scene, models as LoadedModels);
          r.load(scene.mower ? (models as LoadedModels) : null, play.shapes, play.without);
          on = {scene, of, play};
          [before, moment.time, moment.saved] = [last, 0, scene.saved ? Infinity : null];
        }
        if (!on) return;
        const {play} = on;
        const {shown, saved} = on.scene;
        moment.dt = Math.min(0.1, took / 1000);
        moment.time += moment.dt;
        moment.stood += moment.dt;
        moment.saved = saved ? (moment.saved ?? -moment.dt) + moment.dt : null;
        last = play.shoot(shown, moment);
        if (before && !calm && moment.time < OVER) last = between(before, last, swung(0, OVER, moment.time));
        const {picture, view, beams} = last;
        const near = play.aspect ? Math.max(1, focalOf(el.clientWidth / el.clientHeight) / focalOf(play.aspect)) : 1;
        r.draw(picture, {...view, distance: view.distance * near}, STEPS[can.step()], calm ? 0 : moment.stood);
        root.current?.style.setProperty('--beams', beams.toFixed(2));
        const pen = over.current && penOn(over.current, font);
        if (pen) play.over(pen, r.project, shown, moment);
      },
      free: r.free,
    };
  }, []);
  const {state} = usePictures(canvas, begun ? begin : null);

  const cant = useEffectEvent(onCant);
  useEffect(() => {
    if (state === 'unsupported') cant();
  }, [state]);
  return (
    <div ref={root} className={styles.stage} data-model3d={state} data-scene={kind} data-saved={saved || undefined} aria-hidden>
      <i className={styles.beams} />
      <canvas ref={canvas} />
      <canvas ref={over} />
    </div>
  );
}
