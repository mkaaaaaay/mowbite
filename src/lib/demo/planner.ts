import type {MapArea, Point} from '@/hooks/useMowerMap';
import {angleInRange, autoMowAngle} from '../mowStripes';
import {isStrip, STRIP} from '../narrowStrip';
import {RPC} from '../openmower';
import {mowed} from '../plannerOwn';
import {IGNORED, RECORDED_LOOP} from '../recordedLoop';
import {demoFlags, demoOn} from './flags';

// planner.settings(.set) for the click tests (window.mowbiteDemoPlanner), stored from mowbiteDemoPlannerSet; with
// mowbiteDemoLoopIgnored the reason it goes without the recorded outline pass, with mowbiteDemoDrawnDefault its
// drawn_edge_default, with mowbiteDemoNoReach a planner from before the blade's reach over paths. mowbiteDemoLeftovers:
// the areas planner.leftovers answers with, none: it isn't offered. mowbiteDemoStripRefused: its word for having no
// plan for a narrow strip. mowbiteDemoPlanParts: its plans tell what their stretches are, with a drive and a move over
// what they leave unmowed at the end. mowbiteDemoPlannerFull: with the settings of the whole menu, mowbiteDemoLayout:
// with auto_layout too. mowbiteDemoAngleSteps: how often it turned the lanes further after finished mows. jobOpen: the demo
// has a job, plain: its mowing.plan, areas: the ones of its map

type Key = {value: unknown; type: string; unit?: string; choices?: string[]; auto_value?: number; max?: number; covers?: string[]};
const num = (value: number): Key => ({value, type: 'number', unit: 'm'});
const DEFAULTS: Record<string, Key> = {
  robot_width: num(0.4),
  robot_front: num(0.3),
  robot_rear: num(0.25),
  mower_width: num(0.18),
  blade_ahead: num(0),
  blade_offset: num(0),
  edges: {value: 'recorded', type: 'string', choices: ['recorded', 'hard']},
  body_fit: {value: true, type: 'boolean'},
  drive: {value: 'forward', type: 'string', choices: ['forward', 'slope', 'reverse', STRIP]},
  back_out: {value: true, type: 'boolean'},
  blade_over_navigation: {value: false, type: 'boolean'},
  recorded_loop: {value: false, type: 'boolean'},
  recorded_loop_margin: num(0),
  edge_margin: num(0.1),
  obstacle_margin: num(0.1),
  planner: {value: 'mowbite', type: 'string', choices: ['mowbite', 'slic3r']},
};
const bool = (value: boolean): Key => ({value, type: 'boolean'});
const pick = (value: string, ...choices: string[]): Key => ({value, type: 'string', choices});
const passes = (value: number, auto = true): Key => ({value, type: 'integer', max: 255, ...(auto && {auto_value: -1})});
const FULL: Record<string, Key> = {
  fill_pattern: pick('lanes', 'lanes', 'crosshatch', 'concentric'),
  lane_spacing_mode: pick('fixed', 'fixed', 'auto'),
  lane_spacing_min: num(0.09),
  lane_spacing_max: num(0.153),
  overlap: {value: 0.2, type: 'number'},
  narrow_parts: pick('lanes', 'lanes', 'loops'),
  split_zones: bool(false),
  mop_up: bool(true),
  perimeter_passes: passes(2),
  obstacle_passes: passes(-1),
  lane_overlap_passes: passes(1, false),
  perimeter_order: pick('first', 'first', 'last'),
  perimeter_direction: pick('auto', 'auto', 'ccw', 'cw', 'random'),
  angle_strategy: pick('longest_edge', 'longest_edge', 'min_width', 'optimal'),
  turn_radius: num(0.3),
  turn_radius_auto: bool(true),
  turn_on_spot: bool(false),
  lane_order: pick('skip', 'snake', 'skip'),
  headland_turns: bool(false),
  headland_corners: pick('rounded', 'rounded', 'sharp'),
  spin_margin: num(0.03),
  route_order: pick('nearest', 'nearest', 'optimized'),
  transit_edge_distance: num(0.3),
};
// what auto_layout plans with, and the settings no lines are planned by, with why
const LAYOUT = {perimeter_passes: 3, obstacle_passes: -1, overlap: 0.25, lane_spacing_mode: 'fixed', lane_spacing_min: null, lane_spacing_max: null};
const NEVER: Record<string, string> = {
  narrow_parts: 'narrow parts are mowed the shorter way',
  split_zones: 'the lanes of an area go one way, those of a narrow part along it',
  mop_up: 'what is left is always mowed where that is worth its way',
  lane_overlap_passes: 'the lanes reach as far into the loops as what is left takes',
  perimeter_order: 'the loops come first',
  turn_radius_auto: 'the turns pick their radius themselves',
  headland_turns: 'the ways between the lanes keep off the lawn mowed as far as that is worth it',
  headland_corners: 'the ways between the lanes keep off the lawn mowed as far as that is worth it',
  route_order: 'the lanes and loops go in the best order found',
  transit_edge_distance: 'the ways go where the body fits',
};
const STRIP_UNUSED = ['lane_order', 'perimeter_direction', 'fill_pattern', 'turn_radius', 'turn_on_spot'];
const wholeMenu = () => demoOn('PlannerFull') || demoOn('Layout');
const STEP = (2 * Math.PI) / 180;
const steps = () => Number(demoFlags().mowbiteDemoAngleSteps ?? 0);
// OpenMower's slic3r planner only next to OpenMower
const offered = (): [string, Key][] =>
  Object.entries({
    ...DEFAULTS,
    ...(wholeMenu() && FULL),
    ...(demoOn('Layout') && {auto_layout: {...bool(true), covers: Object.keys(LAYOUT)}}),
    ...(steps() > 0 && {angle_increment: num(STEP)}),
  }).filter(([k]) => k !== 'planner' || !demoFlags().mowbiteDemoOs);

