import InfoTip from '@/components/InfoTip';
import {useCanSetParams} from '@/components/MowerParamSettings';
import Link from 'next/link';
import {useAreaProperties} from '@/lib/areaProps';
import {fullTurn} from '@/lib/mowDirection';
import {slic3rPlans, usePlannerSettings} from '@/lib/mowerBody';
import {FIELDS, FIRST_PASS, helpOf, noOwnStrategy} from '@/lib/plannerFields';
import {useOpenMower} from '@/lib/mowerOs';
import simple from '@/components/PlannerSimple.module.css';
import {dec, tr} from '@/lib/i18n';
import {createContext, useContext, useState} from 'react';
import {duration} from '@/lib/dates';
import {savedRate} from '@/lib/planProgress';
import type {PlanChosen, PlanDuration} from '@/lib/mowPlan';
import {DEG, normDeg, overrideError, type Area, type UpdateArea} from './editing';
import styles from './page.module.css';
import {PATHS} from '@/lib/openmower';
import type {Override} from '@/lib/geojson';
import {rpcErrorText} from '@/lib/rpcText';

export interface AngleMismatch {
  measured: number;
  planned: number;
  diff: number;
  date: string;
  since: number; // unix seconds, when that mow started
}

// what the mower's own parameters do to the angle, shown so the preview makes sense
export interface AngleParams {
  offset: number;
  offsetIsAbsolute: boolean;
  increment: number;
}

// a per area override, empty = the mower's global value. a value that isn't valid stays in the field with the
// reason below it and isn't taken, leaving the field puts the last valid one back
function OverrideField({
  name,
  value,
  placeholder,
  step,
  min,
  onFocus,
  onChange,
}: {
  name: Override;
  value: number | undefined;
  placeholder: string;
  step: number;
  min?: number;
  onFocus: () => void;
  onChange: (v: number | undefined) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? (value === undefined ? '' : String(value));
  const error = overrideError(name, text);
  return (
    <>
      <input
        type="number"
        min={min}
        step={step}
        value={text}
        placeholder={placeholder}
        aria-invalid={!!error}
        className={error ? styles.invalid : undefined}
        onFocus={onFocus}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value);
          // half typed, e.g. just a minus: the browser reports it as empty
          if (e.target.validity.badInput || overrideError(name, e.target.value)) return;
          onChange(e.target.value.trim() === '' ? undefined : Number(e.target.value));
        }}
      />
      {error && <span className={styles.fieldError}>{error}</span>}
    </>
  );
}

type Props = {
  area: Area;
  autoAngle: number;
  // where the lanes go when that's not the angle shown (deg)
  lanesAt?: number;
  // the planner turned them further after finished mows
  turnedOn?: boolean;
  // placeholder for an empty field, e.g. "global 2"
  globalValue: (key: Override) => string;
  remember: () => void;
  update: UpdateArea;
  onAngleEdit?: () => void;
  showStripes: boolean;
  onToggleStripes: () => void;
  toolWidth: number | undefined;
  mismatch: AngleMismatch | null;
  previewCorrection: number;
  onPreviewCorrection: (deg: number) => void;
  angle: AngleParams;
  // the plan shown comes from the mower itself, not worked out here
  planFromMower: boolean;
  // rad, the angle the mower said it would mow at
  planAngle?: number;
  // m, the passes and stripes of the plan shown
  planLength: number;
  // what the MowBite Planner plans the area with (the lane spacing it picked, the outline passes)
  planChosen?: PlanChosen;
  // how long it says the plan takes, and the parts it gave a direction of their own
  planDuration?: PlanDuration;
  planZones?: number;
  // the MowBite Planner is on the mower: the outline passes are set in its menu, not here
  byPlanner?: boolean;
  // a narrow strip (lib/narrowStrip), and why the mower doesn't mow it
  strip: {on: boolean; problem: string | null};
  // the plan with what it was made from as a file
  onSaveCase?: () => Promise<void>;
};

// the area picked, for its direction and its plan: they go on while the menu round them waits (Still)
export const LiveMow = createContext<Props | null>(null);
function useLiveMow() {
  const props = useContext(LiveMow);
  if (!props) throw new Error('not in a LiveMow');
  return props;
}

