'use client';

// (the fields of the dimensions look like on the settings page)
import settings from '@/app/settings/page.module.css';
import {DISC_NAMES, discCm} from '@/components/BladeDisc';
import {geometryError, MowerBodySettings} from '@/components/MowerBodySettings';
import {WHEEL_SETS, WheelPicture} from '@/components/WheelSet';
import {useGeometrySave} from '@/hooks/useGeometry';
import {useMower3d} from '@/hooks/useMower3d';
import {cmMetres, cmText, tr} from '@/lib/i18n';
import type {WheelSetId} from '@/lib/mower3d/models';
import {mowerOfModel, type MowerKey} from '@/lib/mower3d/pick';
import type {BodyShown} from '@/lib/mower3d/playBody';
import {MOWERS} from '@/lib/mower3d/mowers';
import {bladeSizes, discOf, num, wheelSets, type BladeSize, type Geometry} from '@/lib/mowerBody';
import {isDone, type SetupStep} from '@/lib/setup';
import {settingsStore} from '@/lib/settings';
import {useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {RobotTop} from './RobotTop';
import step from './SetupStep.module.css';
import {OnStage, useCanStage, useOnStage, useStageMower} from './StepStage';
import styles from './StepSizes.module.css';

interface Props {
  geo: Geometry | null;
  onGeo: (g: Geometry) => void;
  // passed: only a change is left to save
  done: boolean;
  busy: boolean;
  // where its button goes, among the step's
  slot: HTMLElement | null;
}

export const ANTENNA_STEP = 'antenna';
// the steps of the sizes that are done right in them, null for any other. passed: just now, while it was seen
type SizesKind = 'disc' | 'wheels' | 'antenna' | 'body';
export function sizesKind(s: SetupStep, geo: Geometry | null, passed: boolean): SizesKind | null {
  if (s.open === 'wheel_set') return wheelSets(geo).length ? 'wheels' : null;
  if (s.check !== 'geometry') return null;
  if (s.id === 'disc' && bladeSizes(geo).length) return 'disc';
  if (s.id === ANTENNA_STEP) return 'antenna';
  // (the body only until it's right, later in the settings)
  return isDone(s.state) && !passed ? null : 'body';
}

function SaveButton({slot, done, off, onSave}: {slot: HTMLElement | null; done: boolean; off: boolean; onSave: () => void}) {
  if (!slot) return null;
  return createPortal(
    <button type="button" className={step.button} data-primary={!done || undefined} disabled={off} onClick={onSave}>
      {tr(done ? 'Save' : 'Continue')}
    </button>,
    slot,
  );
}

const Failed = ({error}: {error: unknown}) =>
  error ? (
    <p className={step.note} data-tone="bad" role="alert">
      {geometryError(error)}
    </p>
  ) : null;

// which blade disc is on: none picked until the user says it
function Disc({geo, onGeo, done, busy, slot}: Props) {
  const {busy: saving, error, saved, save} = useGeometrySave(geo, onGeo);
  const mower = useStageMower((m) => !!m.discs);
  const [picked, setPicked] = useState<BladeSize['id'] | null>(null);
  const discs = bladeSizes(geo);
  const mounted = discOf(geo)?.id;
  const shown = picked ?? (done ? mounted : undefined);
  const disc = discs.find((b) => b.id === shown);
  const [ahead, offset] = [num(geo, 'blade_ahead') ?? 0, num(geo, 'blade_offset') ?? 0];
  useOnStage(mower === null ? null : {kind: 'disc', mower, shown: {discs, picked: disc?.id ?? null}, saved: !!disc && saved?.mower_width === disc.value});
  return (
    <>
      <div className={styles.discs} role="radiogroup" aria-label={tr('Blade disc')}>
        {discs.map((b) => (
          <button key={b.id} type="button" role="radio" aria-checked={b.id === shown} className={styles.disc} onClick={() => setPicked(b.id)}>
            {mower === null && <RobotTop sizes={geo} over={() => <circle className={styles.blade} cx={-offset} cy={-ahead} r={b.value / 2} />} />}
            <b>{tr(DISC_NAMES[b.id])}</b>
            <span>{discCm(b)}</span>
          </button>
        ))}
      </div>
      <Failed error={error} />
      {(!done || shown !== mounted) && <SaveButton slot={slot} done={done} off={busy || saving || !disc} onSave={() => void save({mower_width: disc!.value})} />}
    </>
  );
}

// which wheels are on, the same way
function WheelSet({geo, onGeo, done, busy, slot}: Props) {
  const {busy: saving, error, saved, saveWheels} = useGeometrySave(geo, onGeo);
  const mower = useStageMower((m) => !!m.wheelSets);
  const [picked, setPicked] = useState<WheelSetId | null>(null);
  const mounted = geo?.wheel_set ?? null;
  const shown = picked ?? mounted;
  useOnStage(mower === null ? null : {kind: 'wheel_set', mower: mower && MOWERS[mower].wheelSets, shown: {picked: shown}, saved: !!shown && saved?.wheel_set === shown});
  return (
    <>
      <div className={styles.discs} role="radiogroup" aria-label={tr('Wheel set')}>
        {wheelSets(geo).map((id) => (
          <button key={id} type="button" role="radio" aria-checked={id === shown} className={styles.disc} onClick={() => setPicked(id)}>
            {mower === null && <WheelPicture id={id} />}
            <b>{tr(WHEEL_SETS[id].name)}</b>
          </button>
        ))}
      </div>
      <Failed error={error} />
      {(!done || shown !== mounted) && <SaveButton slot={slot} done={done} off={busy || saving || !shown} onSave={() => void saveWheels(shown!)} />}
    </>
  );
}

// how far the antenna is off along one way, as typed: which side and how much, both from the mower's value until then
interface Off {
  side: 1 | -1 | 0;
  text: string;
}
const offOf = (v: number | null): Off => ({side: v ? (v > 0 ? 1 : -1) : 0, text: cmText(Math.abs(v ?? 0))});
// in m, null while it's no number or has no side yet
function offMetres({side, text}: Off): number | null {
  const v = cmMetres(text);
  if (v === null || v < 0 || (v > 0 && !side)) return null;
  return v === 0 ? 0 : side * v;
}

function OffField({off, names, onOff}: {off: Off; names: [string, string]; onOff: (o: Off) => void}) {
  return (
    <div className={styles.off} data-typed>
      <div className={styles.sides} role="group">
        {([1, -1] as const).map((side, i) => (
          <button key={side} type="button" aria-pressed={off.side === side} onClick={() => onOff({...off, side})}>
            {tr(names[i])}
          </button>
        ))}
      </div>
      <label className={styles.number}>
        <input inputMode="decimal" aria-label={`${names.filter((_, i) => !off.side || i === (off.side > 0 ? 0 : 1)).map((n) => tr(n)).join(' / ')} (cm)`} value={off.text} onChange={(e) => onOff({...off, text: e.target.value})} />
        <span>cm</span>
      </label>
    </div>
  );
}

// the same as a drawing from above
function AntennaFlat({geo, x, y}: {geo: Geometry | null; x: number; y: number}) {
  return (
    <div className={styles.antenna}>
      <RobotTop
        sizes={geo}
        pad={0.12}
        over={({left, right, front, rear}) => (
          <>
            <path className={styles.axes} d={`M${left - 0.03} 0H${right + 0.03}M0 ${front - 0.02}V${rear + 0.03}`} />
            <text className={styles.word} x={0} y={front - 0.035} textAnchor="middle">
              {tr('front')}
            </text>
            {Math.abs(x) > 0.004 && (
              <>
                <path className={styles.measure} d={`M${right + 0.05} 0V${-x}M${right + 0.036} 0h0.028M${right + 0.036} ${-x}h0.028`} />
                <path className={styles.lead} d={`M${-y} ${-x}H${right + 0.036}`} />
                <text className={styles.value} x={right + 0.062} y={-x / 2 + 0.01}>
                  {cmText(Math.abs(x))}
                </text>
              </>
            )}
            {Math.abs(y) > 0.004 && (
              <>
                <path className={styles.measure} d={`M0 ${rear + 0.05}H${-y}M0 ${rear + 0.036}v0.028M${-y} ${rear + 0.036}v0.028`} />
                <path className={styles.lead} d={`M${-y} ${-x}V${rear + 0.036}`} />
                <text className={styles.value} x={-y / 2} y={rear + 0.095} textAnchor="middle">
                  {cmText(Math.abs(y))}
                </text>
              </>
            )}
            <circle className={styles.halo} cx={-y} cy={-x} r={0.055} />
            <circle className={styles.spot} cx={-y} cy={-x} r={0.032} />
            <circle className={styles.dot} cx={-y} cy={-x} r={0.008} />
          </>
        )}
      />
    </div>
  );
}

// where the antenna is, measured from halfway between the drive wheels
function Antenna({geo, onGeo, done, busy, slot}: Props) {
  const {busy: saving, error, saved, save} = useGeometrySave(geo, onGeo);
  const mower = useStageMower();
  const [typed, setTyped] = useState<{x?: Off; y?: Off}>({});
  const own = {x: num(geo, 'antenna_x') ?? 0, y: num(geo, 'antenna_y') ?? 0};
  const off = {x: typed.x ?? offOf(own.x), y: typed.y ?? offOf(own.y)};
  const at = {x: offMetres(off.x), y: offMetres(off.y)};
  const ready = !!geo && at.x !== null && at.y !== null;
  const changed = at.x !== own.x || at.y !== own.y;
  const [x, y] = [at.x ?? own.x, at.y ?? own.y];
  useOnStage(mower === null ? null : {kind: 'antenna', mower, shown: {x, y}, saved: !!saved && saved.antenna_x === at.x && saved.antenna_y === at.y});
  return (
    <>
      {mower === null && <AntennaFlat geo={geo} x={x} y={y} />}
      <div className={styles.offs}>
        <OffField off={off.x} names={['ahead', 'behind']} onOff={(o) => setTyped({...typed, x: o})} />
        <OffField off={off.y} names={['left', 'right']} onOff={(o) => setTyped({...typed, y: o})} />
      </div>
      <Failed error={error} />
      {(!done || changed) && <SaveButton slot={slot} done={done} off={busy || saving || !ready} onSave={() => void save({antenna_x: at.x, antenna_y: at.y})} />}
    </>
  );
}

// the mower with the sizes as typed. a model's that's none in 3D has its sketch
function BodyStage({mower, shown, saved}: {mower: MowerKey | null; shown: BodyShown; saved: boolean}) {
  // (with a size changed it's the last one that turns to light)
  const [last, setLast] = useState(mower);
  if (mower && mower !== last) setLast(mower);
  return <OnStage scene={{kind: 'body', mower: mower ?? last, shown, saved, fields: true}} />;
}
function Body({onGeo, done, busy, slot, ownAntenna}: Props & {ownAntenna: boolean}) {
  const can = useCanStage();
  const now = useMower3d();
  const {icons} = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  const figure = (shown: BodyShown, saved: boolean) => {
    const mower = shown.model ? mowerOfModel(shown.model, now, icons?.mower) : null;
    return shown.model && !mower ? null : <BodyStage mower={mower} shown={shown} saved={saved} />;
  };
  return (
    <MowerBodySettings
      styles={settings}
      step={{
        slot: done ? null : slot,
        busy,
        antenna: !ownAntenna,
        button: step.button,
        onSaved: onGeo,
        figure: can ? figure : null,
      }}
    />
  );
}

// the mower's sizes set or confirmed in the step itself. antenna: whether the setup asks for it in a step of its own
export function StepSizes({kind, ownAntenna, ...props}: Props & {kind: SizesKind; ownAntenna: boolean}) {
  if (kind === 'disc') return <Disc {...props} />;
  if (kind === 'wheels') return <WheelSet {...props} />;
  if (kind === 'antenna') return <Antenna {...props} />;
  return <Body {...props} ownAntenna={ownAntenna} />;
}
