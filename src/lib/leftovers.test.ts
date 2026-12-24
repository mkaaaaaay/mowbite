import {describe, expect, it, vi} from 'vitest';
import {askLeftovers, keepArmed, leftoverAreas, leftoverPaths, leftoversHandedOut, readLeftovers, START_WAIT_S, startArmed, stillArmed, watchStart} from './leftovers';

const rpc = vi.hoisted(() => ({lines: [] as {t: number; msg: string}[], asked: [] as unknown[], areas: {} as Record<string, unknown>}));
vi.mock('./rpc', () => ({
  rpcMethods: async () => new Set(['planner.log', 'planner.leftovers']),
  callRpc: async (method: string, params: unknown) => {
    rpc.asked.push([method, params]);
    return method === 'planner.leftovers' ? {areas: rpc.areas} : {lines: rpc.lines};
  },
  callCommand: async (method: string, params: unknown) => {
    rpc.asked.push([`command ${method}`, params]);
    return {areas: rpc.areas};
  },
}));

describe('readLeftovers', () => {
  it('sums what every area has left and keeps the messages', () => {
    const r = readLeftovers({
      file: 'track_7.bin',
      armed: 0,
      areas: {
        a: {paths: [{}, {}], left_m2: 0.07, stats: {leftovers: {left_m2: 0.07, pieces: 1, passes: 2}}},
        b: {paths: [], message: 'nothing left', stats: {leftovers: {left_m2: 0, pieces: 0, passes: 0}}},
        c: {paths: [], message: 'most of the area is left', stats: null},
      },
    });
    expect(r.m2).toBeCloseTo(0.07);
    expect(r.passes).toBe(2);
    expect(r.armed).toBe(0);
    expect(r.file).toBe('track_7.bin');
    expect(r.areas.map((a) => [a.id, a.passes, a.message])).toEqual([
      ['a', 2, undefined],
      ['b', 0, 'nothing left'],
      ['c', 0, 'most of the area is left'],
    ]);
  });

  it('takes the reason an area is left out', () => {
    const r = readLeftovers({
      areas: {
        a: {paths: [], left_m2: 48.2, reason: 'most_left', message: 'most of the area is left (48.2 of 50.1 m2): left out, mow it on its own'},
        b: {paths: [], left_m2: 0.01, reason: 'nothing_left', message: 'nothing left to mow where the mower gets to (0.01 m2 left)'},
      },
    });
    expect(r.areas.map((a) => [a.id, a.reason])).toEqual([
      ['a', 'most_left'],
      ['b', 'nothing_left'],
    ]);
    expect(r.m2).toBe(0);
  });

  it('takes how much of an area was mowed, none from an older planner', () => {
    const r = readLeftovers({
      areas: {
        a: {paths: [{}], left_m2: 0.6, mowed_pct: 98.4},
        b: {paths: [], left_m2: 48.2, mowed_pct: 0, reason: 'most_left'},
        c: {paths: [], left_m2: 0.01},
        d: {paths: [], mowed_pct: '98'},
      },
    });
    expect(r.areas.map((a) => a.mowedPct)).toEqual([98.4, 0, undefined, undefined]);
  });

  it('takes an answer with nothing in it', () => {
    expect(readLeftovers({})).toEqual({areas: [], m2: 0, passes: 0, armed: 0});
  });
});

describe('leftovers handed out', () => {
  const lines = [
    {t: 100, msg: 'MowBite Planner: leftovers armed for 900 s: g 0.06 m2 in 2 passes'},
    {t: 110, msg: 'MowBite Planner: area f, 2 paths, 7995 poses, 524 m, lanes at 153.0 deg, kept from before'},
    {t: 120, msg: 'MowBite Planner: area g, the leftovers: 1 paths, 5 m, 2 passes'},
  ];

  it('takes the areas the planner gave the leftover passes, not the ones only armed or planned', () => {
    expect([...leftoverAreas(lines)]).toEqual(['g']);
  });

  it('asks the planner log from a moment before the area started', async () => {
    rpc.lines = lines;
    expect(await leftoversHandedOut('g', 120.05)).toBe(true);
    expect(rpc.asked.at(-1)).toEqual(['planner.log', {since: 110.05}]);
    expect(await leftoversHandedOut('f', 110.05)).toBe(false);
  });
});