// without the MowBite Planner: the per-area overrides of OpenMower's mowing settings, the angle and the plan
export default function MowSettings(props: Props) {
  const canSetParams = useCanSetParams();
  return (
    <div className={styles.mowSettings}>
      <p className={styles.dim}>
        {tr('Only for this area, saved with the map ("Save map").')}
        {canSetParams && (
          <Link className={styles.allAreas} href="/settings#openmower">
            {tr('For all areas')}
          </Link>
        )}
      </p>
      {!props.byPlanner && <OpenMowerArea {...props} />}
      <AreaDirection />
      <AreaPlanInfo />
    </div>
  );
}

// the per-area overrides of OpenMower's mowing settings: without the MowBite Planner, or with OpenMower's slic3r planner
// switched on in it
export function OpenMowerArea({area, globalValue, remember, update, inMenu}: Props & {inMenu?: boolean}) {
  const p = area.properties;
  const number = (key: Override, label: string, tip: string, step: number, min?: number, unit?: string) => (
    <label>
      <span>
        {tr(label)}
        {unit && ` (${unit})`}
        <InfoTip>{tr(tip)}</InfoTip>
      </span>
      <OverrideField
        key={area.id}
        name={key}
        value={p[key]}
        placeholder={globalValue(key)}
        step={step}
        min={min}
        onFocus={remember}
        onChange={(v) => update({[key]: v}, false)}
      />
    </label>
  );

  return (
    <div className={inMenu ? styles.openMowerMenu : styles.openMowerArea}>
      {number(
        'outline_count',
        'Outline passes',
        "How many outline passes the mower drives along the edge before it mows the inside in stripes. Empty: same as for all areas.",
        1,
        0,
      )}
      {number(
        'outline_overlap_count',
        'Overlapping passes',
        'How many outline passes the stripes reach into, so no uncut strip is left between the edge and the stripes.',
        1,
        0,
      )}
      {number(
        'outline_offset',
        FIRST_PASS,
        "How far the middle of the mower stays inside the line on the first outline pass. 0: the middle on the line. Positive further in (more distance to beds and walls), negative out beyond it. -1 to 1 m. Empty: like all areas.",
        0.05,
        undefined,
        'm',
      )}
    </div>
  );
}

