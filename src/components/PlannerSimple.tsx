'use client';

import type {MowerMap, Point} from '@/hooks/useMowerMap';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {cmText, dec, tr} from '@/lib/i18n';
import {outlineOf, resetPlannerAngle, savePlannerSettings, slic3rPlans, usePlannerSettings, type PlannerSetting} from '@/lib/mowerBody';
import {ANGLE_FOR_ALL, backOutNote, bladeReachText, fieldOf, FIELDS, fromInput, helpOf, hidden, layoutField, noOwnStrategy, noStyles, roundsOf, STYLE_LABELS, STYLE_NOTES, STYLES, styleOf} from '@/lib/plannerFields';
import {layoutOf} from '@/lib/plannerLayout';
import {areasWith, areasWithDirection, ownMargins, ownSettings, shown, type AreaValue, type OpenMowerOwn} from '@/lib/plannerOwn';
import {usePlatform} from '@/lib/mowerOs';
import {isStrip, obstaclesPath, offersStrip, rearWatch, STRIP, stripNotes, type StripOffer} from '@/lib/narrowStrip';
import {RECORDED_LOOP as LOOP, recordedLoopMeans, recordedLoopNote, recordedLoopWarning} from '@/lib/recordedLoop';
import {ownCount, type PlanChosen} from '@/lib/mowPlan';
import {answerError} from '@/lib/rpcText';
import {leftoversOn, setLeftoversAuto} from '@/lib/leftovers';
import {settingsStore} from '@/lib/settings';
import Link from 'next/link';
import {Children, useEffect, useState, useSyncExternalStore} from 'react';
import InfoTip from './InfoTip';
import {NoSizesWarning} from './MowerBodySettings';
import {setOpenMowerParam} from './MowerParamSettings';
import {AskSheet, useJobAsk} from './AskSheet';
import Switch from './Switch';
import local from './PlannerSimple.module.css';

// The planner's settings that matter for a garden, in the same sections for all areas and for one area: the style (a
// few settings at once, for all areas), pattern, direction, edge, turns with the safety distance and the leftovers,
// everything else folded away under expert. For all areas (saved on the planner right away) or for one area (its
// planner property, saved with the map, nothing set: like all areas). Under a setting stays which value counts where:
// for all areas the areas with one of their own, for an area its own one or OpenMower's, at the distances the
// obstacles with their own. A setting shows only when the planner on the mower has it. The rest is in the list for
// experts at the end of the fold (SIMPLE: the ones that are here).

type Area = {
  id: string;
  own: Record<string, unknown>;
  set: (key: string, value: unknown) => void;
  // several at once (one after the other, set would start from the same old values each time)
  setMany?: (values: Record<string, unknown>) => void;
  // OpenMower's own values of the area (outline_count and co.), they count while the planner has none of its own
  openmower?: OpenMowerOwn;
  // one of them taken away
  dropOpenMower?: (key: keyof OpenMowerOwn) => void;
  // everything of its own back to like all areas
  clear?: () => void;
  // what its plan was planned with (outline passes on automatic: what the planner worked out for it), and from the mower's
  // plan the settings it didn't go by
  planned?: PlanChosen;
  noEffect?: string[];
  // its outline, for the obstacles in it
  outline?: Point[];
  // whether it can be a narrow strip, and why the mower doesn't mow it as one
  strip?: {offer: StripOffer | null; problem: string | null};
};

const DEG = Math.PI / 180;
// the spinning blade may reach over paths next to the lawn (the warning only in the question before it's turned on)
const BLADE_OVER = 'blade_over_navigation';
// degrees to a tenth, for a step
const degrees = (rad: number) => Math.round((rad / DEG) * 10) / 10;
const meters = (m: unknown) => (typeof m === 'number' ? dec(Math.round(m * 100) / 100) : '');

const PATTERNS = ['lanes', 'concentric', 'crosshatch'];
const PATTERN_LABELS: Record<string, string> = {lanes: 'Lanes', concentric: 'Rings', crosshatch: 'Crosshatch'};
const PATTERN_NOTES: Record<string, string> = {
  lanes: 'Straight lanes there and back: the quickest, even stripes.',
  concentric: 'Rounds from the outside in: few turns, tight ones in the corners.',
  crosshatch: 'Lanes, then the same across them: twice as long, very thorough.',
};
const STRATEGIES = ['longest_edge', 'min_width', 'optimal'];
const STRATEGY_NOTES: Record<string, string> = {
  longest_edge: 'along the longest edge of the area.',
  min_width: 'across the narrowest width: the fewest and longest lanes.',
  optimal: 'directions are tried out, the one with the fewest lanes and turns wins.',
};

function Choice({
  options,
  value,
  onChange,
  like,
  disabled,
}: {
  options: [string, string][];
  value: unknown;
  onChange: (v: string | undefined) => void;
  // for an area: the choice "as all areas"
  like?: string;
  disabled?: boolean;
}) {
  return (
    <div className={local.segment}>
      {like !== undefined && (
        <button className={value === undefined ? local.on : undefined} disabled={disabled} onClick={() => onChange(undefined)}>
          {like}
        </button>
      )}
      {options.map(([k, label]) => (
        <button key={k} className={value === k ? local.on : undefined} disabled={disabled} onClick={() => onChange(k)}>
          {label}
        </button>
      ))}
    </div>
  );
}

// the row for who picks the passes and the lane spacing, the overview leads to it
export const LAYOUT_ROW = 'planner-layout';

// a setting: its name with what it's for behind the i, the control, a line on what the choice taken does, and which
// value counts where
function Row({
  id,
  label,
  help,
  note,
  source,
  children,
}: {
  id?: string;
  label: string;
  help?: string;
  note?: string | null;
  source?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div id={id} className={local.row}>
      <span className={local.label}>
        {label}
        {help && <InfoTip>{help}</InfoTip>}
      </span>
      {children}
      {note && <p className={local.note}>{note}</p>}
      {source}
    </div>
  );
}

// a sentence with the way to the obstacle detection in it as a link
function WithObstaclesLink({text}: {text: string}) {
  const path = obstaclesPath();
  const [before, after] = text.split(path);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <Link href="/settings#obstacles">{path}</Link>
      {after}
    </>
  );
}

// left out while the planner has none of its fields
function Section({title, note, children}: {title: string; note?: string | null; children: React.ReactNode}) {
  if (!Children.toArray(children).length) return null;
  return (
    <section className={local.section}>
      <h4 className={local.heading}>{title}</h4>
      {note && <p className={local.note}>{note}</p>}
      {children}
    </section>
  );
}

