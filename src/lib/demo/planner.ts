import {isStrip, STRIP} from '../narrowStrip';
import {RPC} from '../openmower';
import {IGNORED, RECORDED_LOOP} from '../recordedLoop';
import {demoFlags} from './flags';

// planner.settings(.set) for the click tests (window.mowbiteDemoPlanner), stored from mowbiteDemoPlannerSet; with
// mowbiteDemoLoopIgnored the reason it goes without the recorded outline pass, with mowbiteDemoDrawnDefault its
// drawn_edge_default, with mowbiteDemoNoReach a planner from before the blade's reach over paths. mowbiteDemoLeftovers:
// the areas planner.leftovers answers with, none: it isn't offered. mowbiteDemoStripRefused: its word for having no
// plan for a narrow strip. mowbiteDemoPlanParts: its plans tell what their stretches are, with a drive and a move over
// what they leave unmowed at the end. jobOpen: the demo has a job, planOf: its mowing.plan

type Key = {value: unknown; type: string; unit?: string; choices?: string[]};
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
// OpenMower's slic3r planner only next to OpenMower
const offered = () => Object.entries(DEFAULTS).filter(([k]) => k !== 'planner' || !demoFlags().mowbiteDemoOs);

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
export function demoPlanner(jobOpen: () => boolean, planOf: (params: unknown) => unknown) {
  const stored: Record<string, unknown> = {...(demoFlags().mowbiteDemoPlannerSet as Record<string, unknown> | undefined)};
  // why the planner goes without the recorded outline pass, and without backing out (window.mowbiteDemoBackOutIgnored)
  const ignored = () => demoFlags().mowbiteDemoLoopIgnored as string | undefined;
  // why it plans no narrow strip: OpenMower can't drive one, MowBite OS not without the mower's sizes
  const noStrip = () => {
    if (!demoFlags().mowbiteDemoOs) return FORWARDS_ONLY;
    return ['robot_width', 'robot_front', 'robot_rear'].some((k) => stored[k] === null) ? 'no body set (robot_width, robot_front, robot_rear or robot_outline) to check' : null;
  };
  const get = () => {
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
            ...(k === RECORDED_LOOP && why && {ignored: why}),
            ...(k === 'back_out' && backWhy && {ignored: backWhy}),
            ...(k === 'blade_over_navigation' && bladeOver()),
            ...(k === 'drive' && {ignored: demoFlags().mowbiteDemoOs ? 'MowBite OS: drives forwards only' : FORWARDS_ONLY}),
            ...(k === 'drive' && noStrip() && {refused: {[STRIP]: noStrip()}}),
          },
        ]),
      ),
      job_open: jobOpen(),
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
        if (!isStrip((params as {settings?: Record<string, unknown>})?.settings)) return demoFlags().mowbiteDemoPlanParts ? withParts(planOf(params) as Plan) : planOf(params);
        const why = demoFlags().mowbiteDemoStripRefused;
        if (why || noStrip()) throw Object.assign(new Error(`drive strip: ${noStrip() ?? 'no plan'}`), {code: -32602, data: {code: 'NO_PLAN', ...(!!why && {why})}});
        const plan = planOf(params) as Plan;
        return {...plan, paths: plan.paths.filter((p) => !p.is_outline)};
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