// the direction of an area's lanes: its angle, with the MowBite Planner also the range, turning further and, while it
// has no angle, its own way of working the direction out. With the planner this is in its menu (Direction)
export function AreaDirection() {
  const {area, autoAngle, lanesAt, turnedOn, remember, update, onAngleEdit, angle} = useLiveMow();
  const supported = useAreaProperties();
  const om = useOpenMower();
  const p = area.properties;
  // with the MowBite Planner: the range (it keeps it, whatever the map service says) and turning further after mows,
  // the area's own step or the one for all areas
  // (not with OpenMower's slic3r planner switched on: the range then only where OpenMower keeps it itself)
  const plannerSettings = usePlannerSettings();
  const planner = slic3rPlans(plannerSettings) ? null : plannerSettings;
  const ranged = supported.has('angle_min') || !!planner;
  const turning = !!planner?.settings.angle_increment?.settable;
  const allStep = typeof planner?.settings.angle_increment?.value === 'number' ? (planner.settings.angle_increment.value as number) : 0;
  const ownStep = typeof p.planner?.angle_increment === 'number' ? (p.planner.angle_increment as number) : undefined;
  const setStep = (deg: number | undefined) => {
    const own = {...(p.planner ?? {})};
    if (deg === undefined) delete own.angle_increment;
    else own.angle_increment = Math.min(180, Math.max(0, deg)) * DEG;
    update({planner: Object.keys(own).length ? own : undefined}, false);
  };
  const tenth = (rad: number) => Math.round((rad / DEG) * 10) / 10;

  // the area's own way of working the direction out (the planner takes it before the angle), offered while it has none
  const strategies = planner?.settings.angle_strategy;
  const ownStrategy = typeof p.planner?.angle_strategy === 'string' ? (p.planner.angle_strategy as string) : undefined;
  const strategyName = (k: string) => tr(FIELDS.angle_strategy.choices?.[k] ?? k);
  const allStrategy = strategies?.stored && typeof strategies.value === 'string' ? strategyName(strategies.value) : tr(noOwnStrategy(om).label);
  const setStrategy = (k: string | undefined) => {
    const own = {...(p.planner ?? {})};
    if (k === undefined) delete own.angle_strategy;
    else own.angle_strategy = k;
    update({planner: Object.keys(own).length ? own : undefined}, false);
  };

  return (
    <div className={styles.areaDirection}>
      <label className={styles.dirRow}>
        <span className={styles.dirLabel}>
          {tr('Mow angle (°)')}
          <InfoTip>
            {tr('Direction of the stripes, counted counterclockwise like on a map: 0° = east, 90° = north, 180° = west, 270° (or -90°) = south. 0° and 180° give the same lanes, the mower only starts them from the other side.')}{' '}
            {strategies?.settable
              ? tr('Empty = automatic: the "Automatic direction" setting below applies.')
              : tr("Empty = automatic: the direction from the outline's first point to the first one more than 2 m away, for a recorded area the direction you set off in.")}
          </InfoTip>
        </span>
        <AngleField key={area.id} angle={p.angle} autoAngle={autoAngle} onFocus={remember} update={update} />
      </label>
      <div className={styles.angleRow}>
        <AngleCompass rad={p.angle ?? autoAngle} />
        <AngleStep area={area} autoAngle={autoAngle} remember={remember} update={update} onEdit={onAngleEdit} by={-1} />
        <AngleSlider area={area} autoAngle={autoAngle} remember={remember} update={update} onEdit={onAngleEdit} />
        <AngleStep area={area} autoAngle={autoAngle} remember={remember} update={update} onEdit={onAngleEdit} by={1} />
        <button className={styles.pillButton} disabled={p.angle === undefined} onClick={() => update({angle: undefined})}>
          {tr('Auto')}
        </button>
      </div>
      {lanesAt !== undefined && (
        <p className={[styles.dirNote, styles.lanesAt].join(' ')}>{tr(turnedOn ? 'Turned further: the lanes are now at {deg}°.' : 'The lanes are at {deg}°.', {deg: lanesAt})}</p>
      )}
      {ranged && (
        <div className={styles.dirRow}>
          <span className={styles.dirLabel}>
            {tr('Direction range (°)')}
            <InfoTip>
              {tr('Keeps the stripes between these two directions, 0° and 180° give the same lanes (only started from the other side). When the angle turns further after mows, it turns back at the ends. Handy for narrow areas. Same value twice = fixed angle, min above max = range across 180°.')}
            </InfoTip>
          </span>
          <div className={styles.dirPair}>
            {(['angle_min', 'angle_max'] as const).map((key) => (
              <label key={key} className={styles.dirPairField}>
                {tr(key === 'angle_min' ? 'from' : 'to')}
                <input
                  type="number"
                  step={1}
                  min={-180}
                  max={180}
                  value={p[key] !== undefined ? Math.round(p[key] / DEG) : ''}
                  placeholder={tr('none')}
                  aria-label={tr(key === 'angle_min' ? 'Min. angle (°)' : 'Max. angle (°)')}
                  onFocus={remember}
                  onChange={(e) =>
                    update({[key]: e.target.value.trim() === '' ? undefined : normDeg(Number(e.target.value)) * DEG}, false)
                  }
                />
              </label>
            ))}
          </div>
          <p className={styles.dirNote}>
            {p.angle_min !== undefined && p.angle_max !== undefined
              ? tr('The stripes stay between these directions.')
              : tr('Empty: no range, turning further goes all the way around (180°).')}
          </p>
        </div>
      )}
      {turning && (
        <label className={styles.dirRow}>
          <span className={styles.dirLabel}>
            {tr('Turn further (°)')}
            <InfoTip>
              {tr(
                "After finished mows the stripes turn this much further, so the wheels don't wear tracks into the lawn. Within the range above they swing back and forth. Empty: like all areas. How often it turns is set in Planner for all areas.",
              )}
            </InfoTip>
          </span>
          <input
            key={area.id}
            className={styles.dirWide}
            type="number"
            step={1}
            min={0}
            max={180}
            value={ownStep !== undefined ? tenth(ownStep) : ''}
            placeholder={allStep ? tr('like all areas: {deg}°', {deg: tenth(allStep)}) : tr('like all areas: off')}
            onFocus={remember}
            onChange={(e) => setStep(e.target.value.trim() === '' ? undefined : Number(e.target.value))}
          />
        </label>
      )}
      {strategies?.settable && (p.angle === undefined || ownStrategy !== undefined) && (
        <div className={styles.dirRow}>
          <span className={styles.dirLabel}>
            {tr('Automatic direction')}
            <InfoTip>{tr(helpOf(FIELDS.angle_strategy, om))}</InfoTip>
          </span>
          <div className={simple.segment}>
            <button className={ownStrategy === undefined ? simple.on : undefined} onClick={() => setStrategy(undefined)}>
              {tr('like all ({value})', {value: allStrategy})}
            </button>
            {(strategies.choices ?? []).map((k) => (
              <button key={k} className={ownStrategy === k ? simple.on : undefined} onClick={() => setStrategy(k)}>
                {strategyName(k)}
              </button>
            ))}
          </div>
          {p.angle !== undefined && ownStrategy !== undefined ? (
            <p className={styles.dirNote}>
              {tr('This area has its own mow angle and its own automatic direction, the planner uses the automatic direction.')}{' '}
              <button className={simple.link} data-flat onClick={() => setStrategy(undefined)}>
                {tr('take the mow angle')}
              </button>
            </p>
          ) : (
            <p className={styles.dirNote}>{tr('While the mow angle is on Auto.')}</p>
          )}
        </div>
      )}
      {(angle.offset !== 0 || angle.offsetIsAbsolute || angle.increment !== 0) && (
        <p className={styles.dim}>
          {angle.offsetIsAbsolute
            ? tr('mow_angle_offset_is_absolute is set on the mower, it always mows at {n}° and ignores this angle.', {n: angle.offset})
            : angle.offset !== 0
              ? tr("mow_angle_offset from the mower's settings (mower_logic) is added on top, {n}° here. It applies to every area, the preview includes it.", {n: angle.offset})
              : ''}
          {angle.increment !== 0 &&
            ' ' + tr('It also turns by {n}° after every full mow, the preview shows the first mow.', {n: angle.increment})}
        </p>
      )}
    </div>
  );
}

