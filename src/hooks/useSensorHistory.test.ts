import {describe, expect, it} from 'vitest';
import {addLive, addOsHistory, type Sample} from './useSensorHistory';

const H = 3600;
const answer = (from: number, points: unknown[], step = 300) => ({step, from, to: from + H, truncated: false, sensors: [{sensor_id: 'v', points}]});

describe('the live samples', () => {
  const add = (values: [number, number][], highest: boolean) => values.reduce((list, [t, v]) => addLive(list, v, t, highest), [] as Sample[]);

  it('one every 5 s, a jolt between two of them only kept where the highest counts', () => {
    const values: [number, number][] = [[0, 1], [1000, 2.4], [2000, 1.1], [5000, 1]];
    expect(add(values, false)).toEqual([{t: 0, v: 1}, {t: 5000, v: 1}]);
    expect(add(values, true)).toEqual([{t: 0, v: 1, hi: 2.4}, {t: 5000, v: 1}]);
  });

  it('for an hour', () => {
    expect(add([[0, 1], [5000, 2], [H * 1000 + 5000, 3]], false).map((s) => s.v)).toEqual([2, 3]);
  });
});

describe("MowBite OS's sensor history", () => {
  it('takes [t, min, avg, max] per step and leaves out what is no point', () => {
    const got = addOsHistory({}, 300000, answer(1000 * H, [[1000 * H, 1, 2, 3], [1000 * H + 300, null, 2, 3], 'x']), 1000 * H * 1000);
    expect(got).toEqual({v: [{t: 1000 * H * 1000, v: 2, lo: 1, hi: 3}]});
  });

  it('asked again from its newest step on: that one comes anew, older ones stay within 48 h', () => {
    const now = 1000 * H;
    const known = {v: [{t: (now - 49 * H) * 1000, v: 1}, {t: (now - 600) * 1000, v: 1}, {t: (now - 300) * 1000, v: 1}], w: [{t: (now - 600) * 1000, v: 5}]};
    const got = addOsHistory(known, 300000, answer(now - 300, [[now - 300, 1, 4, 6], [now, 2, 3, 4]]), now * 1000);
    expect(got.v.map((s) => [s.t / 1000 - now, s.v])).toEqual([[-600, 1], [-300, 4], [0, 3]]);
    expect(got.w).toHaveLength(1);
  });

  it('starts anew with another step', () => {
    const got = addOsHistory({w: [{t: 0, v: 5}]}, 300000, answer(1000 * H, [], 900), 1000 * H * 1000);
    expect(got).toEqual({v: []});
  });

  it("files a sensor under OpenMower's id, also by its own key", () => {
    const h = {...answer(H, [[H, 1, 2, 3]]), sensors: [{sensor_id: 'blade_rpm', key: 'blade_rpm', points: [[H, 1, 2, 3]]}]};
    expect(Object.keys(addOsHistory({}, 300000, h, H * 1000))).toEqual(['om_mow_motor_rpm']);
  });
});
