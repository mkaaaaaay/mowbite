import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MowerEvent} from '@/lib/events';
import type {PlanPath} from '@/lib/planProgress';
import {RpcError} from '@/lib/rpc';
import {effects, newPage, rendered} from '@/test/hooks';
import type {MowerMap} from './useMowerMap';
import type {MowerState} from './useMowerState';

const mower = vi.hoisted(() => ({asked: 0, ask: (async () => null) as () => Promise<unknown>}));
vi.mock('react', async (orig) => ({...(await orig<typeof import('react')>()), ...(await import('@/test/hooks')).react}));
vi.mock('@/lib/areaPlan', async (orig) => ({
  ...(await orig<typeof import('@/lib/areaPlan')>()),
  mowerPaths: () => {
    mower.asked++;
    return mower.ask();
  },
}));
vi.mock('./useLeftoverRun', () => ({useLeftoverRun: () => false}));
vi.mock('./useLeftoversBefore', () => ({useLeftoversSource: () => null}));
vi.mock('./useMowerTrack', () => ({useRunningJob: () => 'j'}));
vi.mock('@/lib/history', async (orig) => ({...(await orig<typeof import('@/lib/history')>()), historyDays: async () => []}));

const {usePlanProgress} = await import('./usePlanProgress');

const map = {areas: [{id: 'a', outline: [], properties: {type: 'mow'}}]} as unknown as MowerMap;
// two lanes of 10 m, 10 poses a meter
const paths: PlanPath[] = [0, 1].map((y) => ({outline: false, points: [{x: 0, y}, {x: 10, y}], index: [0, 100]}));
const state = (more: Partial<MowerState> = {}) =>
  ({current_state: 'MOWING', current_area: 0, current_path: 1, current_path_index: 0, pose: {x: 0, y: 0}, ...more}) as MowerState;

const render = (events?: MowerEvent[], more?: Partial<MowerState>) => {
  effects.length = 0;
  return rendered(usePlanProgress, state(more), map, events);
};
// drawn and its effects run once, answers the ways to end them
const mounted = (events?: MowerEvent[]) => {
  render(events);
  return effects.map((run) => run());
};
const answered = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers({now: new Date('2026-09-10T12:00:00')});
  newPage();
  mower.asked = 0;
});
afterEach(() => vi.useRealTimers());

describe('usePlanProgress', () => {
  it.each([
    ['none', async () => null],
    ['a failed one', () => Promise.reject(new Error('timeout'))],
  ])('asks for the plan again after a while when the answer was %s', async (_, first) => {
    mower.ask = first;
    const stops = mounted();
    await answered();
    expect(render()).toBeNull();
    expect(mower.asked).toBe(1);
    mower.ask = async () => paths;
    await vi.advanceTimersByTimeAsync(60000);
    expect(mower.asked).toBe(2);
    expect(render()?.fraction).toBeCloseTo(0.5);
    // once it has it not again
    await vi.advanceTimersByTimeAsync(600000);
    expect(mower.asked).toBe(2);
    stops.forEach((stop) => stop?.());
  });

  it("takes the planner's no for one", async () => {
    mower.ask = () => Promise.reject(new RpcError('planner.plan', -32602, 'no plan', {code: 'NO_PLAN'}));
    mounted();
    await answered();
    await vi.advanceTimersByTimeAsync(600000);
    expect(mower.asked).toBe(1);
    expect(render()).toBeNull();
  });

  it('leaves a piece that stays unmowed out of the time left, not out of the progress', async () => {
    mower.ask = async () => paths;
    const at = Date.now() / 1000;
    const ev = (t: number, type: string, more: Partial<MowerEvent> = {}): MowerEvent => ({id: type, t: at + t, type, job_id: 'j', ...more});
    // 10 m in 100 s so far
    const events = [ev(-110, 'AREA', {area_id: 'a'}), ev(-100, 'BLADES', {enabled: true})];
    mounted(events);
    await answered();
    const left = {path: 0, first: 40, last: 60};
    expect(render(events, {left_out: [{...left, retry: true}]})).toMatchObject({todoLength: 12, fraction: 0.4, secondsLeft: 150});
    expect(render(events, {left_out: [{...left, retry: false}]})).toMatchObject({todoLength: 12, fraction: 0.4, secondsLeft: 125});
  });

  it('stops asking when the area is over', async () => {
    mower.ask = async () => null;
    const stops = mounted();
    await answered();
    stops.forEach((stop) => stop?.());
    await vi.advanceTimersByTimeAsync(600000);
    expect(mower.asked).toBe(1);
  });
});