// an area's plan: shown on the map or not, how long, and a hint when the last mow there ran at another angle
export function AreaPlanInfo() {
  const {
    area,
    showStripes,
    onToggleStripes,
    toolWidth,
    mismatch,
    previewCorrection,
    onPreviewCorrection,
    planFromMower,
    planAngle,
    planLength,
    planChosen,
    planDuration,
    planZones,
    strip,
    onSaveCase,
  } = useLiveMow();
  const rate = savedRate();
  const om = useOpenMower();
  const plannerSettings = usePlannerSettings();
  const slic3r = slic3rPlans(plannerSettings);
  return (
    <div className={styles.areaPlan}>
      {area.properties.active === false ? (
        <p className={styles.dim}>{tr('No mowing plan, this area is inactive.')}</p>
      ) : area.properties.mowable === false ? (
        <p className={styles.dim}>{tr("No mowing plan, this area is set to don't mow.")}</p>
      ) : strip.problem ? (
        <p className={styles.dim}>{tr('No mowing plan, "Narrow strip" doesn\'t work here.')}</p>
      ) : (
        <label className={[styles.toggle, styles.toggleLong].join(' ')}>
          <input type="checkbox" checked={showStripes} onChange={onToggleStripes} />
          <span>
            {tr('show mowing plan')}
            {/* a strip has no estimate while the planner works its plan out */}
            {(planFromMower || !strip.on) && (
              <>
                {planChosen
                  ? ` (${tr('{n} cm apart', {n: dec(Math.round(planChosen.lane_spacing * 1000) / 10)})}${
                      planChosen.mode === 'auto' ? `, ${tr('picked by the planner')}` : ''
                    }, ${planChosen.perimeter_passes === 1 ? tr('1 outline pass') : tr('{n} outline passes', {n: planChosen.perimeter_passes})}${
                      planChosen.fill_pattern === 'concentric' ? `, ${tr('rings')}` : ''
                    }${planZones ? `, ${tr('{n} parts with their own direction', {n: planZones})}` : ''})`
                  : toolWidth
                    ? ` (${tr('{n} cm apart', {n: Math.round(toolWidth * 100)})})`
                    : ''}
                {' · '}
                {planFromMower ? (slic3r ? tr('from the mower, Slic3r') : tr('from the mower')) : tr('estimate')}
                {planFromMower && planAngle !== undefined && `, ${Math.round((((planAngle * 180) / Math.PI) % 180 + 180) % 180)}°`}
                <InfoTip>
                  {planFromMower && plannerSettings && !slic3r
                    ? om
                      ? tr("The plan as the MowBite Planner calculates it on the mower, unsaved changes included. A turn OpenMower still has left over in checkpoint.bag isn't in it.")
                      : tr('The plan as the MowBite Planner calculates it on the mower, unsaved changes included.')
                    : planFromMower
                      ? tr('The plan as the mower calculates it, unsaved changes included, at the angle it really mows.')
                      : tr('Estimate of where the mower drives: outline passes first, then stripes one mower width apart. Can differ from the real plan on unusual shapes.')}
                </InfoTip>
              </>
            )}
          </span>
        </label>
      )}
      {showStripes && planLength > 0 && (
        <p className={styles.dim}>
          {tr('{m} m to drive', {m: Math.round(planLength)})}
          {/* (not from the mowing speed for a strip, backing out is slower) */}
          {planDuration
            ? ` · ${tr('about {time}', {time: duration(planDuration.min * 60)})}`
            : !strip.on && rate && ` · ${tr('about {time}', {time: duration(planLength / rate)})}`}
          <InfoTip>
            {planDuration
              ? planDuration.runs > 0
                ? tr("Length of the whole route, including turns and drives. The time is the planner's, corrected by the last {n} finished mows of all areas.", {n: planDuration.runs})
                : tr("Length of the whole route, including turns and drives. The time is the planner's estimate, it gets corrected by the finished mows.")
              : tr('Length of the whole route, including turns and drives. The time is based on the last mow you watched on the dashboard.')}
          </InfoTip>
        </p>
      )}
      {showStripes && onSaveCase && <SaveCase save={onSaveCase} planner={!!plannerSettings} />}
      {mismatch && (
        <div className={styles.warning}>
          <p>
            {tr("The last mow here ({date}) ran at about {measured}°, but with the saved settings it should be {planned}° ({diff}°).", {
              date: mismatch.date,
              measured: Math.round(mismatch.measured),
              planned: Math.round(mismatch.planned),
              diff: (mismatch.diff > 0 ? '+' : '') + Math.round(mismatch.diff),
            })}
          </p>
          <p>
            {tr("If you changed the angle since then, ignore this. Otherwise the mower most likely still has an angle increment summed up in checkpoint.bag from a time when mow_angle_increment was set. It adds that on top and never shows it anywhere. To get rid of it, while the mower is docked and idle: delete")}{' '}
            <code>{PATHS.checkpoint}</code> {tr("on the mower and run")} <code>{PATHS.restart}</code>.
          </p>
          <label className={[styles.toggle, styles.toggleLong].join(' ')}>
            <input
              type="checkbox"
              checked={previewCorrection !== 0}
              onChange={() => onPreviewCorrection(previewCorrection ? 0 : Math.round(mismatch.diff))}
            />
            <span>{tr('turn the preview by {n}° to match', {n: Math.round(mismatch.diff)})}</span>
          </label>
        </div>
      )}
    </div>
  );
}

