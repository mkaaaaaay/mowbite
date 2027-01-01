import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MowerEvent} from './events';

const mower = vi.hoisted(() => ({days: {} as Record<string, object[]>, asked: [] as string[]}));
vi.mock('./rpc', async (original) => ({
  ...(await original<typeof import('./rpc')>()),
  callRpc: async (_: string, params?: {date: string}) => {
    if (!params) return Object.keys(mower.days);
    mower.asked.push(params.date);
    return mower.days[params.date];
  },
}));

const day = (d: number) => `202612${String(d).padStart(2, '0')}`;
const at = (d: number, h: number) => Date.UTC(2026, 11, d, h) / 1000;
const crash = (d: number, h: number, reason = 'KERNEL_CRASH', more: Partial<MowerEvent> = {}) => ({id: `${reason}${d}${h}`, t: at(d, h), type: 'UNEXPECTED_RESTART', reason, ...more});

describe('the crashes behind the count of a part', () => {
  let lib: typeof import('./crashes');
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 28, 12));
    vi.resetModules();
    mower.asked = [];
    mower.days = {
      [day(20)]: [crash(20, 9)],
      [day(25)]: [crash(25, 8), crash(25, 11, 'OS_CRASH')],
      [day(26)]: [crash(26, 16)],
      [day(27)]: [],
      [day(28)]: [crash(28, 5, 'POWER_LOSS'), crash(28, 9, 'NODE_STALLED'), crash(28, 10), {type: 'INCIDENT', t: at(28, 10) + 2, incident: 'inc1', reason: 'UNEXPECTED_RESTART'}],
    };
    lib = await import('./crashes');
  });
  afterEach(() => vi.useRealTimers());
  const times = async (...args: Parameters<typeof lib.crashesOf>) => (await lib.crashesOf(...args)).map((c) => c.event.t);

  it('are its own ones since the update, the newest first, with the incident kept about them', async () => {
    const found = await lib.crashesOf('kernel', 5, at(24, 20));
    expect(found.map((c) => [c.event.t, c.incident])).toEqual([
      [at(28, 10), 'inc1'],
      [at(26, 16), undefined],
      [at(25, 8), undefined],
    ]);
    // a part of it that hung is a crash of MowBite OS, a power cut isn't
    expect(await times('os', 5, at(24, 20))).toEqual([at(28, 9), at(25, 11)]);
  });

  it('leaves out what was before the update, also on the same day', async () => {
    expect(await times('kernel', 5, at(25, 9))).toEqual([at(28, 10), at(26, 16)]);
  });

  it('asks for no day more than the count needs', async () => {
    expect(await times('kernel', 2, at(20, 0))).toEqual([at(28, 10), at(26, 16)]);
    expect(mower.asked).toEqual([day(28), day(27), day(26)]);
  });

  it('goes back until there are enough when it is not known since when', async () => {
    expect(await times('kernel', 4, null)).toEqual([at(28, 10), at(26, 16), at(25, 8), at(20, 9)]);
  });

  it('tells when the kernel crashed, not when it came back', () => {
    const t = at(28, 10);
    expect(lib.crashedAt({event: {...crash(28, 10), crashed_at: t - 90} as MowerEvent})).toBe(t - 90);
    expect(lib.crashedAt({event: {...crash(28, 10), crashed_at: null} as MowerEvent})).toBe(t);
  });

  it('are only told of the kernel and MowBite OS', () => {
    expect(['kernel', 'os', 'base', 'host', 'app', 'planner'].filter(lib.tellsCrashes)).toEqual(['kernel', 'os']);
  });
});
