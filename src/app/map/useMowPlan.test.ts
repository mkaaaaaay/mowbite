import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {MowerMap} from '@/hooks/useMowerMap';
import type {PlanRequest} from '@/lib/areaPlan';
import {planDurations, savePlanDuration} from '@/lib/planDurations';
import type {PlannerEstimateInput} from '@/lib/plannerEstimate';
import {RpcError} from '@/lib/rpc';
import {effects, newPage, rendered} from '@/test/hooks';

const mower = vi.hoisted(() => ({
  settings: undefined as object | null | undefined,
  ask: (async () => null) as (req: unknown) => Promise<unknown>,
  lastRun: null as number | null,
  platform: 'os',
  // the estimate worked out for real
  estimates: false,
  // one still at work: the input it has the answer for
  answeredFor: null as object | null,
}));
vi.mock('react', async (orig) => ({...(await orig<typeof import('react')>()), ...(await import('@/test/hooks')).react}));
vi.mock('@/lib/areaPlan', async (orig) => ({...(await orig<typeof import('@/lib/areaPlan')>()), mowerPlan: (req: unknown) => mower.ask(req)}));
vi.mock('@/lib/mowerBody', async (orig) => ({...(await orig<typeof import('@/lib/mowerBody')>()), usePlannerSettings: () => mower.settings}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), usePlatform: () => mower.platform}));
vi.mock('@/hooks/useMowerTrack', () => ({useLastRun: () => mower.lastRun}));
// the estimate at once for every input
vi.mock('@/lib/usePlannerEstimate', async () => {
  const {plannerEstimate} = await import('@/lib/plannerEstimate');
  return {
    usePlannerEstimate: (wanted: PlannerEstimateInput | null) => {
      const input = wanted && {...wanted, ...mower.answeredFor};
      return input && {input, estimate: mower.estimates ? plannerEstimate(input) : {loops: [], stripes: [[{x: 0, y: 0}, {x: 4, y: 0}]]}};
    },
  };
});

const {useMowPlan} = await import('./useMowPlan');
const {shownAngle} = await import('./MowSettings');

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)});

const SETTINGS = {
  settings: {
    mower_width: {value: 0.18},
    drive: {value: 'forward', choices: ['forward', 'slope', 'reverse', 'strip'], ignored: 'MowBite OS: drives forwards only'},
  },
};
const rad = (deg: number) => (deg * Math.PI) / 180;
const outline = [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 1}, {x: 0, y: 1}];
const mapWith = (planner?: Record<string, unknown>) =>
  ({areas: [{id: 'a', outline, properties: {type: 'mow', name: 'Path', planner}}], docking_stations: []}) as unknown as MowerMap;

const render = (map: MowerMap, showStripes = true, params = {}) => {
  effects.length = 0;
  return rendered(useMowPlan, {
    params,
    liveMap: map,
    shownMap: map,
    selectedAreaId: 'a',
    pastJobs: null,
    areaProps: new Set<string>(),
    showStripes,
    previewCorrection: 0,
    draggingPoint: false,
  });
};
// drawn, the planner asked and heard, drawn again
const answered = async (map: MowerMap, showStripes = true, params = {}) => {
  render(map, showStripes, params);
  effects.forEach((run) => run());
  await new Promise((done) => setTimeout(done, 20));
  return render(map, showStripes, params);
};
const refusal = (data?: Record<string, unknown>) => async () => {
  throw new RpcError('planner.plan', -32602, 'area a: drive strip: no plan', data);
};