// for a plan that looks wrong: it and everything it was made from as a file, so it can be planned again the same way
function SaveCase({save, planner}: {save: () => Promise<void>; planner: boolean}) {
  const om = useOpenMower();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <p className={styles.dim}>
      <button
        type="button"
        className={simple.link}
        data-flat
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          save()
            .catch((e: unknown) => setError(rpcErrorText(e)))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? tr('Saving the plan…') : tr('Save the plan as a file')}
      </button>
      <InfoTip>
        {!om
          ? tr("The plan with what it was made from: the map and the planner's settings. If a plan looks wrong, it can be calculated again exactly the same way from this.")
          : planner
            ? tr("The plan with what it was made from: the map, the planner's settings and OpenMower's mowing settings. If a plan looks wrong, it can be calculated again exactly the same way from this.")
            : tr("The plan with what it was made from: the map and OpenMower's mowing settings. If a plan looks wrong, it can be calculated again exactly the same way from this.")}
      </InfoTip>
      {error && <span className={styles.error}> {error}</span>}
    </p>
  );
}

export const shownAngle = (area: Area, autoAngle: number) => fullTurn((area.properties.angle ?? autoAngle) / DEG);

// the angle as a number, 0 to 359 (-90 is taken as 270). what's typed stays as it is while typing, it's shown
// turned into 0 to 359 once the field is left
function AngleField({
  angle,
  autoAngle,
  onFocus,
  update,
}: {
  angle: number | undefined;
  autoAngle: number;
  onFocus: () => void;
  update: UpdateArea;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      step={1}
      value={draft ?? (angle !== undefined ? fullTurn(angle / DEG) : '')}
      placeholder={tr('auto {n}', {n: fullTurn(autoAngle / DEG)})}
      onFocus={onFocus}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        setDraft(e.target.value);
        // half typed, e.g. just a minus: the browser reports it as empty
        if (e.target.validity.badInput) return;
        update({angle: e.target.value.trim() === '' ? undefined : fullTurn(Number(e.target.value)) * DEG}, false);
      }}
    />
  );
}

