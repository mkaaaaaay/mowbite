import type {MapArea, MowerMap, Point} from '@/hooks/useMowerMap';
import {numParam, type MowerParams} from '@/hooks/useMowerParams';
import type {PastJob} from '@/hooks/useMowHistory';
import {useLastRun} from '@/hooks/useMowerTrack';
import {areaPlanRequest, mowerPlan, planAsker, planRefusal, type PlanRefusal, type PlanRequest} from '@/lib/areaPlan';
import {angleChangedSince} from '@/lib/backups';
import {lanesBeside, measuredStripeAngle, stripeAngleDiff} from '@/lib/mowDirection';
import {mowAroundHoles, nestedAreas} from '@/lib/mowAround';
import {linkStripes, mowPlan, ownCount, type MowPlan, type PlanChosen} from '@/lib/mowPlan';
import {slic3rPlans, usePlannerSettings} from '@/lib/mowerBody';
import {osSpacing, usePlatform} from '@/lib/mowerOs';
import {isStrip, stripOffer, stripProblem} from '@/lib/narrowStrip';
import {layoutOf} from '@/lib/plannerLayout';
import {plannerAngle} from '@/lib/plannerOwn';
import {laneDirection, longestEdgeAngle, type PlannerEstimateInput} from '@/lib/plannerEstimate';
import {showWait} from '@/lib/plannerProgress';
import {usePlannerEstimate} from '@/lib/usePlannerEstimate';
import {angleInRange, autoMowAngle} from '@/lib/mowStripes';
import {PARAM} from '@/lib/openmower';
import {dropPlanDuration, savePlanDuration} from '@/lib/planDurations';
import {length} from '@/lib/planProgress';
import {dayDateYear} from '@/lib/dates';
import {useEffect, useMemo, useRef, useState} from 'react';
import {DEG} from './editing';
import type {AngleMismatch} from './MowSettings';

// plans the mower worked out, by what was asked and what else they depend on: an area picked again, an angle tried
// before or an area worked out ahead (see prefetching below) is there at once
const PLANS = new Map<string, {plan: MowPlan | null; refused?: PlanRefusal}>();
const KEEP_PLANS = 40;
function remember(key: string, plan: MowPlan | null, refused?: PlanRefusal) {
  PLANS.delete(key);
  PLANS.set(key, {plan, refused});
  if (PLANS.size > KEEP_PLANS) PLANS.delete(PLANS.keys().next().value!);
}
// the saved map's version: the planner reads where an area lies from it
const mapVersions = new WeakMap<object, number>();
let mapCount = 0;
const mapVersion = (map: object | null) => {
  if (!map) return 0;
  if (!mapVersions.has(map)) mapVersions.set(map, ++mapCount);
  return mapVersions.get(map)!;
};

// saved: asked for the area as saved, its plan says how long the area takes. way: which of its settings count (wayOf)
type PlanJob = {areaId: string | null; key: string; cacheKey: string; angleKey: string; saved: boolean; way: string};
// what the planner last planned an area with (the lane spacing it picked) and the settings that plan didn't go by, for
// the estimate and the menu until it's asked again
const CHOSEN = new Map<string, PlanChosen & {noEffect?: string[]; way: string}>();

// the direction of the last mow in an outline by its track, null for none: newest stretch first, a job that got
// interrupted can resume with different settings. the last one worked out is kept, it's asked for with every degree the
// angle is turned
let lastAsked: {jobs: PastJob[]; outline: Point[]; margin: number; mow: {angleDeg: number; at: number} | null} | null = null;
function lastMowIn(jobs: PastJob[], outline: Point[], margin: number) {
  if (lastAsked?.jobs !== jobs || lastAsked.outline !== outline || lastAsked.margin !== margin)
    lastAsked = {jobs, outline, margin, mow: findLastMow(jobs, outline, margin)};
  return lastAsked.mow;
}
function findLastMow(jobs: PastJob[], outline: Point[], margin: number) {
  for (const job of jobs) {
    for (const seg of [...job.segments].reverse()) {
      const m = measuredStripeAngle([seg], outline, margin);
      if (m) return {angleDeg: m.angleDeg, at: job.timestamp};
    }
  }
  return null;
}

