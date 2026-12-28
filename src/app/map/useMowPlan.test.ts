import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {MowerMap} from '@/hooks/useMowerMap';
import type {PlanRequest} from '@/lib/areaPlan';
import {planDurations, savePlanDuration} from '@/lib/planDurations';
import {RpcError} from '@/lib/rpc';
import {effects, newPage, rendered} from '@/test/hooks';

const mower = vi.hoisted(() => ({
  settings: undefined as object | null | undefined,
  ask: (async () => null) as (req: unknown) => Promise<unknown>,
}));
vi.mock('react', async (orig) => ({...(await orig<typeof import('react')>()), ...(await import('@/test/hooks')).react}));
vi.mock('@/lib/areaPlan', async (orig) => ({...(await orig<typeof import('@/lib/areaPlan')>()), mowerPlan: (req: unknown) => mower.ask(req)}));
vi.mock('@/lib/mowerBody', async (orig) => ({...(await orig<typeof import('@/lib/mowerBody')>()), usePlannerSettings: () => mower.settings}));
vi.mock('@/lib/mowerOs', async (orig) => ({...(await orig<typeof import('@/lib/mowerOs')>()), usePlatform: () => 'os'}));
// the estimate at once for every input
vi.mock('@/lib/usePlannerEstimate', () => ({
  usePlannerEstimate: (input: unknown) => input && {input, estimate: {loops: [], stripes: [[{x: 0, y: 0}, {x: 4, y: 0}]]}},
}));

const {useMowPlan} = await import('./useMowPlan');

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k)});

const SETTINGS = {
  settings: {
    mower_width: {value: 0.18},
    drive: {value: 'forward', choices: ['forward', 'slope', 'reverse', 'strip'], ignored: 'MowBite OS: drives forwards only'},
  },
};
const outline = [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 1}, {x: 0, y: 1}];
const mapWith = (planner?: Record<string, unknown>) =>
  ({areas: [{id: 'a', outline, properties: {type: 'mow', name: 'Path', planner}}], docking_stations: []}) as unknown as MowerMap;

const render = (map: MowerMap, showStripes = true) => {
  effects.length = 0;
  return rendered(useMowPlan, {
    params: {},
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
const answered = async (map: MowerMap, showStripes = true) => {
  render(map, showStripes);
  effects.forEach((run) => run());
  await new Promise((done) => setTimeout(done, 20));
  return render(map, showStripes);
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
