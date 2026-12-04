import {RPC} from '../openmower';
import {IGNORED, RECORDED_LOOP} from '../recordedLoop';
import {demoFlags} from './flags';

// planner.settings(.set) for the click tests (window.mowbiteDemoPlanner), stored from mowbiteDemoPlannerSet; with
// mowbiteDemoLoopIgnored the reason it goes without the recorded outline pass, with mowbiteDemoDrawnDefault its
// drawn_edge_default. jobOpen: the demo has a job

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
  back_out: {value: true, type: 'boolean'},
  recorded_loop: {value: false, type: 'boolean'},
  recorded_loop_margin: num(0),
};

export function demoPlanner(jobOpen: () => boolean) {
  const stored: Record<string, unknown> = {...(demoFlags().mowbiteDemoPlannerSet as Record<string, unknown> | undefined)};
  // why the planner goes without the recorded outline pass, and without backing out (window.mowbiteDemoBackOutIgnored)
  const ignored = () => demoFlags().mowbiteDemoLoopIgnored as string | undefined;
  const get = () => {
    const why = ignored();
    const backWhy = demoFlags().mowbiteDemoBackOutIgnored as string | undefined;
    return {
      settings: Object.fromEntries(
        Object.entries(DEFAULTS).map(([k, d]) => [
          k,
          {...d, value: k in stored ? stored[k] : d.value, default: d.value, stored: k in stored, settable: true, ...(k === RECORDED_LOOP && why && {ignored: why}), ...(k === 'back_out' && backWhy && {ignored: backWhy})},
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
          if (!(k in DEFAULTS)) throw new Error(`${k} is no setting`);
          if (v === null) delete stored[k];
          else stored[k] = v;
        }
        return get();
      },
    },
    // what a plan says of the pass it was planned without
    warnings: (): string[] => {
      const why = ignored();
      return stored[RECORDED_LOOP] === true && why ? [IGNORED + why] : [];
    },
  };
}