// omIncrement: OpenMower's own mow_angle_increment (degrees), it adds up with the planner's turning further.
// map: the map as edited, for the areas and obstacles with values of their own, onSelectArea selects one of them.
// For an area: direction, its angle, range and turning further (MowSettings), plan, its plan at the top, openmower,
// OpenMower's own values of the area, for OpenMower's slic3r planner. With that one switched on (planner) the MowBite
// Planner's settings are shown greyed out, they only count with it
export function PlannerSimple({
  area,
  map,
  onSelectArea,
  toolWidth,
  omIncrement,
  direction,
  plan,
  openmower,
  expert,
}: {
  area?: Area;
  map?: MowerMap | null;
  onSelectArea?: (id: string) => void;
  toolWidth?: number;
  omIncrement?: number;
  direction?: React.ReactNode;
  plan?: React.ReactNode;
  openmower?: React.ReactNode;
  // more for experts at the end of the fold (the list of the other settings, for all areas)
  expert?: React.ReactNode;
}) {
  const planner = usePlannerSettings();
  // the container's leftovers switch, it counts too until the planner's is used (lib/leftovers)
  const settings = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  // MowBite OS: no lane spacing of OpenMower's, the planner's overlap counts also when it isn't set
  const platform = usePlatform();
  const os = platform === 'os';
  const om = platform === 'om';
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // why a value typed in was turned down, by area and field until it's typed again
  const [turnedDown, setTurnedDown] = useState<Record<string, string>>({});
  const ofArea = (key: string) => `${area?.id ?? ''} ${key}`;
  // the setting asked about before it's saved: the recorded outline pass on, the collision check off, the slic3r planner
  const [asking, setAsking] = useState<{key: string; v: unknown} | null>(null);
  // want: what's being saved, shown already while the planner hasn't answered (it may be planning for minutes)
  const [state, setState] = useState<{busy?: boolean; error?: string; saved?: number; want?: Record<string, unknown>}>({});
  const {ask, sheet} = useJobAsk();
  const rear = useMowerStateValue(rearWatch);
  // "saved" shows for a moment
  useEffect(() => {
    if (!state.saved) return;
    const t = setTimeout(() => setState((s) => (s.saved === state.saved ? {} : s)), 2500);
    return () => clearTimeout(t);
  }, [state.saved]);
  if (!planner) return null;
  const all: Record<string, PlannerSetting> = planner.settings;
  const global = (k: string) => (state.want && k in state.want ? (state.want[k] ?? all[k]?.default) : all[k]?.value);
  // what the planner picks itself, the settings for that stay in the menu without their field
  // (nothing for a narrow strip)
  const stripOn = isStrip(area?.own);
  const layout = layoutOf(all, global('auto_layout') === true && !stripOn, area?.noEffect);
  const has = (k: string) => !!all[k]?.settable && !layout.gone(k) && (layout.covers(k) || !hidden(k, all[k]));
  // backing out, for all areas: shown also while the planner goes without it, with why
  const backOut = !area && !!all.back_out?.settable;
  // the blade over paths, for all areas only
  const bladeOver = !area && has(BLADE_OVER);
  // what's set: the area's own (undefined: like all areas), or the one for all areas
  const value = (k: string) => (area ? area.own[k] : global(k));
  const effective = (k: string) => (area && area.own[k] !== undefined ? area.own[k] : global(k));
  const num = (k: string) => (typeof effective(k) === 'number' ? (effective(k) as number) : undefined);
  // with the body's outline a planner that knows random drives the outermost pass of auto and random the way the edge was recorded
  const recordedFirst = !!outlineOf(all.robot_outline?.value) && !!all.perimeter_direction?.choices?.includes('random');
  // send: how they go to the planner, the leftovers switch its own way
  const store = async (values: Record<string, unknown>, send: (values: Record<string, unknown>) => Promise<unknown> = savePlannerSettings) => {
    // the leftovers switch changes no plan
    if (send === savePlannerSettings && !(await ask())) return;
    setState({busy: true, want: values});
    try {
      await send(values);
      setState((s) => ({saved: (s.saved ?? 0) + 1}));
    } catch (e) {
      setState({error: answerError(e)});
    }
  };
  const save = async (k: string, v: unknown) => {
    if (area) return area.set(k, v);
    await store({[k]: v === undefined ? null : v});
  };
  // asks first when the outline pass or the blade over paths ends up on or the collision check off, also through "like
  // all", or slic3r plans
  const put = (key: string, v: unknown) => {
    const then = v === undefined ? (area ? global(key) : all[key]?.default) : v;
    const risky = (key === LOOP || key === BLADE_OVER) && then === true;
    if (risky || (key === 'body_fit' && then === false) || (key === 'planner' && v === 'slic3r')) setAsking({key, v});
    else void save(key, v);
  };
  const saveMany = async (values: Record<string, unknown>) => {
    if (area) return area.setMany ? area.setMany(values) : Object.entries(values).forEach(([k, v]) => area.set(k, v));
    await store(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === undefined ? null : v])));
  };
  const like = (text: string) => (area ? tr('like all ({value})', {value: text}) : undefined);
  // null: empty, a field turns down what isn't a number before
  const parse = (text: string) => {
    const v = fromInput(undefined, text);
    return v === 'invalid' ? null : v;
  };
  // a number typed in, saved when the field is left, with its unit after it. apply says why when it turns it down
  const numberField = (key: string, shownText: string, placeholder: string, unit: string, apply: (text: string) => string | void) => (
    <label className={local.field}>
      <input
        inputMode="decimal"
        value={drafts[key] ?? shownText}
        placeholder={placeholder}
        disabled={state.busy}
        aria-invalid={!!turnedDown[ofArea(key)]}
        onChange={(e) => setDrafts({...drafts, [key]: e.target.value})}
        onBlur={() => {
          if (drafts[key] === undefined) return;
          const why = fromInput(undefined, drafts[key]) === 'invalid' ? tr('Not a number, it stays as it was.') : apply(drafts[key]);
          setTurnedDown({...turnedDown, [ofArea(key)]: why ?? ''});
          const rest = {...drafts};
          delete rest[key];
          setDrafts(rest);
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {unit}
      {turnedDown[ofArea(key)] && <span className={local.error}>{turnedDown[ofArea(key)]}</span>}
    </label>
  );
  // a number of rounds for a setting, within what the planner takes
  const roundsField = (field: string, key: string, shownText: string, placeholder: string) =>
    numberField(field, shownText, placeholder, tr('passes'), (text) => {
      const r = roundsOf(text, all[key]);
      if (r.error) return r.error;
      void save(key, r.n);
    });
  // a distance in cm for a setting in m, for an area empty is "as all areas", for all areas it keeps the value
  const cmField = (key: string, max = 100) =>
    numberField(key, area && area.own[key] === undefined ? '' : cmText(value(key)), cmText(global(key)), 'cm', (text) => {
      const v = parse(text);
      if (v === null && !area) return;
      void save(key, v === null ? undefined : Math.min(max, Math.max(0, v)) / 100);
    });
  // a length in m, for an area empty is "as all areas", for all areas it keeps the value
  const mField = (key: string, max: number) =>
    numberField(key, area && area.own[key] === undefined ? '' : meters(value(key)), meters(global(key)), 'm', (text) => {
      const v = parse(text);
      if (v === null && !area) return;
      void save(key, v === null ? undefined : Math.min(max, Math.max(0, v)));
    });
  // one of two ways, off first: for an area also "as all areas"
  const either = (key: string, off: string, on: string) => (
    <Choice
      options={[
        ['off', off],
        ['on', on],
      ]}
      value={value(key) === undefined ? undefined : value(key) ? 'on' : 'off'}
      like={like(global(key) ? on : off)}
      disabled={state.busy}
      onChange={(v) => put(key, v === undefined ? undefined : v === 'on')}
    />
  );
  // on or off: a switch for all areas, greyed out while the planner goes without it. on and turn: for a switch
  // that counts more than the planner's value
  const toggle = (key: string, on = !!value(key), turn = (v: boolean) => put(key, v)) =>
    area ? (
      either(key, tr('off'), tr('on'))
    ) : (
      <label className={local.switch}>
        <Switch aria-label={tr(FIELDS[key]?.label ?? key)} checked={on} disabled={state.busy || !!all[key]?.ignored} onChange={turn} />
        <span>{on ? tr('on') : tr('off')}</span>
      </label>
    );
  // the leftovers as the settings page shows and switches them
  const leftovers = all.leftovers_auto && (state.want && 'leftovers_auto' in state.want ? state.want.leftovers_auto === true : leftoversOn(all.leftovers_auto, settings));
  // one of a setting's choices, for an area also "as all areas"
  const choice = (key: string, names: Record<string, string>) => (
    <Choice
      options={(all[key].choices ?? Object.keys(names)).filter((c) => names[c]).map((c) => [c, tr(names[c])])}
      value={value(key)}
      like={like(tr(names[String(global(key))] ?? String(global(key) ?? '')))}
      disabled={state.busy}
      onChange={(v) => void save(key, v)}
    />
  );

  // which value counts where. For all areas: the areas with one of their own, tapped the map selects them
  const areaList = (text: string, list: AreaValue[]) =>
    list.length > 0 && (
      <p className={local.source}>
        {text}{' '}
        {list.map((a, i) => (
          <span key={a.id}>
            {i > 0 && ', '}
            {onSelectArea ? (
              <button className={local.link} data-flat onClick={() => onSelectArea(a.id)}>
                {a.name}
              </button>
            ) : (
              a.name
            )}{' '}
            ({a.value})
          </span>
        ))}
      </p>
    );
  const others = (key: string) => (area ? null : areaList(tr('Own value in:'), areasWith(map, key, all, os)));
  // the line under a setting the planner picks: n, what it picked for the area, own, the value set (kept meanwhile)
  const pickedNote = (n: string | undefined, own: string | undefined) =>
    n === undefined
      ? own === undefined
        ? tr('Picked by the planner.')
        : tr('Picked by the planner. Your value {n} stays saved.', {n: own})
      : own === undefined
        ? tr('Picked by the planner ({n} here).', {n})
        : tr('Picked by the planner ({n} here). Your value {m} is currently not used, but it stays saved.', {n, m: own});
  const pickedAreas = (key: string) => (area ? null : areaList(tr('Currently not used:'), areasWith(map, key, all, os)));
  // usual: the line while it goes by what's set, for all areas only where the planner can pick it for each of them
  const layoutNote = (key: string, n: string | undefined, own: string | undefined, usual: string | null) =>
    layout.picks(key)
      ? pickedNote(n, own)
      : !area && layout.active && layout.covers(key)
        ? tr('The planner picks this where it can. This setting applies to the other areas.')
        : usual;
  // for an area: its own value with the way back to the one for all areas, where the field alone doesn't show it
  const ownLine = (key: string, allText?: string) =>
    area &&
    area.own[key] !== undefined && (
      <p className={local.source}>
        {tr('Own value for this area, all areas: {value}.', {value: allText ?? shown(key, global(key), all[key])})}{' '}
        <button className={local.link} data-flat onClick={() => area.set(key, undefined)}>
          {tr('like all areas')}
        </button>
      </p>
    );
  // OpenMower's own count of the area, saved in the map: it counts while the area has none for the planner
  const omCount = (k: 'outline_count' | 'outline_overlap_count') => ownCount(area?.openmower?.[k]);
  const omRemove = (prop: 'outline_count' | 'outline_overlap_count') =>
    area?.dropOpenMower && (
      <button className={local.link} data-flat onClick={() => area.dropOpenMower!(prop)}>
        {tr('remove')}
      </button>
    );
  const omLine = (key: string, prop: 'outline_count' | 'outline_overlap_count') =>
    area && area.own[key] === undefined && omCount(prop) !== undefined ? (
      <p className={local.source}>
        {tr('From OpenMower, saved in the map: {n}. It applies here instead of the value for all areas.', {n: omCount(prop)!})}{' '}
        {omRemove(prop)}
      </p>
    ) : (
      ownLine(key)
    );

  const blade = typeof global('mower_width') === 'number' ? (global('mower_width') as number) : 0.18;
  // the lane spacing: worked out by the planner, or fixed (from the overlap with the blade, else OpenMower's)
  const auto = effective('lane_spacing_mode') === 'auto' && !layout.gone('lane_spacing_mode');
  const overlap = area?.own.overlap ?? (all.overlap?.stored || os ? all.overlap?.value : undefined);
  const spacingCm = typeof overlap === 'number' ? blade * (1 - overlap) * 100 : toolWidth !== undefined ? toolWidth * 100 : null;
  // the fixed spacing for all areas, for an area with its own
  const allOverlap = all.overlap?.stored || os ? all.overlap?.value : undefined;
  const allSpacingCm = typeof allOverlap === 'number' ? blade * (1 - allOverlap) * 100 : toolWidth !== undefined ? toolWidth * 100 : null;
  const passes = effective('perimeter_passes');
  const autoPasses = all.perimeter_passes?.auto_value;
  // what counts: the area's own, then OpenMower's of the area (it beats the one for all areas), then that one
  const passesShown = area && area.own.perimeter_passes === undefined ? (omCount('outline_count') ?? global('perimeter_passes')) : passes;
  const passesAuto = autoPasses !== undefined && passesShown === autoPasses;
  // the passes round the obstacles: automatic is as many as along the outline
  const autoObstacle = all.obstacle_passes?.auto_value;
  const obstacleAuto = autoObstacle !== undefined && effective('obstacle_passes') === autoObstacle;
  // what the mower's own plan of the area was planned with
  const plannedBy = area?.noEffect ? area.planned : undefined;
  // while the planner picks them: what's set, for all areas or for the area
  const setPasses = area ? (area.own.perimeter_passes ?? omCount('outline_count')) : all.perimeter_passes?.stored ? global('perimeter_passes') : undefined;
  const setObstacle = area ? area.own.obstacle_passes : all.obstacle_passes?.stored ? global('obstacle_passes') : undefined;
  const setSpacing = (area ? area.own.overlap !== undefined : !!all.overlap?.stored) && !auto && spacingCm !== null ? spacingCm / 100 : undefined;
  const count = (v: unknown, automatic: number | undefined) => (typeof v === 'number' && v !== automatic ? String(v) : undefined);
  const inCm = (m: number | undefined) => (m === undefined ? undefined : `${cmText(m)} cm`);
  // the outline passes the lanes reach into: the area's own, OpenMower's of the area, the one for all areas
  const overlapOwn = area ? area.own.lane_overlap_passes : global('lane_overlap_passes');
  const overlapElse = area ? (omCount('outline_overlap_count') ?? global('lane_overlap_passes')) : all.lane_overlap_passes?.default;
  const reach = typeof overlapOwn === 'number' ? overlapOwn : typeof overlapElse === 'number' ? overlapElse : 0;
  // the angle turned further after finished mows: by this step every nth mow (an area's own step: its direction)
  const step = typeof global('angle_increment') === 'number' ? (global('angle_increment') as number) : 0;
  const every = typeof global('angle_increment_every') === 'number' ? (global('angle_increment_every') as number) : 1;
  const steps = planner.angle_steps ?? 0;
  const mows = planner.angle_mows ?? 0;
  const resetAngle = async () => {
    if (!(await ask())) return;
    setState({busy: true});
    try {
      await resetPlannerAngle();
      setState({});
    } catch (e) {
      setState({error: answerError(e)});
    }
  };
  // OpenMower's own turning further off, the planner's is the one to use (it's kept for after a restart like a change
  // in OpenMower's settings)
  const zeroOmIncrement = async () => {
    setState({busy: true});
    try {
      await setOpenMowerParam('mow_angle_increment', 0);
      setState({});
    } catch (e) {
      setState({error: answerError(e)});
    }
  };
  // a direction still stored for all areas, the menu doesn't offer it any more
  const angleForAll = ANGLE_FOR_ALL.filter((k) => all[k]?.stored && all[k].value !== null && all[k].value !== undefined);
  // with the mower's sizes the planner checks its body, the lines are where its middle drove (collision mode): what the
  // lines stand for doesn't matter any more then
  const sized = ['robot_width', 'robot_front', 'robot_rear'].every((k) => (num(k) ?? -1) > 0);
  const collision = has('edge_margin') && sized;
  // how far in from the lines the blade's edge stays on the first outline pass, for the note on the lines
  const first = num('perimeter_offset') ?? 0.5 * blade;
  const width = num('robot_width');
  const strip =
    effective('edges') !== 'hard'
      ? first - 0.5 * blade
      : width === undefined
        ? undefined
        : Math.max(first, 0.5 * width - Math.abs(num('blade_offset') ?? 0)) - 0.5 * blade;
  const spot = effective('turn_on_spot') === true;
  // with OpenMower's slic3r planner the area's OpenMower values count and show above, only its MowBite settings here
  const own = area ? ownSettings(area.own, slic3rPlans(planner) ? {} : (area.openmower ?? {}), all, collision, layout) : [];
  const margins = ownMargins(map, area?.outline);
  // the area as a narrow strip: its switch is there where the mower has it, and to switch it off wherever it's on
  const asStrip = area?.strip;
  const stripSays = asStrip && (stripOn || offersStrip(asStrip.offer)) ? stripNotes(stripOn, asStrip.offer, asStrip.problem, rear) : null;
  const gap = num('bend_max_gap') ?? 0;
  // the styles the planner has the settings for, and the one its settings for all areas make up (null: a mix)
  // (with a planner that picks the lanes itself told apart by the settings it goes by)
  const withoutStyles = noStyles(all);
  const styleKeys = withoutStyles ? [] : Object.keys(STYLES).filter((k) => Object.keys(STYLES[k].by).every((s) => has(s) || (layout.works && !!all[s]?.ignored)));
  const styleNow = styleKeys.length ? styleOf(all) : null;
  // one distance for the edge and the obstacles, while the two are the same
  const sameMargins = num('edge_margin') === num('obstacle_margin');
  const marginOwn = !!area && (area.own.edge_margin !== undefined || area.own.obstacle_margin !== undefined);

  // OpenMower's slic3r planner plans instead of the MowBite Planner
  const slic3r = slic3rPlans(planner);

  // for all areas, at a glance
  const summary = area
    ? null
    : slic3r
      ? [tr("OpenMower's Slic3r planner, with OpenMower's settings")]
      : [
        styleNow ? tr(STYLE_LABELS[styleNow]) : null,
        tr(PATTERN_LABELS[String(global('fill_pattern'))] ?? String(global('fill_pattern') ?? '')),
        layout.active ? tr('passes and spacing picked by the planner') : auto ? tr('spacing automatic') : spacingCm !== null ? tr('{cm} cm apart', {cm: dec(Math.round(spacingCm * 10) / 10)}) : null,
        !layout.active && typeof passes === 'number' ? (passesAuto ? tr('outline passes automatic') : passes === 1 ? tr('1 outline pass') : tr('{n} outline passes', {n: passes})) : null,
        has('edge_margin') ? tr('{cm} cm off the edge', {cm: cmText(global('edge_margin'))}) : null,
        has('body_fit')
          ? global('body_fit')
            ? sized || !has('robot_front')
              ? tr('collision check on')
              : tr('collision check has no effect, no mower dimensions')
            : tr('collision check off')
          : null,
        ].filter(Boolean);

  // for all areas, and for one until its first plan tells
  const layoutPartly = tr('The planner picks the outline passes, passes around obstacles, and lane spacing where it can. Otherwise, your values apply.');
  const layoutRow = !area && layout.works && (
    <Row
      id={LAYOUT_ROW}
      label={tr('Passes and lane spacing')}
      help={tr(
        "The planner decides how many passes the mower makes along the edge and around obstacles, and how far apart the lanes are. This also takes priority over an area's own values. You still set the pattern, direction, and safety distances yourself.",
      )}
      note={
        !layout.on
          ? tr("Your values below and each area's own values apply.")
          : layout.everywhere
            ? tr("The planner picks the outline passes, passes around obstacles, and lane spacing. Your own values aren't currently used, but they stay saved.")
            : layoutPartly
      }
    >
      <Choice
        options={[
          ['planner', tr('Picked by the planner')],
          ['own', tr('Set manually')],
        ]}
        value={layout.on ? 'planner' : 'own'}
        disabled={state.busy}
        onChange={(v) => void save('auto_layout', v === 'planner')}
      />
    </Row>
  );
  const spotField = fieldOf('turn_on_spot', all)!;
  const spotRow = withoutStyles && has('turn_on_spot') && (
    <Row
      label={tr(spotField.label)}
      help={tr(spotField.help)}
      note={
        spot
          ? tr('Also turns on the spot in corners. This can save a little time but is harder on the lawn and wheels.')
          : tr("Only turns on the spot where a curve doesn't fit. This is gentle on the lawn.")
      }
      source={others('turn_on_spot')}
    >
      {either('turn_on_spot', tr(spotField.ways![0]), tr(spotField.ways![1]))}
    </Row>
  );
  const orderField = fieldOf('lane_order', all)!;
  const orderRow = has('lane_order') && (
    <Row
      label={tr(orderField.label)}
      help={tr(orderField.help)}
      note={
        global('lane_order') === 'snake'
          ? tr('Usually gives even stripes. The tight turns are harder on the lawn.')
          : tr('Skips lanes at first and mows them later. The wide turns are gentle on the lawn, but the stripes are less even.')
      }
      source={others('lane_order')}
    >
      {choice('lane_order', orderField.choices!)}
    </Row>
  );

  // the blade the planner spaces the lanes by, never set: its default fits a YardForce, not every mower
  const bladeDefault = !slic3r && !!all.mower_width && !all.mower_width.stored;

  return (
    <div className={local.simple}>
      {!slic3r && <NoSizesWarning />}
      {bladeDefault && !area && (
        <p className={local.note}>
          {tr("The blade is not set in the planner, it plans with {a} cm. Lanes are spaced by it: set your mower's blade in the settings under Mower dimensions.", {
            a: cmText(blade),
          })}
        </p>
      )}
      {area ? (
        <div className={local.summary}>
          <p className={local.line}>{tr('Only for this area. Saved with the map ("Save map"), the preview shows it right away.')}</p>
          {slic3r && (
            <p className={local.line}>
              {tr("Here OpenMower's Slic3r planner plans (Planner for all areas): the area's OpenMower values apply. Its MowBite settings only take effect with the MowBite Planner.")}
            </p>
          )}
          {own.length ? (
            <>
              <p className={[local.line, slic3r ? local.idle : ''].filter(Boolean).join(' ')}>
                {tr('This area sets itself:')}{' '}
                {own.map((o, i) => (
                  <span key={o.key} className={o.idle ? local.idle : undefined}>
                    {i > 0 && ' · '}
                    {o.label}: {o.value}
                    {o.idle && ` (${o.idle})`}
                  </span>
                ))}
              </p>
            </>
          ) : (
            <p className={local.line}>{tr('Same as all areas.')}</p>
          )}
          {layout.active && (
            <p className={local.line}>
              {layout.refused
                ? tr("The planner can't pick the passes and lane spacing here. The values below apply.")
                : layout.any
                  ? tr('The planner picks the passes and lane spacing. You can change that under "Planner for all areas".')
                  : layoutPartly}
            </p>
          )}
          {own.length > 0 && area.clear && (
            <div className={local.inline}>
              <button onClick={area.clear}>{tr('Same as all areas')}</button>
            </div>
          )}
        </div>
      ) : (
        <div className={local.summary}>
          {summary && summary.length > 0 && <p className={local.line}>{summary.join(' · ')}</p>}
          <p className={local.line}>
            {layout.active
              ? tr("Applies to all areas, every change is saved on the mower right away. An area's own values take priority, except for what the planner picks.")
              : tr("Applies to all areas, every change is saved on the mower right away. An area's own values take priority there.")}
            {state.saved && <strong className={local.saved}> ✓ {tr('saved')}</strong>}
          </p>
        </div>
      )}

      {!area && has('planner') && (
        <Section title={tr('Planner')}>
          <Row
            label={tr('Which planner')}
            help={tr(FIELDS.planner.help)}
            note={
              slic3r
                ? tr("OpenMower's Slic3r planner, as without MowBite: OpenMower's outline passes, lane spacing and mow angles, no collision check.")
                : tr('The MowBite Planner, with the settings below.')
            }
          >
            <Choice
              options={[
                ['mowbite', tr('MowBite')],
                ['slic3r', tr('Slic3r (OpenMower)')],
              ]}
              value={slic3r ? 'slic3r' : 'mowbite'}
              disabled={state.busy}
              onChange={(v) => put('planner', v === 'slic3r' ? 'slic3r' : undefined)}
            />
          </Row>
        </Section>
      )}

      {plan}

      {/* with OpenMower's slic3r planner the area's angle and OpenMower's own values count, they come first */}
      {slic3r && area && direction && <Section title={tr('Direction')}>{direction}</Section>}
      {slic3r && area && openmower && (
        <Section title={tr('OpenMower')} note={tr("Empty: OpenMower's value for all areas (mower_params.yaml).")}>
          {openmower}
        </Section>
      )}
      {slic3r && <p className={local.note}>{tr('Only with the MowBite Planner:')}</p>}

      <div className={slic3r ? local.off : local.sections} inert={slic3r}>
        {withoutStyles && !area && (
          <Section title={tr('Passes and turns')}>
            {layoutRow}
            {orderRow}
          </Section>
        )}
        {!area && styleKeys.length > 0 && (
          <Section title={tr('Style')}>
            <Row
              label={tr('How it mows')}
              help={tr('How the mower turns and covers the area, several settings at once. Each one can also be set on its own under More settings.')}
              note={styleNow ? tr(STYLE_NOTES[styleNow]) : tr('Your own mix. The individual settings are under More settings.')}
            >
              <Choice
                options={styleKeys.map((k): [string, string] => [k, tr(STYLE_LABELS[k])])}
                value={styleNow ?? undefined}
                disabled={state.busy}
                onChange={(v) => v && void store(Object.fromEntries(Object.entries(STYLES[v].set).filter(([k]) => has(k))))}
              />
            </Row>
            {layoutRow}
          </Section>
        )}

        <Section title={tr('Pattern')}>
          {has('fill_pattern') && (
            <Row
              label={tr('Pattern')}
              help={tr('How the mower covers the inside of the area, after the outline passes.')}
              note={PATTERN_NOTES[String(effective('fill_pattern'))] ? tr(PATTERN_NOTES[String(effective('fill_pattern'))]) : null}
              source={others('fill_pattern')}
            >
              <Choice
                options={PATTERNS.filter((p) => all.fill_pattern.choices?.includes(p)).map((p) => [p, tr(PATTERN_LABELS[p])])}
                value={value('fill_pattern')}
                like={like(tr(PATTERN_LABELS[String(global('fill_pattern'))] ?? String(global('fill_pattern'))))}
                disabled={state.busy}
                onChange={(v) => void save('fill_pattern', v)}
              />
            </Row>
          )}
          {/* the angle of the second lanes, for all areas */}
          {!area && has('crosshatch_angle') && effective('fill_pattern') === 'crosshatch' && (
            <Row label={tr('Crosshatch angle')} help={tr(FIELDS.crosshatch_angle.help)} note={tr('The second set of lanes is turned this far from the first.')}>
              {numberField('crosshatch', dec(degrees((global('crosshatch_angle') as number) ?? 0)), '90', '°', (text) => {
                const d = parse(text);
                void save('crosshatch_angle', d === null ? undefined : Math.min(90, Math.max(10, d)) * DEG);
              })}
            </Row>
          )}
          {/* (a narrow strip has only the overlap, for how far apart its tracks are) */}
          {(has('lane_spacing_mode') || (!!all.auto_layout && has('overlap'))) && (
            <Row
              label={tr('Lane spacing')}
              help={tr(
                layoutField('lane_spacing_mode', all)?.help ??
                  'How far apart the lanes are. The blade mows a little wider, so neighboring lanes overlap. Automatic: the widest spacing that still leaves nothing standing, fewer lanes and turns.',
              )}
              note={layoutNote(
                'lane_spacing_mode',
                inCm(plannedBy?.lane_spacing),
                inCm(setSpacing),
                auto
                  ? tr(all.auto_layout ? 'The widest spacing allowed.' : 'As wide as possible without leaving grass standing.')
                  : om
                    ? tr('Smaller overlaps more and takes longer. Empty: the spacing set in OpenMower.')
                    : tr("Smaller overlaps more and takes longer. Empty: the planner's overlap for all areas."),
              )}
              source={
                layout.picks('lane_spacing_mode')
                  ? pickedAreas('lane_spacing_mode')
                  : others('lane_spacing_mode') ||
                    (area && area.own.overlap !== undefined && allSpacingCm !== null
                      ? ownLine('overlap', tr('{cm} cm apart', {cm: dec(Math.round(allSpacingCm * 10) / 10)}))
                      : null)
              }
            >
              {!layout.picks('lane_spacing_mode') && (
                <div className={local.inline}>
                  {has('lane_spacing_mode') && (
                    <Choice
                      options={[
                        ['auto', tr('automatic')],
                        ['fixed', tr('Fixed')],
                      ]}
                      value={value('lane_spacing_mode')}
                      like={like(global('lane_spacing_mode') === 'auto' ? tr('automatic') : tr('Fixed'))}
                      disabled={state.busy}
                      onChange={(v) => void save('lane_spacing_mode', v)}
                    />
                  )}
                  {!auto &&
                    has('overlap') &&
                    numberField(
                      'spacing',
                      area && area.own.overlap === undefined ? '' : spacingCm !== null ? dec(Math.round(spacingCm * 10) / 10) : '',
                      spacingCm !== null ? dec(Math.round(spacingCm * 10) / 10) : '',
                      'cm',
                      (text) => {
                        const v = parse(text);
                        if (v === null) return void save('overlap', undefined);
                        void save('overlap', Math.min(0.95, Math.max(0, 1 - v / 100 / blade)));
                      },
                    )}
                </div>
              )}
            </Row>
          )}
        </Section>

        {area ? (
          !slic3r && direction && <Section title={tr('Direction')}>{direction}</Section>
        ) : (
          (has('angle_strategy') || has('angle_increment') || angleForAll.length > 0) && (
            <Section title={tr('Direction')}>
              {has('angle_strategy') && (
                <Row
                  label={tr('Automatic direction')}
                  help={tr(helpOf(FIELDS.angle_strategy, om))}
                  note={`${tr('For areas without their own mow angle:')} ${tr(
                    all.angle_strategy.stored ? (STRATEGY_NOTES[String(global('angle_strategy'))] ?? '') : noOwnStrategy(om).text,
                  )}`}
                  source={areaList(tr('Own direction:'), areasWithDirection(map, all, os))}
                >
                  <Choice
                    options={[
                      ['openmower', tr(noOwnStrategy(om).label)],
                      ...STRATEGIES.filter((c) => all.angle_strategy.choices?.includes(c)).map((c): [string, string] => [c, tr(FIELDS.angle_strategy.choices![c])]),
                    ]}
                    value={all.angle_strategy.stored ? global('angle_strategy') : 'openmower'}
                    disabled={state.busy}
                    onChange={(v) => void save('angle_strategy', v === 'openmower' ? undefined : v)}
                  />
                </Row>
              )}
              {has('angle_increment') && (
                <Row
                  label={tr('Turn further')}
                  help={tr(
                    "So the wheels don't wear tracks into the lawn: after finished mows the lanes are turned a little each time. Within an area's angle range they swing back and forth between its ends, without a range they go around all 180°.",
                  )}
                  note={
                    !step
                      ? tr('Off: the lanes run the same way every time.')
                      : steps > 0
                        ? tr('So far {steps} times, {deg}° in all.', {steps, deg: dec(degrees(steps * step))})
                        : tr('Not turned yet.')
                  }
                  source={others('angle_increment')}
                >
                  <div className={local.inline}>
                    {numberField('turn', dec(degrees(step)), '0', '°', (text) => {
                      const d = parse(text);
                      void save('angle_increment', d === null ? 0 : Math.min(180, Math.max(0, d)) * DEG);
                    })}
                    {has('angle_increment_every') && (
                      <>
                        <span className={local.word}>{tr('each time after')}</span>
                        {numberField('every', String(every), '1', every === 1 ? tr('finished mow') : tr('finished mows'), (text) => {
                          const n = parse(text);
                          void save('angle_increment_every', n === null ? undefined : Math.max(1, Math.round(n)));
                        })}
                      </>
                    )}
                    {steps + mows > 0 && (
                      <button disabled={state.busy} onClick={() => void resetAngle()}>
                        {tr('back to 0°')}
                      </button>
                    )}
                  </div>
                  {!!omIncrement && om && (
                    <span className={local.error}>
                      {tr('OpenMower also keeps turning the angle ({deg}° after every complete mow), the two add up.', {deg: omIncrement})}{' '}
                      <button disabled={state.busy} onClick={() => void zeroOmIncrement()}>
                        {tr("Set to 0 in OpenMower")}
                      </button>
                    </span>
                  )}
                </Row>
              )}
              {angleForAll.length > 0 && (
                <div className={local.row}>
                  <p className={local.error}>
                    {tr('Still saved for all areas: {what}. It changes the direction of every area. This menu no longer offers it (each area has its own angle and direction range).', {
                      what: angleForAll.map((k) => `${tr(FIELDS[k]?.label ?? k)} ${shown(k, all[k].value, all[k])}`).join(', '),
                    })}
                  </p>
                  <div className={local.inline}>
                    <button disabled={state.busy} onClick={() => void store(Object.fromEntries(angleForAll.map((k) => [k, null])))}>
                      {tr('Remove')}
                    </button>
                  </div>
                </div>
              )}
            </Section>
          )
        )}

        <Section
          title={tr('Edge')}
          note={collision ? tr('The lines of the map are where the middle of the mower drove, the real edges are half its width further out.') : null}
        >
          {has('edges') && !collision && (
            <Row
              label={tr('Lines of the map')}
              help={tr('What the lines of your map stand for. Recorded by driving the mower around: "driven along the edge". Drawn on the screen right along a wall or a bed: "the wall itself".')}
              note={
                effective('edges') === 'hard'
                  ? strip !== undefined && strip > 0.005
                    ? tr('No part of the mower goes past them, about {cm} cm stay uncut along them.', {cm: Math.round(strip * 100)})
                    : tr('No part of the mower goes past them.')
                  : tr('The middle of the mower drove them, the blade mows up to them.')
              }
              source={others('edges')}
            >
              <Choice
                options={[
                  ['hard', tr('The wall itself')],
                  ['recorded', tr('Driven along the edge')],
                ]}
                value={value('edges')}
                like={like(global('edges') === 'hard' ? tr('The wall itself') : tr('Driven along the edge'))}
                disabled={state.busy}
                onChange={(v) => void save('edges', v)}
              />
            </Row>
          )}
          {has('perimeter_passes') && (
            <Row
              label={tr('Outline passes')}
              help={tr('How many outline passes the mower drives along the edge first, before it mows the inside. They leave it room to turn at the ends of the lanes. Automatic: as many as the turns need.')}
              note={layoutNote(
                'perimeter_passes',
                plannedBy && String(plannedBy.perimeter_passes),
                count(setPasses, autoPasses),
                passesAuto
                  ? area?.planned !== undefined
                    ? tr('As many as the turns need room for, here {n}.', {n: area.planned.perimeter_passes})
                    : tr('As many as the turns need room for.')
                  : autoPasses !== undefined
                    ? tr('Always this many.')
                    : null,
              )}
              source={
                layout.picks('perimeter_passes')
                  ? area
                    ? area.own.perimeter_passes === undefined && omCount('outline_count') !== undefined && <p className={local.source}>{omRemove('outline_count')}</p>
                    : pickedAreas('perimeter_passes')
                  : area
                    ? omLine('perimeter_passes', 'outline_count')
                    : others('perimeter_passes')
              }
            >
              {!layout.picks('perimeter_passes') && (
                <div className={local.inline}>
                  {autoPasses !== undefined && (
                    <button
                      className={passesAuto ? local.on : undefined}
                      disabled={state.busy || passesAuto}
                      onClick={() =>
                        void save(
                          'perimeter_passes',
                          area && global('perimeter_passes') === autoPasses && omCount('outline_count') === undefined ? undefined : autoPasses,
                        )
                      }
                    >
                      {tr('automatic')}
                    </button>
                  )}
                  {roundsField(
                    'passes',
                    'perimeter_passes',
                    passesAuto || (area && area.own.perimeter_passes === undefined) ? '' : typeof passes === 'number' ? String(passes) : '',
                    typeof passesShown === 'number' && passesShown !== autoPasses ? String(passesShown) : '',
                  )}
                </div>
              )}
            </Row>
          )}
          {has('obstacle_passes') && (
            <Row
              label={tr('Passes around obstacles')}
              help={tr('How many passes the mower drives around each obstacle, independent of the outline passes. Automatic: as many as along the outline. 0: none, the lanes go around the obstacle.')}
              note={layoutNote(
                'obstacle_passes',
                undefined,
                count(setObstacle, autoObstacle),
                obstacleAuto
                  ? tr('As many as along the outline.')
                  : num('obstacle_passes') === 0
                    ? tr('None, the lanes go around the obstacles.')
                    : tr('Always this many.'),
              )}
              source={layout.picks('obstacle_passes') ? pickedAreas('obstacle_passes') : others('obstacle_passes') || ownLine('obstacle_passes')}
            >
              {!layout.picks('obstacle_passes') && (
                <div className={local.inline}>
                  {autoObstacle !== undefined && (
                    <button
                      className={obstacleAuto ? local.on : undefined}
                      disabled={state.busy || obstacleAuto}
                      onClick={() => void save('obstacle_passes', area && global('obstacle_passes') === autoObstacle ? undefined : autoObstacle)}
                    >
                      {tr('automatic')}
                    </button>
                  )}
                  {roundsField(
                    'obstaclePasses',
                    'obstacle_passes',
                    obstacleAuto || (area && area.own.obstacle_passes === undefined) ? '' : typeof num('obstacle_passes') === 'number' ? String(num('obstacle_passes')) : '',
                    typeof global('obstacle_passes') === 'number' && global('obstacle_passes') !== autoObstacle ? String(global('obstacle_passes')) : '',
                  )}
                </div>
              )}
            </Row>
          )}
          {has('perimeter_direction') && (
            <Row
              label={tr('Direction of the passes')}
              help={tr(FIELDS.perimeter_direction.help)}
              note={
                effective('perimeter_direction') === 'auto'
                  ? tr(recordedFirst ? 'The outermost pass the way the edge was recorded, the others the way the mower is facing now.' : 'The way the mower is facing now.')
                  : effective('perimeter_direction') === 'random'
                    ? tr(
                        recordedFirst
                          ? 'The outermost pass the way the edge was recorded, the others either way, chosen again after every finished mow.'
                          : 'Either way, chosen again after every finished mow.',
                      )
                    : tr('Always this way around.')
              }
              source={others('perimeter_direction') || ownLine('perimeter_direction')}
            >
              {choice('perimeter_direction', FIELDS.perimeter_direction.choices!)}
            </Row>
          )}
          {/* shown also while the planner goes without it, with why */}
          {all[LOOP]?.settable && (
            <Row
              label={tr(FIELDS[LOOP].label)}
              help={tr(FIELDS[LOOP].help)}
              note={
                !area && all[LOOP].ignored
                  ? recordedLoopNote(String(all[LOOP].ignored))
                  : effective(LOOP) === true
                    ? recordedLoopMeans()
                    : null
              }
              source={others(LOOP) || ownLine(LOOP)}
            >
              {toggle(LOOP)}
            </Row>
          )}
        </Section>

        {(stripSays || has('turn_radius') || has('body_fit') || backOut || bladeOver || has('edge_margin') || has('obstacle_margin')) && (
          <Section title={tr('Turns and distance')}>
            {stripSays && (
              <Row
                label={tr(FIELDS.drive.label)}
                help={tr(FIELDS.drive.help)}
                note={stripSays.note}
                source={
                  stripSays.box.length > 0 && (
                    <div className={local.warning}>
                      {stripSays.box.map((text) => (
                        <p key={text}>
                          <WithObstaclesLink text={text} />
                        </p>
                      ))}
                    </div>
                  )
                }
              >
                <label className={local.switch}>
                  <Switch
                    aria-label={tr(FIELDS.drive.label)}
                    checked={stripOn}
                    disabled={!stripOn && asStrip?.offer !== 'yes'}
                    onChange={(on) => area?.set('drive', on ? STRIP : undefined)}
                  />
                  <span>{stripOn ? tr('on') : tr('off')}</span>
                </label>
              </Row>
            )}
            {has('turn_radius') && (
              <Row
                label={tr(fieldOf('turn_radius', all)!.label)}
                help={tr(
                  layoutField('turn_radius', all)?.help ??
                    "Radius of the turns at the ends of the lanes. No other curve is tighter either, not in turns, loops or drives. Where a curve this wide doesn't fit, the mower turns on the spot. The tighter a curve, the slower the inner wheel turns. At the tightest it stands still or turns backward and tears up the lawn. At half the track width of the drive wheels the inner wheel just stands still, so take a little more.",
                )}
                note={tr('Larger is gentler on the lawn, needs more room at the edge.')}
                source={others('turn_radius') || ownLine('turn_radius')}
              >
                {cmField('turn_radius', 300)}
              </Row>
            )}
            {has('body_fit') && (
              <Row
                label={tr('Collision check')}
                help={tr(
                  'Every plan is checked against the mower’s body. Where it would stick out past a real edge or into an obstacle (a turn, a loop in a tight spot), the mower drives there another way and leaves a little out where nothing fits. The places show on the map with the plan. Off: the plan stays as it is, the distances still apply.',
                )}
                note={
                  effective('body_fit') === false
                    ? tr('Off: the plan stays as it is.')
                    : sized || !has('robot_front')
                      ? tr('Where the body would stick out, it drives another way.')
                      : tr('No effect yet: the planner has no mower dimensions.')
                }
                source={others('body_fit')}
              >
                {toggle('body_fit')}
              </Row>
            )}
            {backOut && (
              <Row
                label={tr(FIELDS.back_out.label)}
                help={tr(helpOf(FIELDS.back_out, !os))}
                note={
                  all.back_out.ignored
                    ? backOutNote(String(all.back_out.ignored))
                    : effective('back_out') === false
                      ? tr('It turns only where it has room for it; where not, the end of the lane stays unmowed.')
                      : os
                        ? tr("Where it can't turn at the end of a lane, it backs out.")
                        : tr("Where it can't turn at the end of a lane, it backs out. The blade keeps running.")
                }
              >
                {toggle('back_out')}
              </Row>
            )}
            {bladeOver && (
              <Row label={tr(FIELDS[BLADE_OVER].label)} help={tr(FIELDS[BLADE_OVER].help)}>
                {toggle(BLADE_OVER)}
              </Row>
            )}
            {(has('edge_margin') || has('obstacle_margin')) && (
              <Row
                label={tr('Safety distance')}
                help={tr(
                  'How far the mower keeps its whole body off the real edge and off obstacles. More is safer along walls and beds, less mows closer. Each of the two can be set on its own under More settings, an obstacle can have its own in the editor.',
                )}
                note={
                  !sameMargins
                    ? tr('Edge {a} cm, obstacles {b} cm. A value here sets both, each one on its own under More settings.', {
                        a: cmText(num('edge_margin')),
                        b: cmText(num('obstacle_margin')),
                      })
                    : sized || !has('robot_front')
                      ? tr('The mower keeps its whole body this far from edges and obstacles.')
                      : tr('For the body only once the planner has the mower dimensions.')
                }
                source={
                  <>
                    {area
                      ? marginOwn && (
                          <p className={local.source}>
                            {tr('Own value for this area, all areas: {value}.', {value: `${cmText(global('edge_margin'))} cm`})}{' '}
                            <button className={local.link} data-flat onClick={() => void saveMany({edge_margin: undefined, obstacle_margin: undefined})}>
                              {tr('like all areas')}
                            </button>
                          </p>
                        )
                      : others('edge_margin') || others('obstacle_margin')}
                    {areaList(area ? tr('These obstacles here keep their own distance instead:') : tr('These keep their own distance instead:'), margins)}
                  </>
                }
              >
                {numberField('margin', !sameMargins || (area && !marginOwn) ? '' : cmText(num('edge_margin')), sameMargins ? cmText(global('edge_margin')) : '', 'cm', (text) => {
                  const v = parse(text);
                  if (v === null && !area) return;
                  const m = v === null ? undefined : Math.min(100, Math.max(0, v)) / 100;
                  void saveMany({edge_margin: m, obstacle_margin: m});
                })}
              </Row>
            )}
          </Section>
        )}

        {!area && has('leftovers_auto') && (
          <Section title={tr('Leftovers')}>
            <Row
              label={tr('Mow the leftovers automatically')}
              help={tr(
                'After a finished mow the planner checks the real track for what was left and sends the mower out once more for it. The same switch is in the settings.',
              )}
              note={tr(
                "It goes out again by itself if more than 0.3 m² it can reach was left, at most 15 minutes after the end, otherwise not at all. Not in the rain or with an emergency stop. It doesn't wait for daylight: after a mow that ended at dusk it goes out in the dark.",
              )}
            >
              {toggle('leftovers_auto', !!leftovers, (v) => void store({leftovers_auto: v}, () => setLeftoversAuto(v)))}
            </Row>
          </Section>
        )}

        {/* everything else folded away, each setting on its own, also the ones the style sets */}
        <details className={local.expert}>
          <summary>{tr('More settings (expert)')}</summary>
          <div className={local.expertBody}>
            {(has('headland_turns') || has('narrow_parts') || has('split_zones') || has('mop_up')) && (
              <Section title={tr('Pattern')}>
                {has('headland_turns') && (
                  <Row
                    label={tr('Clean stripes')}
                    help={tr(
                      'In the field of lanes the mower only drives straight along the lanes, it turns and crosses on the outline passes. The stripes stay clean, it takes about a quarter longer.',
                    )}
                    note={
                      effective('headland_turns')
                        ? tr('Turns only along the edge, about a quarter longer. With few outline passes the edge is too narrow for loops, so it turns on the spot there. More passes mean less of that.')
                        : tr('Turns at the end of every lane.')
                    }
                    source={others('headland_turns')}
                  >
                    {toggle('headland_turns')}
                  </Row>
                )}
                {/* only with clean stripes and the mower's sizes, the planner leaves it out otherwise */}
                {has('headland_corners') && effective('headland_turns') === true && sized && (
                  <Row
                    label={tr('Corners along the edge')}
                    help={tr('How the drives along the outline passes take their corners: in a curve, gentle on the lawn, or sharp with a turn on the spot.')}
                    note={effective('headland_corners') === 'sharp' ? tr('Sharp: it turns on the spot at the corners.') : tr('Rounded: the corners are driven in a curve.')}
                    source={others('headland_corners')}
                  >
                    {choice('headland_corners', {rounded: 'Rounded', sharp: 'Sharp'})}
                  </Row>
                )}
                {has('narrow_parts') && (
                  <Row
                    label={tr('Narrow parts')}
                    help={tr(FIELDS.narrow_parts.help)}
                    note={
                      effective('narrow_parts') === 'loops'
                        ? tr('Where lanes have no room to turn, the outline passes continue further in until everything is mowed.')
                        : tr('Lanes even where they hardly have room to turn.')
                    }
                    source={others('narrow_parts')}
                  >
                    {choice('narrow_parts', FIELDS.narrow_parts.choices!)}
                  </Row>
                )}
                {has('split_zones') && (
                  <Row
                    label={tr('Parts with their own direction')}
                    help={tr(fieldOf('split_zones', all)!.help)}
                    note={
                      effective('fill_pattern') !== 'lanes' || (effective('headland_turns') && !layout.unused('headland_turns'))
                        ? withoutStyles
                          ? tr('No effect with crosshatch or rings.')
                          : tr('No effect with crosshatch, rings or clean stripes.')
                        : effective('split_zones')
                          ? tr('A part that is better mowed another way gets lanes in its own direction, where that saves lanes.')
                          : tr('Off: one direction for the whole area.')
                    }
                    source={others('split_zones')}
                  >
                    {toggle('split_zones')}
                  </Row>
                )}
                {/* only with the mower's sizes, the planner leaves it out otherwise */}
                {has('mop_up') && sized && (
                  <Row
                    label={tr('Fill gaps in the plan')}
                    help={tr(FIELDS.mop_up.help)}
                    note={
                      effective('mop_up')
                        ? tr('At the end, a short lane over the biggest unmowed leftovers, a little more driving.')
                        : tr('The plan ends after its lanes and outline passes.')
                    }
                    source={others('mop_up')}
                  >
                    {toggle('mop_up')}
                  </Row>
                )}
              </Section>
            )}
            {(has('lane_overlap_passes') || has('lane_overlap_limit') || has('perimeter_order') || has('edge_margin')) && (
              <Section title={tr('Edge')}>
                {has('lane_overlap_passes') && effective('fill_pattern') !== 'concentric' && (
                  <Row
                    label={tr('Overlapping passes')}
                    help={tr(
                      'How many outline passes the lanes reach into: they start that many passes further out, so nothing stays standing between the passes and the lanes. Not with rings.',
                    )}
                    note={
                      reach === 0
                        ? tr('The lanes start after the last outline pass.')
                        : reach === 1
                          ? tr('The lanes reach 1 pass further out.')
                          : tr('The lanes reach {n} passes further out.', {n: reach})
                    }
                    source={area ? omLine('lane_overlap_passes', 'outline_overlap_count') : others('lane_overlap_passes')}
                  >
                    {roundsField(
                      'overlapPasses',
                      'lane_overlap_passes',
                      typeof overlapOwn === 'number' ? String(overlapOwn) : '',
                      typeof overlapElse === 'number' ? String(overlapElse) : '0',
                    )}
                  </Row>
                )}
                {has('lane_overlap_limit') && effective('fill_pattern') !== 'concentric' && (
                  <Row
                    label={tr('Turns stay within the overlap')}
                    help={tr(FIELDS.lane_overlap_limit.help)}
                    note={
                      effective('lane_overlap_limit')
                        ? tr('Lanes and turns go no further out than the overlapping passes, with more turning on the spot instead.')
                        : tr('Off: the turns take the room they need in the outline passes.')
                    }
                    source={others('lane_overlap_limit') || ownLine('lane_overlap_limit')}
                  >
                    {toggle('lane_overlap_limit')}
                  </Row>
                )}
                {has('perimeter_order') && (
                  <Row
                    label={tr('Outline passes first or last')}
                    help={tr(FIELDS.perimeter_order.help)}
                    note={
                      effective('perimeter_order') === 'last'
                        ? tr('Last: the outline passes mow over the marks the turns leave at the edge.')
                        : tr('First: the lanes come after them.')
                    }
                    source={others('perimeter_order')}
                  >
                    {choice('perimeter_order', FIELDS.perimeter_order.choices!)}
                  </Row>
                )}
                {has('edge_margin') && (
                  <Row
                    label={tr('Safety distance to the edge')}
                    help={tr('How far the mower keeps its whole body off the real edge, everywhere. More is safer along walls and beds, less mows closer.')}
                    note={sized || !has('robot_front') ? tr('The body stays this far from the real edge.') : tr('For the body only once the planner has the mower dimensions.')}
                    source={others('edge_margin') || ownLine('edge_margin')}
                  >
                    {cmField('edge_margin')}
                  </Row>
                )}
              </Section>
            )}
            {(has('obstacle_margin') || has('bend_max_gap') || (!area && has('nested_areas'))) && (
              <Section title={tr('Obstacles')}>
                {has('obstacle_margin') && (
                  <Row
                    label={tr('Safety distance to obstacles')}
                    help={tr('How far the mower keeps its body from obstacles, unmowed areas and inactive areas. An obstacle can have its own distance in the editor, which then applies there.')}
                    source={
                      <>
                        {others('obstacle_margin') || ownLine('obstacle_margin')}
                        {areaList(area ? tr('These obstacles here keep their own distance instead:') : tr('These keep their own distance instead:'), margins)}
                      </>
                    }
                  >
                    {cmField('obstacle_margin')}
                  </Row>
                )}
                {has('bend_max_gap') && (
                  <Row
                    label={tr('Lanes around obstacles')}
                    help={tr(FIELDS.bend_max_gap.help)}
                    note={
                      gap > 0
                        ? tr('A lane goes around obstacles up to {m} m long, the area isn’t split there.', {m: meters(gap)})
                        : tr('Off: an obstacle splits the lanes, the parts are mowed one after another.')
                    }
                    source={others('bend_max_gap') || ownLine('bend_max_gap')}
                  >
                    {mField('bend_max_gap', 20)}
                  </Row>
                )}
                {!area && has('nested_areas') && (
                  <Row
                    label={tr('Areas inside areas')}
                    help={tr(FIELDS.nested_areas.help)}
                    note={
                      global('nested_areas')
                        ? tr('A mowing area inside another is driven around and gets its own plan.')
                        : tr('Off: the bigger area mows over one inside it.')
                    }
                  >
                    {toggle('nested_areas')}
                  </Row>
                )}
              </Section>
            )}
            {(has('turn_on_spot') || has('turn_radius_auto') || has('spin_margin')) && (
              <Section title={tr('Turns')}>
                {spotRow}
                {!withoutStyles && has('turn_on_spot') && (
                  <Row
                    label={tr('Turning')}
                    help={tr(
                      'Where a plain curve doesn’t fit (at the end of a lane, on the way into one), the mower drives a loop, gentle on the lawn, or turns on the spot, about 14 % quicker but the wheels may scuff the lawn. Curves that fit stay curves.',
                    )}
                    note={spot ? tr('On the spot: quicker, harder on the lawn.') : tr('In a loop: gentle on the lawn.')}
                    source={others('turn_on_spot')}
                  >
                    {either('turn_on_spot', tr('In a loop'), tr('On the spot'))}
                  </Row>
                )}
                {has('turn_radius_auto') && (
                  <Row
                    label={tr('Turn radius automatic')}
                    help={tr(FIELDS.turn_radius_auto.help)}
                    note={
                      effective('turn_radius_auto')
                        ? tr('The planner picks the radius of each turn, at least the turn radius above.')
                        : tr('Off: every turn with the turn radius.')
                    }
                    source={others('turn_radius_auto') || ownLine('turn_radius_auto')}
                  >
                    {toggle('turn_radius_auto')}
                  </Row>
                )}
                {has('spin_margin') && (
                  <Row
                    label={tr('Extra distance when turning')}
                    help={tr(
                      'When turning on the spot and in the turns between the lanes, the mower keeps its body this much further from the edge and obstacles, because it often strays a little there. Outline passes, lanes and drives keep the normal distances.',
                    )}
                    note={tr('On top of the distances to the edge and to obstacles.')}
                    source={others('spin_margin') || ownLine('spin_margin')}
                  >
                    {cmField('spin_margin')}
                  </Row>
                )}
              </Section>
            )}
            {(has('route_order') || (!area && has('transit_edge_distance'))) && (
              <Section title={tr('Drives between the parts')}>
                {has('route_order') && (
                  <Row
                    label={tr('Order of the parts')}
                    help={tr(FIELDS.route_order.help)}
                    note={
                      effective('route_order') === 'optimized'
                        ? tr('The order with the shortest drives between the parts. Planning takes a little longer.')
                        : tr('The closest part not mowed yet comes next.')
                    }
                    source={others('route_order')}
                  >
                    {choice('route_order', FIELDS.route_order.choices!)}
                  </Row>
                )}
                {!area && has('transit_edge_distance') && (
                  <Row
                    label={tr('Distance of the drives to edges')}
                    help={tr(FIELDS.transit_edge_distance.help)}
                    note={
                      (num('transit_edge_distance') ?? 0) > 0
                        ? tr('Drives keep this far from walls and beds where it adds hardly any detour.')
                        : tr('Off: drives take the shortest way.')
                    }
                  >
                    {mField('transit_edge_distance', 5)}
                  </Row>
                )}
              </Section>
            )}
            {expert}
          </div>
        </details>
      </div>

      {state.error && <span className={local.error}>{state.error}</span>}
      {asking?.key === LOOP && <AskSheet {...recordedLoopWarning()} yes={tr('Turn on')} onYes={() => void save(LOOP, asking.v)} onClose={() => setAsking(null)} />}
      {asking?.key === BLADE_OVER && (
        <AskSheet
          title={tr('Let the blade reach over paths?')}
          lines={[bladeReachText(all[BLADE_OVER])]}
          yes={tr('Turn on')}
          onYes={() => void save(BLADE_OVER, asking.v)}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.key === 'body_fit' && (
        <AskSheet
          title={tr('Turn the collision check off?')}
          lines={[tr('Plans are then no longer adjusted: in tight spots and in turns the mower can stick out past a real edge or into an obstacle with the blade running.')]}
          yes={tr('Turn off')}
          onYes={() => void save('body_fit', asking.v)}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.key === 'planner' && (
        <AskSheet
          title={tr("Plan with OpenMower's Slic3r planner?")}
          lines={[
            tr('It plans without the collision check and without the safety distances set here.'),
            tr('Plans are then no longer adjusted: in tight spots and in turns the mower can stick out past a real edge or into an obstacle with the blade running.'),
          ]}
          yes={tr('Switch')}
          onYes={() => void save('planner', asking.v)}
          onClose={() => setAsking(null)}
        />
      )}
      {sheet}
    </div>
  );
}
