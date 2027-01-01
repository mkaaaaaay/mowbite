import {describe, expect, it, vi} from 'vitest';
import {gauge} from './usePictures';

// whether it goes on after that many pictures that take so long each (ms)
const run = (can: ReturnType<typeof gauge>, ms: number, count: number) => Array.from({length: count}, () => can.took(ms)).at(-1);

describe('what a device can take', () => {
  it('stays at its step at 60 pictures a second', () => {
    const down = vi.fn();
    expect(run(gauge(3, 0, down), 17, 500)).toBe(true);
    expect(down).not.toHaveBeenCalled();
  });
  it('steps down where it is too slow, and stays at the lowest at 25 a second', () => {
    const down = vi.fn();
    const can = gauge(3, 0, down);
    expect(run(can, 40, 500)).toBe(true);
    expect(down.mock.calls).toEqual([[1], [2]]);
    expect(can.step()).toBe(2);
  });
  it('gives up where even the lowest is much too slow', () => {
    expect(run(gauge(3, 0, () => {}), 180, 200)).toBe(false);
  });
  it('gives up soon where a picture takes seconds, not after a pause', () => {
    const can = gauge(3, 0, () => {});
    expect([5000, 17, 9000, 17, 400, 17].every((ms) => can.took(ms))).toBe(true);
    expect([2000, 2000, 2000].every((ms) => can.took(ms))).toBe(true);
    expect(can.took(2000)).toBe(false);
  });
});