// the blade over paths: always off on MowBite OS, else how far it reaches (m, up to mm), not from an older planner
const bladeOver = () =>
  demoFlags().mowbiteDemoOs ? {ignored: 'MowBite OS: always off, the blade stays off the navigation areas'} : demoFlags().mowbiteDemoNoReach ? {} : {reach: 0.287};

const FORWARDS_ONLY = "OpenMower's FTC drives forwards only";

type Plan = {paths: {is_outline: boolean; points: number[][]; pose_index: number[]; segments?: object[]}[]};
// the last path goes on from its end back to its start, there along its first lane again
function withParts(plan: Plan): Plan {
  const paths = plan.paths.map((p, i) => {
    const end = p.pose_index[p.pose_index.length - 1];
    const own = {type: p.is_outline ? 'perimeter' : 'lane', start: 0, end, maneuver: ''};
    if (i < plan.paths.length - 1) return {...p, segments: [own]};
    return {
      ...p,
      points: [...p.points, p.points[0], p.points[1]],
      pose_index: [...p.pose_index, end + 50, end + 60],
      segments: [own, {type: 'transit', start: end, end: end + 50, maneuver: ''}, {type: 'lane', start: end + 50, end: end + 60, maneuver: 'mop_up'}],
    };
  });
  return {...plan, paths};
}
export function demoPlanner(jobOpen: () => boolean, plain: (params: unknown) => unknown, areas: () => MapArea[]) {
  const stored: Record<string, unknown> = {...(demoFlags().mowbiteDemoPlannerSet as Record<string, unknown> | undefined)};
  // why the planner goes without the recorded outline pass, and without backing out (window.mowbiteDemoBackOutIgnored)
  const ignored = () => demoFlags().mowbiteDemoLoopIgnored as string | undefined;
  // why it plans no narrow strip: OpenMower can't drive one, MowBite OS not without the mower's sizes
  const noStrip = () => {
    if (!demoFlags().mowbiteDemoOs) return FORWARDS_ONLY;
    return ['robot_width', 'robot_front', 'robot_rear'].some((k) => stored[k] === null) ? 'no body set (robot_width, robot_front, robot_rear or robot_outline) to check' : null;
  };
  // the settings an area with these of its own isn't planned by, like the planner. slic3r plans by all but auto_layout
  const set = (k: string, own?: Record<string, unknown>) => own?.[k] ?? (k in stored ? stored[k] : ({...DEFAULTS, ...FULL}[k]?.value ?? true));
  const planOf = (params: unknown) => {
    if (!steps()) return plain(params);
    const asked = (params ?? {}) as {area_id?: string; angle?: number; angle_min?: number; angle_max?: number; outline?: Point[]; settings?: Record<string, unknown>};
    const area = areas().find((a) => a.id === asked.area_id);
    const own = asked.settings ?? area?.properties.planner;
    const angle = asked.angle ?? area?.properties.angle ?? autoMowAngle(asked.outline ?? area?.outline ?? []);
    const turned = angle + steps() * Number(own?.angle_increment ?? stored.angle_increment ?? STEP);
    const {angle_min, angle_max} = {...area?.properties, ...asked};
    return plain({...asked, angle: angleInRange(turned, angle_min, angle_max)});
  };
  const noEffect = (own?: Record<string, unknown>): string[] => {
    if (!demoOn('Layout')) return [];
    if (set('planner') === 'slic3r') return ['auto_layout'];
    // a narrow strip has no passes and no lanes to pick, only the overlap for how far apart its tracks are
    if (isStrip(own)) return [...Object.keys(NEVER), 'auto_layout', ...STRIP_UNUSED, ...Object.keys(LAYOUT).filter((k) => k !== 'overlap')];
    return [
      ...Object.keys(NEVER),
      // rings have no lanes to put in order
      ...(set('fill_pattern', own) === 'concentric' ? ['lane_order'] : []),
      ...(set('auto_layout') === true ? Object.keys(LAYOUT) : []),
      ...(set('blade_offset') ? ['perimeter_direction'] : []),
    ];
  };
  const get = () => {
    const without = areas()
      .filter(mowed)
      .map((a) => noEffect(a.properties.planner));
    const unused = without.reduce((all, one) => all.filter((k) => one.includes(k)), without[0] ?? []);
    const why = ignored();
    const backWhy = demoFlags().mowbiteDemoBackOutIgnored as string | undefined;
    return {
      settings: Object.fromEntries(
        offered().map(([k, d]) => [
          k,
          {
            ...d,
            value: k in stored ? stored[k] : d.value,
            default: d.value,
            stored: k in stored,
            settable: true,
            ...(unused.includes(k) && {ignored: k === 'auto_layout' ? 'planned as set' : k in LAYOUT ? 'auto_layout picks it' : 'the lines are planned without it'}),
            ...(k in NEVER && demoOn('Layout') && {ignored: NEVER[k]}),
            ...(k === RECORDED_LOOP && why && {ignored: why}),
            ...(k === 'back_out' && backWhy && {ignored: backWhy}),
            ...(k === 'blade_over_navigation' && bladeOver()),
            ...(k === 'drive' && {ignored: demoFlags().mowbiteDemoOs ? 'MowBite OS: drives forwards only' : FORWARDS_ONLY}),
            ...(k === 'drive' && noStrip() && {refused: {[STRIP]: noStrip()}}),
          },
        ]),
      ),
      job_open: jobOpen(),
      ...(steps() > 0 && {angle_steps: steps()}),
      ...(typeof demoFlags().mowbiteDemoDrawnDefault === 'string' && {drawn_edge_default: demoFlags().mowbiteDemoDrawnDefault}),
    };
  };
  return {
    methods: {
      [RPC.plannerSettings]: get,
      [RPC.plannerSettingsSet]: (params: unknown) => {
        for (const [k, v] of Object.entries((params ?? {}) as Record<string, unknown>)) {
          if (!offered().some(([o]) => o === k)) throw new Error(`${k} is no setting`);
          if (v === null) delete stored[k];
          else stored[k] = v;
        }
        return get();
      },
      // like mowing.plan, a strip without the outline passes
      [RPC.plannerPlan]: (params: unknown) => {
        const {area_id, settings, outline_count} = (params ?? {}) as {area_id?: string; settings?: Record<string, unknown>; outline_count?: number};
        if (!isStrip(settings)) {
          const plan = demoFlags().mowbiteDemoPlanParts ? withParts(planOf(params) as Plan) : (planOf(params) as Plan);
          if (!wholeMenu()) return plan;
          const own = settings ?? areas().find((a) => a.id === area_id)?.properties.planner;
          const without = noEffect(own);
          const planned = (k: 'perimeter_passes' | 'overlap') => (without.includes(k) ? LAYOUT[k] : k === 'perimeter_passes' && outline_count !== undefined ? outline_count : (set(k, own) as number));
          const chosen = {lane_spacing: (set('mower_width') as number) * (1 - planned('overlap')), perimeter_passes: planned('perimeter_passes'), mode: 'fixed'};
          return {...plan, stats: {chosen}, ...(demoOn('Layout') && {no_effect: without})};
        }
        const why = demoFlags().mowbiteDemoStripRefused;
        if (why || noStrip()) throw Object.assign(new Error(`drive strip: ${noStrip() ?? 'no plan'}`), {code: -32602, data: {code: 'NO_PLAN', ...(!!why && {why})}});
        const plan = planOf(params) as Plan;
        return {...plan, paths: plan.paths.filter((p) => !p.is_outline), ...(demoOn('Layout') && {no_effect: noEffect(settings)})};
      },
      ...(!!demoFlags().mowbiteDemoLeftovers && {[RPC.plannerLeftovers]: () => ({armed: 0, areas: demoFlags().mowbiteDemoLeftovers})}),
    },
    // what a plan says of the pass it was planned without
    warnings: (): string[] => {
      const why = ignored();
      return stored[RECORDED_LOOP] === true && why ? [IGNORED + why] : [];
    },
  };
}