// The mowing plan shown for the selected area: the mower's own when it offers one (mowing.plan, also for unsaved
// changes), otherwise worked out here like its planner does. Plus the angle it really mows at and whether the last
// real mow went another way.
export function useMowPlan({
  params,
  liveMap,
  shownMap,
  selectedAreaId,
  pastJobs,
  areaProps,
  showStripes,
  previewCorrection,
  draggingPoint,
}: {
  params: MowerParams;
  liveMap: MowerMap | null;
  // the map as shown, with a points reduction preview
  shownMap: MowerMap | null;
  selectedAreaId: string | null;
  pastJobs: PastJob[] | null;
  areaProps: Set<string>;
  showStripes: boolean;
  // extra rotation for the preview when the mower drives differently than calculated
  previewCorrection: number;
  draggingPoint: boolean;
}) {
  // the MowBite Planner's settings, when the mower has it: the estimate then follows its rules. With OpenMower's slic3r
  // planner switched on in it they don't count, the plan is OpenMower's then
  const plannerSettings = usePlannerSettings();
  // MowBite OS has no tool_width, the planner's blade and overlap make the spacing (numParam would give mower_logic's
  // default for the missing one)
  const platform = usePlatform();
  const os = platform === 'os';
  const om = platform === 'om';
  const toolWidth = (os ? osSpacing(plannerSettings?.settings) : undefined) ?? numParam(params, PARAM.toolWidth);
  const planner = slic3rPlans(plannerSettings) ? null : plannerSettings;
  // a planner setting for the area: its own (planner property), else the one for all areas
  const plannerValue = (area: MapArea | null, key: string): unknown => {
    const own = area?.properties.planner ?? {};
    return key in own ? own[key] : planner?.settings[key]?.value;
  };
  const plannerNumber = (area: MapArea | null, key: string, fallback = 0): number => {
    const v = plannerValue(area, key);
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  };
  const angleOffset = numParam(params, PARAM.mowAngleOffset) ?? 0;
  const offsetIsAbsolute = params[PARAM.mowAngleOffsetIsAbsolute] === true;
  const angleIncrement = numParam(params, PARAM.mowAngleIncrement) ?? 0;
  const shownArea = shownMap?.areas.find((a) => a.id === selectedAreaId) ?? null;
  const isMowArea = shownArea?.properties.type === 'mow';
  // a mowing area set to mowable: false gets no plan, it's only driven across
  // while the angle is being changed and a moment after, the stripes show up even when switched off, and for an
  // area that isn't mowed too
  const [angleEditing, setAngleEditing] = useState(false);
  const angleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // moving: right now, for the estimate that follows the slider without waiting for the mower. the map as it was before
  const [stillMap, setStillMap] = useState<MowerMap | null>(null);
  const angleMoving = stillMap !== null;
  const movingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touchAngle = () => {
    setAngleEditing(true);
    setStillMap((still) => still ?? shownMap);
    clearTimeout(angleTimer.current);
    clearTimeout(movingTimer.current);
    angleTimer.current = setTimeout(() => setAngleEditing(false), 3000);
    movingTimer.current = setTimeout(() => setStillMap(null), 700);
  };
  // what waits meanwhile still has the map from before: a tap or a key elsewhere brings it up to date first, else it
  // would put the old angle back
  useEffect(() => {
    if (!angleMoving) return;
    const events = ['pointerdown', 'keydown', 'click'];
    const catchUp = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest('[data-turns]'))) setStillMap(null);
    };
    events.forEach((name) => window.addEventListener(name, catchUp, true));
    return () => events.forEach((name) => window.removeEventListener(name, catchUp, true));
  }, [angleMoving]);
  // an inactive area isn't mowed either
  const mowed = shownArea?.properties.mowable !== false && shownArea?.properties.active !== false;
  const planned = isMowArea && (mowed || angleEditing);
  const stripesOn = showStripes || angleEditing;
  // a narrow strip: only the planner's own plan shows, never an estimate (without the planner the setting doesn't count)
  const strip = planner !== null && isStrip(shownArea?.properties.planner);

  // the angle mower_logic asks the planner for, see MowingBehavior.cpp: the area's own (or its outline's) and
  // mow_angle_offset
  const askedAngle = (area: {properties: {angle?: number}; outline: Point[]}) =>
    offsetIsAbsolute ? angleOffset * DEG : (area.properties.angle ?? autoMowAngle(area.outline)) + angleOffset * DEG;
  // the angle the planner actually gets, within the area's range
  const plannedAngle = (area: {properties: {angle?: number; angle_min?: number; angle_max?: number}; outline: Point[]}) =>
    angleInRange(askedAngle(area), area.properties.angle_min, area.properties.angle_max);
  // the MowBite Planner turns the lanes further after finished mows: by the area's step or the one for all areas, as
  // often as it counted (angle_steps)
  const turnStep = (area: MapArea | null) => plannerNumber(area, 'angle_increment');
  // the angle the planner plans the area with itself (lib/plannerOwn) and what it adds to any
  const globalAngle = planner?.settings.angle?.value;
  const byPlanner =
    planner && shownArea
      ? plannerAngle(shownArea.properties.planner ?? {}, shownArea.properties.angle, typeof globalAngle === 'number' ? globalAngle : null, !!planner.own_angle, os)
      : undefined;
  const turnedOn = (planner?.angle_steps ?? 0) * turnStep(shownArea);
  const plannerAdds = plannerNumber(shownArea, 'angle_offset') + turnedOn;

  // check against the last real mow here, a leftover angle increment in checkpoint.bag isn't
  // published anywhere and rotates everything. saved area, not the edited one. Only on OpenMower, MowBite OS sends no angle
  const savedArea = liveMap?.areas.find((a) => a.id === selectedAreaId);
  // turning further on purpose, the last mow went another way than the next one does
  const turning = !!planner && ((planner.angle_steps ?? 0) > 0 || turnStep(savedArea ?? null) !== 0);
  // the MowBite Planner picks the direction itself (an angle or a strategy of the area's, or the one for all areas when
  // the area has no angle of its own): OpenMower's angle isn't the one to compare with then
  const ownSaved = savedArea?.properties.planner;
  const plannerPicks = !!planner && plannerAngle(ownSaved ?? {}, savedArea?.properties.angle, null, !!planner.own_angle, false) !== undefined;
  const compares = om && savedArea?.properties.type === 'mow' && !turning && !plannerPicks;
  const passes = ownCount(savedArea?.properties.outline_count) ?? numParam(params, PARAM.outlineCount) ?? 0;
  const margin = passes * (toolWidth ?? 0.2) + 0.2;
  const lastMow = compares && pastJobs ? lastMowIn(pastJobs, savedArea.outline, margin) : null;
  let mismatch: AngleMismatch | null = null;
  if (lastMow && savedArea) {
    const planned = (((plannedAngle(savedArea) / DEG) % 180) + 180) % 180;
    const diff = stripeAngleDiff(planned, lastMow.angleDeg);
    if (Math.abs(diff) > 8) {
      mismatch = {
        measured: lastMow.angleDeg,
        planned,
        diff,
        date: dayDateYear(new Date(lastMow.at * 1000)),
        since: lastMow.at,
      };
    }
  }
  // not a leftover in checkpoint.bag if the angle got changed on purpose since that mow: a backup from after it
  // (made before a save) has a different one
  const mismatchKey = mismatch && savedArea ? `${savedArea.id} ${mismatch.since} ${savedArea.properties.angle}` : '';
  const [changedOnPurpose, setChangedOnPurpose] = useState<string | null>(null);
  useEffect(() => {
    if (!mismatchKey) return;
    const [id, since, angle] = mismatchKey.split(' ');
    let alive = true;
    void angleChangedSince(id, Number(since), angle === 'undefined' ? undefined : Number(angle)).then(
      (changed) => alive && changed && setChangedOnPurpose(mismatchKey),
    );
    return () => {
      alive = false;
    };
  }, [mismatchKey]);
  if (mismatchKey && changedOnPurpose === mismatchKey) mismatch = null;
  const effectiveAngle = shownArea ? plannedAngle(shownArea) + (mismatch ? previewCorrection : 0) * DEG : 0;

  // the real plan from the mower when it offers one, for the area as it is in the editor right now (saved or not)
  const nestedOn = (area: MapArea | null) => plannerValue(area, 'nested_areas') === true;
  // the obstacles the plan goes round: the map's, the don't mow areas with mow_around, the mowing areas lying in it
  // with nested_areas (they get their own plan)
  const obstaclesFor = (area: MapArea, map: MowerMap) => [
    ...map.areas.filter((a) => a.properties.type === 'obstacle' && a.properties.active !== false && a.outline.length > 2).map((a) => a.outline),
    ...(areaProps.has('mow_around') ? mowAroundHoles(area, map.areas) : []),
    ...(nestedOn(area) ? nestedAreas(area, map.areas) : []),
  ];
  // the area as saved, obstacles and all: the planner knows where it lies then (the docking station it starts from,
  // the lawns next to it, the areas to keep out of)
  const unchanged = useMemo(() => {
    if (!shownArea || !shownMap || !savedArea || !liveMap) return false;
    return (
      JSON.stringify(savedArea.outline) === JSON.stringify(shownArea.outline) &&
      JSON.stringify(obstaclesFor(savedArea, liveMap)) === JSON.stringify(obstaclesFor(shownArea, shownMap))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownArea, shownMap, savedArea, liveMap, areaProps, planner]);
  // what the mower is asked for an area (lib/areaPlan): by its id while it's as saved, with its values as edited
  const requestFor = (area: MapArea, map: MowerMap, asSaved: boolean): PlanRequest =>
    areaPlanRequest(area, liveMap?.areas.find((a) => a.id === area.id)?.properties, asSaved, !!planner, () => obstaclesFor(area, map));
  // (a strip is asked for with the plan hidden too: its switch says when there's none)
  const planRequest = useMemo((): PlanRequest | null => {
    // the planner's settings first (nested_areas changes the obstacles), not one plan before them and one after
    if (!(stripesOn || strip) || !planned || !shownArea || !shownMap || planner === undefined) return null;
    return requestFor(shownArea, shownMap, unchanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stripesOn, strip, planned, shownArea, shownMap, areaProps, planner, unchanged, liveMap]);
  // what else a plan depends on: the planner's settings and how far it turned the lanes after finished mows (OpenMower
  // doesn't say how far it did, with mow_angle_increment the last mow stands for it), the mower's mowing settings, the
  // saved map
  const lastRun = useLastRun();
  // (none while it mows, the one before counts on: the plans stay)
  const [runBefore, setRunBefore] = useState(lastRun);
  if (lastRun !== null && lastRun !== runBefore) setRunBefore(lastRun);
  const turned = angleIncrement ? (lastRun ?? runBefore) : null;
  const contextKey = useMemo(
    () =>
      JSON.stringify([
        planner ? [Object.entries(planner.settings).map(([k, v]) => [k, v.value]), planner.angle_steps, planner.finished_mows] : turned,
        params,
        mapVersion(liveMap),
      ]),
    [planner, turned, params, liveMap],
  );
  const planKey = useMemo(() => (planRequest ? JSON.stringify(planRequest) : ''), [planRequest]);
  // the same for the area as saved (only the MowBite Planner's plans say how long they take)
  const savedKey = useMemo(
    () => (planner && savedArea && liveMap ? JSON.stringify(requestFor(savedArea, liveMap, true)) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planner, savedArea, liveMap],
  );
  // the angle a plan is for: the mower's answer for another one has the stripes the wrong way
  const angleKey = planRequest
    ? JSON.stringify([
        planRequest.angle,
        planRequest.angle_min,
        planRequest.angle_max,
        ...['angle', 'angle_strategy', 'angle_offset', 'angle_min', 'angle_max'].map((k) => planRequest.settings?.[k]),
      ])
    : '';
  const cacheKey = planKey ? planKey + contextKey : '';
  // whether the planner picks the passes and the lane spacing itself, and lanes or a narrow strip: the settings an area's
  // last plan didn't go by hold until the next one while that's the same
  const wayOf = (area: MapArea | null) => JSON.stringify([planner?.settings.auto_layout?.value, isStrip(area?.properties.planner)]);
  const way = wayOf(shownArea);
  const [fromMower, setFromMower] = useState<(PlanJob & {plan: MowPlan | null}) | null>(null);
  const [asker] = useState(() =>
    planAsker<PlanJob>({
      known: (job) => PLANS.get(job.cacheKey)?.plan,
      ask: (job) =>
        mowerPlan(JSON.parse(job.key)).then(
          (plan) => {
            remember(job.cacheKey, plan);
            if (plan?.chosen && job.areaId) CHOSEN.set(job.areaId, {...plan.chosen, noEffect: plan.noEffect, way: job.way});
            // how long the area as saved takes, for the schedule
            if (plan?.duration && job.areaId && job.saved) savePlanDuration(job.areaId, plan.duration.min, plan.duration.runs);
            return plan;
          },
          (e: unknown) => {
            // the planner's no for what's asked (invalid params, e.g. nothing to mow there, found after a minute of
            // planning) isn't asked for again with the same area and settings. an internal error or no answer is
            const refused = planRefusal(e);
            if (refused) {
              remember(job.cacheKey, null, refused);
              // a strip that isn't mowed takes no time in the schedule
              if (job.areaId && job.saved && isStrip(JSON.parse(job.key).settings)) dropPlanDuration(job.areaId);
            }
            throw e;
          },
        ),
      got: (job, plan) => setFromMower({...job, plan}),
      // the planner's progress for an area asked for by its id
      show: (job, since) => showWait('area_id' in JSON.parse(job.key) ? job.areaId : null, since),
    }),
  );
  // off the map nothing more is asked for or shown
  useEffect(() => () => asker.stop(), [asker]);
  // not while a point is dragged or the angle is moving: every pause would queue up a plan on the mower
  useEffect(() => {
    // one known or none: nothing to wait for
    if (!planKey || PLANS.has(cacheKey)) {
      asker.want(null);
      return;
    }
    if (draggingPoint || angleMoving) return;
    // while points are typed or clicked only once it settles, an area as saved at once
    const t = setTimeout(() => asker.want({areaId: selectedAreaId, key: planKey, cacheKey, angleKey, saved: planKey === savedKey, way}), unchanged ? 0 : 300);
    return () => clearTimeout(t);
  }, [planKey, savedKey, cacheKey, angleKey, selectedAreaId, draggingPoint, angleMoving, unchanged, asker, planner, way]);
  // the saved mowing areas worked out ahead while the map is open, so picking one shows its plan at once
  useEffect(() => {
    // the ones still waiting are for settings or a map from before
    asker.prefetch([]);
    if (!showStripes || !liveMap || planner === undefined) return;
    const jobs: PlanJob[] = [];
    for (const area of liveMap.areas) {
      const p = area.properties;
      if (p.type !== 'mow' || p.active === false || p.mowable === false || area.outline.length < 3) continue;
      const key = JSON.stringify(requestFor(area, liveMap, true));
      jobs.push({areaId: area.id, key, cacheKey: key + contextKey, angleKey: '', saved: true, way: wayOf(area)});
    }
    // after the one the map wants, its timer is set first
    const t = setTimeout(() => asker.prefetch(jobs), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStripes, liveMap, planner, contextKey, asker]);
  // the mower's plan for exactly this, or the estimate (worked out like its planner does) until it's there
  const answered = fromMower?.areaId === selectedAreaId && fromMower.cacheKey === cacheKey ? fromMower : null;
  const offer = stripOffer(plannerSettings?.settings, platform);
  const kept = PLANS.get(cacheKey);
  const problem = strip ? stripProblem(offer, kept?.refused) : null;
  const realPlan = stripesOn && !problem ? (kept?.plan ?? answered?.plan ?? null) : null;
  const last = shownArea ? CHOSEN.get(shownArea.id) : undefined;
  const noEffect = realPlan ? realPlan.noEffect : last?.way === way ? last.noEffect : undefined;
  // OpenMower's own plan (mowing.plan) has the angle it really mows at, a leftover increment included, nothing to warn
  // about then. the MowBite Planner's (planner.plan) leaves that increment out, mower_logic adds it while mowing
  if (realPlan && !planner) mismatch = null;

  // otherwise where the mower will drive, worked out like its planner does (lib/mowPlan)
  const wantPlan = !!(shownMap && shownArea && planned && stripesOn && toolWidth) && !strip;
  // with the plan hidden too: only the estimate says which way these strategies go
  const wantAngle = isMowArea && !strip && byPlanner === null && ['min_width', 'optimal'].includes(String(plannerValue(shownArea, 'angle_strategy')));
  const global = (key: string) => numParam(params, PARAM.mowerLogic(key));
  // with the MowBite Planner on the mower: worked out like it does, with its settings (the area's own on top), in a
  // worker so the map stays smooth
  const estimateInput = useMemo((): PlannerEstimateInput | null => {
    const ps = planner?.settings;
    if (!ps || !(wantPlan || wantAngle) || !shownMap || !shownArea || !toolWidth) return null;
    const holes = obstaclesFor(shownArea, shownMap);
    const p = shownArea.properties;
    const own = p.planner ?? {};
    const value = (key: string) => plannerValue(shownArea, key);
    const num = (key: string, fallback: number) => plannerNumber(shownArea, key, fallback);
    const str = (key: string, fallback: string) => {
      const v = value(key);
      return typeof v === 'string' ? v : fallback;
    };
    const turnRadius = num('turn_radius', 0.25);
    const turnTypes = Array.isArray(value('turn_types')) ? (value('turn_types') as string[]).filter((t) => t !== 'k_turn') : undefined;
    // mower_logic sends these with every plan (the area's own or its parameters), set in the planner its settings go
    // over mower_logic's parameters (planner.settings then reports them, else mower_logic's), the area's planner
    // settings over everything
    // (a planner from before that has them as not settable, with its own defaults: mower_logic's count then)
    const fromPlanner = (key: string) => (ps[key]?.settable && typeof ps[key].value === 'number' ? (ps[key].value as number) : undefined);
    const sent = (key: string, area: number | undefined, mowerLogic: string) =>
      typeof own[key] === 'number' ? (own[key] as number) : (ownCount(area) ?? fromPlanner(key) ?? global(mowerLogic) ?? 0);
    // the lane spacing: auto, the one the planner picked last for this area (its widest to try until it planned it
    // once), else from overlap where that's set for the planner, else mower_logic's tool_width
    const blade = num('mower_width', toolWidth);
    const auto = str('lane_spacing_mode', 'fixed') === 'auto';
    const lo = num('lane_spacing_min', 0.5 * blade);
    const hi = num('lane_spacing_max', 0.85 * blade);
    const picked = CHOSEN.get(shownArea.id);
    // the outline passes and the spacing it picked itself (auto_layout)
    const layout = noEffect && layoutOf(ps, ps.auto_layout?.value === true, noEffect);
    const layoutSpacing = layout?.active && layout.picks('lane_spacing_mode') ? picked?.lane_spacing : undefined;
    const layoutPasses = layout?.active && layout.picks('perimeter_passes') ? picked?.perimeter_passes : undefined;
    const overlap = typeof own.overlap === 'number' ? own.overlap : ps.overlap && !ps.overlap.from ? fromPlanner('overlap') : undefined;
    const spacing = auto
      ? picked?.mode === 'auto' && picked.lane_spacing >= lo - 1e-6 && picked.lane_spacing <= hi + 1e-6
        ? picked.lane_spacing
        : hi
      : overlap !== undefined
        ? blade * (1 - overlap)
        : toolWidth;
    const offset = sent('perimeter_offset', p.outline_offset, 'outline_offset');
    // like the planner: the area's own, its range in the map (both ends set), then the one for all areas
    const mapRange = typeof p.angle_min === 'number' && typeof p.angle_max === 'number';
    const rangeEnd = (key: 'angle_min' | 'angle_max') => {
      const v = typeof own[key] === 'number' ? own[key] : mapRange ? p[key] : ps[key]?.value;
      return typeof v === 'number' ? v : p[key];
    };
    const width = num('robot_width', 0);
    const front = num('robot_front', 0);
    const rear = num('robot_rear', 0);
    // a planner that keeps distances (edge_margin) and the body's sizes: the lines are where the middle drove, the
    // loops keep edge_margin off the outline and an obstacle's own distance or obstacle_margin off it
    const collision = ps.edge_margin !== undefined && width > 0 && front + rear > 0;
    const keepOff = num('obstacle_margin', 0.1);
    // where the area lies, while it's as saved (the planner reads that from the saved map): the docking station
    // the plan starts and ends at, the other lawns the body may reach into, the areas nothing goes over
    const others = unchanged && liveMap ? liveMap.areas.filter((a) => a.id !== shownArea.id && a.outline.length > 2) : [];
    const dock = unchanged ? liveMap?.docking_stations[0] : undefined;
    // mower_logic sends the outline and the obstacles as float32
    const f32 = (o: Point[]) => o.map((q) => ({x: Math.fround(q.x), y: Math.fround(q.y)}));
    return {
      id: shownArea.id,
      outline: f32(shownArea.outline),
      holes: holes.map(f32),
      spacing: layoutSpacing ?? spacing,
      spacingMode: auto && layoutSpacing === undefined ? 'auto' : 'fixed',
      bladeWidth: blade,
      // a wall at the line: the body keeps its half width off it (without collision mode, where the lines are always
      // where the middle drove)
      perimeterOffset:
        !collision && str('edges', 'recorded') === 'hard' && width > 0 ? Math.max(offset, width / 2 - Math.abs(num('blade_offset', 0))) : offset,
      ...(collision
        ? {
            edgeMargin: num('edge_margin', 0.05),
            holeMargins: holes.map((h) => {
              const obstacle = shownMap.areas.find((a) => a.outline === h);
              return obstacle ? (typeof obstacle.properties.margin === 'number' ? obstacle.properties.margin : keepOff) : undefined;
            }),
          }
        : {}),
      passes: layoutPasses ?? sent('perimeter_passes', p.outline_count, 'outline_count'),
      overlapPasses: sent('lane_overlap_passes', p.outline_overlap_count, 'outline_overlap_count'),
      // (the planner keeps it within the range after adding its offset and what it turned further)
      angle: byPlanner !== undefined ? byPlanner : askedAngle(shownArea) + (mismatch ? previewCorrection : 0) * DEG,
      strategy: str('angle_strategy', 'longest_edge'),
      angleOffset: plannerAdds,
      angleMin: rangeEnd('angle_min'),
      angleMax: rangeEnd('angle_max'),
      angleStep: num('angle_step', (5 * Math.PI) / 180),
      // auto: what the planner took last time for this area, lanes until it planned it once
      fillPattern: str('fill_pattern', 'lanes'),
      crosshatchAngle: num('crosshatch_angle', Math.PI / 2),
      // fixed in the planner, like waypoint spacing, corner rounding, simplifying and the body's tolerance below
      minLaneLength: 0.1,
      narrowParts: str('narrow_parts', 'lanes'),
      turnRadius,
      laneOrder: str('lane_order', 'skip'),
      bladeAhead: num('blade_ahead', 0),
      bladeOffset: num('blade_offset', 0),
      waypointSpacing: 0.1,
      perimeterOrder: str('perimeter_order', 'first'),
      perimeterDirection: str('perimeter_direction', 'auto'),
      cornerRadius: 0.15,
      simplifyTolerance: 0.01,
      turnTypes,
      // the turn radius is also the tightest arc, where a turn with an arc may be at all
      minTurnRadius: turnRadius > 0 && (turnTypes ?? ['u_turn']).some((t) => ['u_turn', 'bulb', 'detour'].includes(t)) ? turnRadius : 0,
      body:
        width > 0 && front + rear > 0
          ? {
              width,
              front,
              rear,
              recorded: str('edges', 'recorded') !== 'hard',
              tolerance: 0.05,
              drivable: others
                .filter((a) => a.properties.type === 'mow' && a.properties.active !== false && a.properties.mowable !== false)
                .map((a) => a.outline),
              keepOut: others
                .filter((a) =>
                  a.properties.active === false
                    ? a.properties.type === 'mow' || a.properties.type === 'nav'
                    : a.properties.type === 'mow' && a.properties.mowable === false && a.properties.mow_around !== true,
                )
                .map((a) => a.outline),
            }
          : undefined,
      start: dock ? {x: dock.position.x, y: dock.position.y, heading: dock.heading} : undefined,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantPlan, shownMap, shownArea, toolWidth, params, effectiveAngle, areaProps, planner, unchanged, liveMap, fromMower, os]);
  // (also while the mower's plan is shown: the estimate is there at once when something changes)
  const estimated = usePlannerEstimate(estimateInput);

  const plan = useMemo((): MowPlan | undefined => {
    if (realPlan) return realPlan;
    if (!wantPlan || !shownMap || !shownArea || !toolWidth) return undefined;
    if (planner?.settings) {
      // the newest estimate for this area, an older one (the angle or a point before) until that's there
      const e = estimated?.input.id === shownArea.id ? estimated.estimate : null;
      return e ? {...e, lanes: true} : undefined;
    }
    const holes = obstaclesFor(shownArea, shownMap);
    const p = shownArea.properties;
    return mowPlan({
      outline: shownArea.outline,
      holes,
      outlineOffset: p.outline_offset ?? global('outline_offset') ?? 0,
      outlineCount: ownCount(p.outline_count) ?? global('outline_count') ?? 0,
      overlapCount: ownCount(p.outline_overlap_count) ?? global('outline_overlap_count') ?? 0,
      toolWidth,
      angle: effectiveAngle,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realPlan, wantPlan, shownMap, shownArea, toolWidth, params, effectiveAngle, areaProps, planner, estimated]);

  // the angle shown for an area without its own: the one that gives the same lanes when it's set. The planner's for all
  // areas or its strategy's, worked out by the estimate (also while the plan is hidden) or, where the mower's own plan
  // goes another way, that one's without what the planner adds. Else the outline's. OpenMower adds mow_angle_offset only
  // to what mower_logic sends
  const autoAngleOf = () => {
    if (!shownArea) return 0;
    if (byPlanner === undefined || strip) return autoMowAngle(shownArea.outline);
    const sent = offsetIsAbsolute ? 0 : angleOffset * DEG;
    if (byPlanner !== null) return byPlanner - sent;
    const guess = estimated?.input.id === shownArea.id && estimated.input.angle === null ? estimated.estimate : null;
    const real = realPlan?.angle;
    const other = real !== undefined && (!guess || Math.abs(stripeAngleDiff(guess.angle / DEG, real / DEG)) > 0.5);
    const own = other ? real - plannerAdds : (guess?.base ?? longestEdgeAngle(shownArea.outline));
    return (((own - sent) % Math.PI) + Math.PI) % Math.PI;
  };
  const autoAngle = autoAngleOf();

  // where the lanes drawn go when that's not the angle set (deg): turned further, moved by an offset or kept in the range.
  // an estimate still on its way counts for the angle set now
  const lanesAtOf = () => {
    if (!plan || !shownArea || strip || (plan.chosen?.fill_pattern ?? plannerValue(shownArea, 'fill_pattern')) === 'concentric') return undefined;
    const base = estimateInput?.angle ?? estimated?.estimate?.base;
    const lanes = !realPlan && estimateInput && base !== undefined ? laneDirection(base, estimateInput) : realPlan || planner ? plan.angle : effectiveAngle;
    // (the planner's plan up a slope says which end they start from)
    const from = !!realPlan && plannerValue(shownArea, 'drive') === 'slope';
    return lanes === undefined ? undefined : lanesBeside((shownArea.properties.angle ?? autoAngle) / DEG, lanes / DEG, from);
  };
  const lanesAt = lanesAtOf();

  // the mower's own plan comes already joined up, the estimate gets its zigzags here
  const stripes = useMemo(
    () =>
      plan &&
      (realPlan || plan.lanes ? plan.stripes : toolWidth ? linkStripes(plan.stripes, effectiveAngle, toolWidth) : undefined),
    [plan, realPlan, toolWidth, effectiveAngle],
  );

  // how long the plan is to drive, closed passes included, the drives between the pieces only where the estimate
  // worked them out (the mower's own plan has them in its paths)
  const planLength = useMemo(() => {
    if (!plan || !stripes) return 0;
    const closed = plan.open ? plan.loops : plan.loops.map((o) => (o.length > 1 ? [...o, o[0]] : o));
    return [...closed, ...stripes].reduce((s, o) => s + length(o), 0) + (plan.between ?? 0);
  }, [plan, stripes]);


  return {
    toolWidth,
    angleOffset,
    offsetIsAbsolute,
    angleIncrement,
    shownArea,
    autoAngle,
    lanesAt,
    turnedOn: turnedOn !== 0,
    touchAngle,
    angleEditing,
    stillMap,
    mismatch,
    realPlan,
    noEffect,
    plan,
    stripes,
    planLength,
    planRequest: stripesOn && !problem ? planRequest : null,
    strip: {on: strip, offer, problem},
  };
}
