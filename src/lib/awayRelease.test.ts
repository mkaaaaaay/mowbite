import {beforeEach, describe, expect, it, vi} from 'vitest';

const rpc = vi.hoisted(() => ({log: [] as unknown, fails: false}));
vi.mock('./rpc', () => ({
  callRpc: async () => {
    if (rpc.fails) throw new Error('timeout');
    return rpc.log;
  },
  rpcMethods: async () => null,
}));
import {askRelease, releaseBy, releaseByOs} from './awayRelease';

const change = (t: number, from: string, to: string) => ({t, level: 'WARN', node: '/mower_comms_v2', msg: `Emergency reason changed from: '${from}' to: '${to}'`});

beforeEach(() => {
  rpc.log = [];
  rpc.fails = false;
});

describe('releaseBy', () => {
  it('not after STOP or a lift, whatever else came up', () => {
    for (const r of ['STOP', 'LIFT', 'LIFT_MULTIPLE']) {
      expect(releaseBy([r])).toBe('hands');
      expect(releaseBy(['COLLISION', r])).toBe('hands');
    }
  });
  it('without a reason, or with one this app has no name for, it counts as not reported', () => {
    for (const r of [null, [], ['UNKNOWN'], ['COLLISION', 'SOMETHING_NEW'], ['toString']]) expect(releaseBy(r), String(r)).toBe('silent');
  });
  it('any other reason goes', () => {
    for (const r of [['COLLISION'], ['TIMEOUT_HIGH_LEVEL', 'HIGH_LEVEL'], ['MOWER_RPM_TIMEOUT']]) expect(releaseBy(r)).toBe('ok');
  });
});

it('MowBite OS says it itself, anything but 0 and 1 is not said', () => {
  expect([0, 1, undefined, null, '0', false, 2].map(releaseByOs)).toEqual(['ok', 'hands', 'silent', 'silent', 'silent', 'silent', 'silent']);
});

describe('askRelease', () => {
  const says = (...log: ReturnType<typeof change>[]) => ((rpc.log = log), askRelease());
  it('goes by the last emergency to begin, not by one before', async () => {
    expect(await says(change(100, '', 'LATCH, STOP'), change(1000, '', 'LATCH, COLLISION'))).toBe('ok');
    expect(await says(change(100, '', 'LATCH, COLLISION'), change(1000, '', 'LATCH, STOP'), change(1003, 'LATCH, STOP', 'LATCH'))).toBe('hands');
  });
  it('a lift that came up later counts, also when it is gone again', async () => {
    expect(await says(change(1000, '', 'LATCH, COLLISION'), change(1400, 'LATCH', 'LATCH, LIFT'), change(1500, 'LATCH, LIFT', 'LATCH'))).toBe('hands');
  });
  it("isn't known: its beginning gone from the log, begun without a reason, no line, no answer", async () => {
    expect(await says(change(1300, 'LATCH', 'LATCH, COLLISION'))).toBe('silent');
    expect(await says(change(1000, '', 'LATCH'), change(1300, 'LATCH', 'LATCH, COLLISION'))).toBe('silent');
    expect(await says()).toBe('silent');
    rpc.log = null;
    expect(await askRelease()).toBe('silent');
    rpc.fails = true;
    expect(await askRelease()).toBe('silent');
  });
});