describe('leftover passes', () => {
  it("asks the planner for the area's passes of that mow and reads them like a plan", async () => {
    rpc.areas = {
      a: {area_id: 'a', paths: [{is_outline: false, points: [[0, 0], [2, 0]], pose_index: [0, 4]}], left_m2: 0.3},
    };
    const paths = await leftoverPaths('job1', 'a');
    expect(rpc.asked.at(-1)).toEqual(['planner.leftovers', {job_id: 'job1', area_id: 'a'}]);
    expect(paths).toEqual([{outline: false, points: [{x: 0, y: 0}, {x: 2, y: 0}], index: [0, 4]}]);
  });

  it('gives none for an area without passes', async () => {
    rpc.areas = {b: {area_id: 'b', paths: [], message: 'most of the area is left'}};
    expect(await leftoverPaths('job1', 'b')).toBeNull();
  });
});

describe('leftovers armed while the card was gone', () => {
  it('are there for that mow until the planner lets them go, a start drops them', () => {
    const found = readLeftovers({armed: 900, areas: {a: {paths: [{}], stats: {leftovers: {left_m2: 2, pieces: 1, passes: 1}}}}});
    keepArmed('j', found, 1000);
    expect(stillArmed('j', 1300)).toEqual({found, seconds: 600});
    expect(stillArmed('other', 1300)).toBeNull();
    expect(stillArmed('j', 1900)).toBeNull();
    keepArmed('j', null);
    expect(stillArmed('j', 1300)).toBeNull();
  });
});

describe('the start after the leftovers are armed', () => {
  const found = readLeftovers({armed: 900, areas: {a: {paths: [{}], stats: {leftovers: {left_m2: 2, pieces: 1, passes: 1}}}}});

  it('starts, and not when the request was called off or the card is gone: then it stays armed for the card to say so', () => {
    const start = vi.fn();
    const go = (gone: boolean, connected = true) => startArmed('s', found, {gone: () => gone, connected: () => connected, start});
    expect(go(false)).toBe('started');
    expect(start).toHaveBeenCalledTimes(1);
    // kept until the mower is seen mowing: a start it refuses leaves the planner armed, the card says so again
    expect(stillArmed('s')?.found).toBe(found);
    keepArmed('s', null);
    expect(go(true)).toBe('away');
    expect(start).toHaveBeenCalledTimes(1);
    expect(stillArmed('s')?.found).toBe(found);
    expect(go(false, false)).toBe('offline');
    expect(start).toHaveBeenCalledTimes(1);
    keepArmed('s', null);
  });
});

describe('a start the mower did not take', () => {
  it('says what is still armed after a while, not once called off', () => {
    vi.useFakeTimers();
    try {
      const found = readLeftovers({armed: 900, areas: {a: {paths: [{}], stats: {leftovers: {left_m2: 2, pieces: 1, passes: 1}}}}});
      keepArmed('w', found);
      const said = vi.fn();
      watchStart('w', said);
      vi.advanceTimersByTime((START_WAIT_S - 1) * 1000);
      expect(said).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(said).toHaveBeenCalledWith({found, seconds: 900 - START_WAIT_S});
      const off = vi.fn();
      watchStart('w', off)();
      vi.advanceTimersByTime(START_WAIT_S * 1000);
      expect(off).not.toHaveBeenCalled();
    } finally {
      keepArmed('w', null);
      vi.useRealTimers();
    }
  });
});

describe('asking for the leftovers', () => {
  it('arms them only as a command, sent while connected and never later; a look is a plain call', async () => {
    rpc.asked = [];
    await askLeftovers({jobId: 'j'});
    await askLeftovers({jobId: 'j', arm: true});
    expect(rpc.asked).toEqual([
      ['planner.leftovers', {job_id: 'j'}],
      ['command planner.leftovers', {job_id: 'j', arm: true}],
    ]);
  });
});