describe('the plan of a narrow strip', () => {
  beforeEach(() => {
    newPage();
    store.clear();
    mower.settings = SETTINGS;
    mower.ask = () => new Promise(() => {});
  });

  it('is never estimated, also while the planner works on it or its settings are on their way', () => {
    expect(render(mapWith()).planLength).toBeGreaterThan(0);
    newPage();
    const strip = render(mapWith({drive: 'strip'}));
    expect(strip).toMatchObject({plan: undefined, stripes: undefined, planLength: 0, strip: {on: true, problem: null}});
    newPage();
    mower.settings = undefined;
    expect(render(mapWith({drive: 'strip'}))).toMatchObject({plan: undefined, planLength: 0, strip: {on: true, problem: null}});
  });

  it("is the planner's own", async () => {
    const asked: PlanRequest[] = [];
    mower.ask = async (req) => (asked.push(req as PlanRequest), {loops: [], stripes: [[{x: 0, y: 0.5}, {x: 3, y: 0.5}]], open: true});
    const said = await answered(mapWith({drive: 'strip'}));
    expect(asked[0].settings).toEqual({drive: 'strip'});
    expect(said).toMatchObject({planLength: 3, strip: {on: true, problem: null}});
    expect(said.planRequest).not.toBeNull();
  });

  for (const shown of [true, false])
    it(`turned down gives the reason instead, with the plan ${shown ? 'shown' : 'hidden'}`, async () => {
      mower.ask = refusal({code: 'NO_PLAN', why: 'STRIP_TOO_LONG'});
      const said = await answered(mapWith({drive: 'strip'}), shown);
      expect(said).toMatchObject({realPlan: null, plan: undefined, planLength: 0, planRequest: null, strip: {on: true, problem: 'The area is longer than 30 m.'}});
    });

  it('turned down without a word says that there is none', async () => {
    mower.ask = refusal();
    expect((await answered(mapWith({drive: 'strip'}))).strip.problem).toBe("The planner can't make a plan for this area.");
  });

  it('is not turned down by a planner that has no map yet, does not answer or fails', async () => {
    for (const e of [
      new RpcError('planner.plan', -32602, 'no map yet', {code: 'NOT_READY'}),
      new RpcError('planner.plan', 'timeout', 'planner.plan timed out'),
      new RpcError('planner.plan', -32603, 'internal error'),
    ]) {
      newPage();
      mower.ask = async () => {
        throw e;
      };
      expect(await answered(mapWith({drive: 'strip'})), e.message).toMatchObject({plan: undefined, planLength: 0, strip: {problem: null}});
    }
  });

  it('turned down takes its time out of the schedule, another area keeps its own', async () => {
    savePlanDuration('a', 30, 1);
    savePlanDuration('b', 20, 1);
    mower.ask = refusal({why: 'STRIP_OBSTACLE'});
    await answered(mapWith({drive: 'strip'}));
    expect(Object.keys(planDurations())).toEqual(['b']);
  });

  it('keeps the estimate of an ordinary area the planner turns down', async () => {
    mower.ask = refusal();
    expect(await answered(mapWith())).toMatchObject({strip: {on: false, problem: null}, planLength: 4});
  });

  it('does not count on a mower without the planner', () => {
    mower.settings = null;
    expect(render(mapWith({drive: 'strip'})).strip).toMatchObject({on: false, problem: null});
  });
});

describe("OpenMower's own plan", () => {
  it('is asked for again after another mow when each one turns the direction further', async () => {
    mower.settings = null;
    let asked = 0;
    mower.ask = async () => (asked++, {loops: [], stripes: []});
    const map = mapWith();
    for (const [step, more] of [[0, 0], [15, 1]]) {
      newPage();
      const params = {'/mower_logic/mow_angle_increment': step};
      mower.lastRun = 1000;
      await answered(map, true, params);
      const before = asked;
      await answered(map, true, params);
      expect(asked).toBe(before);
      mower.lastRun = 2000;
      await answered(map, true, params);
      expect(asked - before).toBe(more);
      // the next mow under way, the plans stay
      mower.lastRun = null;
      await answered(map, true, params);
      expect(asked - before).toBe(more);
    }
  });
});

describe('where the lanes are next to the angle set', () => {
  const map = (angle?: number, planner?: Record<string, unknown>, more = {}) =>
    ({areas: [{id: 'a', outline: [{x: 0, y: 0}, {x: 12, y: 0}, {x: 12, y: 6}, {x: 0, y: 6}], properties: {type: 'mow', name: 'Lawn', angle, planner, ...more}}], docking_stations: []}) as unknown as MowerMap;
  const params = {'/mower_logic/tool_width': 0.15};
  const at = (m: MowerMap, stripes = true, more = {}) => {
    newPage();
    return render(m, stripes, {...params, ...more}).lanesAt;
  };
  beforeEach(() => {
    newPage();
    mower.lastRun = null;
    mower.platform = 'os';
    mower.estimates = true;
    mower.settings = {settings: {mower_width: {value: 0.18}, angle_increment: {value: rad(2)}}, angle_steps: 4};
  });

  it('is what the estimate draws, turned further and kept in the range', () => {
    expect(at(map(rad(20)))).toBe(28);
    expect(at(map(rad(242)))).toBe(250);
    expect(at(map(rad(20), {angle_increment: 0}))).toBeUndefined();
    expect(at(map(rad(20), undefined, {angle_min: 0, angle_max: rad(25)}))).toBe(22);
    // also beside the direction the planner picks itself
    expect(at(map())).toBe(8);
  });

  it('is right while the estimate still works on the angle set now', () => {
    mower.answeredFor = {angle: null};
    expect(at(map(rad(41)))).toBe(49);
    expect(at(map(rad(20), undefined, {angle_min: 0, angle_max: rad(25)}))).toBe(22);
    mower.answeredFor = null;
  });

  it('says whether the planner turned them further', () => {
    const turned = (planner?: Record<string, unknown>) => (newPage(), render(map(rad(20), planner), true, params).turnedOn);
    expect(turned()).toBe(true);
    expect(turned({angle_increment: 0, angle_offset: rad(10)})).toBe(false);
    mower.settings = {...mower.settings, angle_steps: 0};
    expect(turned()).toBe(false);
  });

  it("is what the mower's own plan says once it's there", async () => {
    mower.ask = async () => ({loops: [], stripes: [], angle: rad(33)});
    expect((await answered(map(rad(20)), true, params)).lanesAt).toBe(33);
    newPage();
    mower.ask = async () => ({loops: [], stripes: [], angle: rad(33), chosen: {lane_spacing: 0.15, perimeter_passes: 2, mode: 'fixed', fill_pattern: 'concentric'}});
    expect((await answered(map(rad(20)), true, params)).lanesAt).toBeUndefined();
    newPage();
    mower.ask = async () => ({loops: [], stripes: [], angle: rad(200)});
    expect((await answered(map(rad(20), {drive: 'slope'}), true, params)).lanesAt).toBe(200);
  });

  it('is nothing for rings, a narrow strip and without a plan', () => {
    expect(at(map(rad(20), {fill_pattern: 'concentric'}))).toBeUndefined();
    expect(at(map(rad(20), {drive: 'strip'}))).toBeUndefined();
    expect(at(map(rad(20)), false)).toBeUndefined();
    expect(at(map(rad(20), undefined, {mowable: false}))).toBeUndefined();
  });

  it("follows OpenMower's own offset without the planner", () => {
    mower.platform = 'om';
    mower.settings = null;
    expect(at(map(rad(20)))).toBeUndefined();
    expect(at(map(rad(20)), true, {'/mower_logic/mow_angle_offset': 15})).toBe(35);
  });
});

