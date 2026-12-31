import {describe, expect, it} from 'vitest';
import {seenFromAbove} from './above';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {loaded} from './testModels';

describe('a mower from above', () => {
  it.each(Object.keys(MOWERS) as MowerKey[])('%s: all of it, its stop button on it', async (key) => {
    const {order, corners, size, stop} = seenFromAbove(await loaded(key), true);
    expect(Math.max(...order.subarray(0, 3000))).toBeLessThan(corners.length / 10);
    // longer than wide, and as big as a mower
    expect(size[0]).toBeGreaterThan(size[1]);
    expect(size[0] * 2).toBeGreaterThan(0.4);
    expect(size[0] * 2).toBeLessThan(1.3);
    expect(Math.abs(stop.x) + stop.rx).toBeLessThanOrEqual(1);
    expect(Math.abs(stop.y) + stop.ry).toBeLessThanOrEqual(1);
  });
  it('without its logo where that is off', async () => {
    const models = await loaded('tron');
    expect(seenFromAbove(models, false).order.length).toBeLessThan(seenFromAbove(models, true).order.length);
  });
});