export function AngleSlider({
  area,
  autoAngle,
  remember,
  update,
  onEdit,
}: {
  area: Area;
  autoAngle: number;
  remember: () => void;
  update: UpdateArea;
  // while the angle is being changed, e.g. to show the stripes for a moment
  onEdit?: () => void;
}) {
  return (
    <input
      type="range"
      data-turns
      min={0}
      max={359}
      step={1}
      value={shownAngle(area, autoAngle)}
      onPointerDown={() => {
        remember();
        onEdit?.();
      }}
      // arrow keys and co. change it without a pointer, one undo step per press then
      onKeyDown={(e) => /^(Arrow|Page|Home|End)/.test(e.key) && remember()}
      onChange={(e) => {
        update({angle: Number(e.target.value) * DEG}, false);
        onEdit?.();
      }}
      aria-label={tr('Mow angle (°)')}
    />
  );
}

// the angle on a little compass, north up like the map: the line is the stripe direction, the arrow points where
// the angle points (0° east, 90° north). 90° and 270° give the same lanes, but the mower starts them on the other side
export function AngleCompass({rad}: {rad: number}) {
  const r = 15;
  const [ux, uy] = [Math.cos(rad), -Math.sin(rad)];
  const at = (along: number, across = 0) => `${ux * along + uy * across},${uy * along - ux * across}`;
  return (
    <svg className={styles.compass} viewBox="-24 -24 48 48" role="img" aria-label={tr('Mow angle')}>
      <circle r={r + 1} />
      <line x1={-ux * r} y1={-uy * r} x2={ux * (r - 6)} y2={uy * (r - 6)} />
      <polygon points={`${at(r)} ${at(r - 7, 4)} ${at(r - 7, -4)}`} />
      <text y={-20}>{tr('N')}</text>
      <text x={21} y={1}>{tr('E')}</text>
      <text y={21}>{tr('S')}</text>
      <text x={-21} y={1}>{tr('W')}</text>
    </svg>
  );
}

// one degree at a time, the slider is hard to hit exactly on a phone
export function AngleStep({area, autoAngle, remember, update, onEdit, by}: Parameters<typeof AngleSlider>[0] & {by: number}) {
  return (
    <button
      className={styles.angleStep}
      data-turns
      onClick={() => {
        remember();
        update({angle: fullTurn(shownAngle(area, autoAngle) + by) * DEG}, false);
        onEdit?.();
      }}
      aria-label={by > 0 ? '+1°' : '-1°'}
    >
      {by > 0 ? '+' : '−'}
    </button>
  );
}

// on phones the settings are far below the map, so the angle can be turned right on it while watching the stripes
export function AngleOnMap(props: {area: Area; autoAngle: number; lanesAt?: number; remember: () => void; update: UpdateArea; onEdit?: () => void}) {
  return (
    <div className={styles.angleOnMap}>
      <AngleCompass rad={props.area.properties.angle ?? props.autoAngle} />
      <AngleStep {...props} by={-1} />
      <AngleSlider {...props} />
      <AngleStep {...props} by={1} />
      <strong>
        {shownAngle(props.area, props.autoAngle)}°{props.lanesAt !== undefined && <span>{tr('now {deg}°', {deg: props.lanesAt})}</span>}
      </strong>
    </div>
  );
}