describe('the direction shown for an area without an angle of its own', () => {
  // 12 x 6 m, its long side at 30°, recorded from a short one on
  const at = (x: number, y: number) => ({x: x * Math.cos(rad(30)) - y * Math.sin(rad(30)), y: x * Math.sin(rad(30)) + y * Math.cos(rad(30))});
  const lawn = [at(12, 0), at(12, 6), at(0, 6), at(0, 0)];
  const map = (angle?: number, planner?: Record<string, unknown>) =>
    ({areas: [{id: 'a', outline: lawn, properties: {type: 'mow', name: 'Lawn', angle, planner}}], docking_stations: []}) as unknown as MowerMap;
  const settings = (more: Record<string, unknown>, own_angle = false) => ({
    settings: Object.fromEntries(Object.entries({mower_width: 0.18, angle_offset: rad(10), angle_increment: rad(2), ...more}).map(([k, value]) => [k, {value}])),
    angle_steps: 3,
    own_angle,
  });
  // the number shown, and by how many degrees the lanes turn with one more than that
  const shown = (planner?: Record<string, unknown>, params = {}, stripes = true) => {
    newPage();
    const said = render(map(undefined, planner), stripes, {'/mower_logic/tool_width': 0.15, ...params});
    const deg = shownAngle(said.shownArea!, said.autoAngle);
    newPage();
    const next = render(map(rad(deg + 1)), stripes, {'/mower_logic/tool_width': 0.15, ...params});
    return {deg, turned: ((next.plan?.angle ?? NaN) - (said.plan?.angle ?? NaN)) / rad(1)};
  };
  beforeEach(() => {
    newPage();
    mower.lastRun = null;
    mower.platform = 'os';
    mower.estimates = true;
    mower.settings = settings({});
  });

  it("is the planner's own without what it adds, one more turns the lanes by one", () => {
    for (const angle_strategy of ['longest_edge', 'min_width', 'optimal']) {
      const {deg, turned} = shown({angle_strategy});
      expect(deg, angle_strategy).toBe(30);
      expect(turned, angle_strategy).toBeCloseTo(1);
    }
    expect(shown(undefined, {}, false).deg).toBe(30);
    // the lanes kept within a range, turned back at its end: the number stays
    expect(shown({angle_min: 0, angle_max: rad(40)}).deg).toBe(30);
  });

  it("goes by the mower's own plan once it's there", async () => {
    mower.ask = async () => ({loops: [], stripes: [], angle: rad(77 + 10 + 6)});
    expect(shownAngle({properties: {}} as never, (await answered(map())).autoAngle)).toBe(77);
  });

  it('is the angle for all areas', () => {
    mower.settings = settings({angle: rad(200)});
    const {deg, turned} = shown();
    expect(deg).toBe(200);
    expect(turned).toBeCloseTo(1);
    // OpenMower adds its own offset to an area's angle, not to the planner's
    mower.platform = 'om';
    mower.settings = settings({angle: rad(50)}, true);
    const om = shown(undefined, {'/mower_logic/mow_angle_offset': 15});
    expect(om.deg).toBe(35);
    expect(om.turned).toBeCloseTo(1);
  });

  it("stays the outline's first edge where mower_logic sends the angle", () => {
    mower.platform = 'om';
    const {deg, turned} = shown();
    expect(deg).toBe(120);
    expect(turned).toBeCloseTo(1);
    mower.settings = null;
    expect(shown().deg).toBe(120);
  });
});
