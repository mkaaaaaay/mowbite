import {describe, expect, it} from 'vitest';
import {mownBand, steadyBand, stretchesNear} from './mown';

const cut = {blade: 0.28, bladeAhead: 0.23, bladeOffset: 0};
const p = (x: number, y: number, b?: boolean) => ({x, y, b});
const corners = (band: Float32Array) => Array.from({length: band.length / 3}, (_, i) => [...band.slice(3 * i, 3 * i + 3)]);

describe('the lawn cut round the mower', () => {
  it('finds the long lanes going past, also with both their ends far off', () => {
    const trail = [[p(-50, 0, true), p(50, 0, true)], [p(50, 0, true), p(50, 9, true), p(-50, 9, true)]];
    expect(stretchesNear(trail, {x: 0, y: 1}, 3)).toEqual([[p(-50, 0, true), p(50, 0, true)]]);
  });

  it('goes on from one piece of the trail to the next, and stops with the blade off', () => {
    const trail = [[p(0, 0, true), p(1, 0, true)], [p(1, 0, true), p(2, 0, true), p(3, 0, false), p(4, 0, false)]];
    expect(stretchesNear(trail, {x: 1, y: 0}, 9)).toEqual([[p(0, 0, true), p(1, 0, true), p(2, 0, true)]]);
  });

  it('is a bit wider than the blade and round at its ends, where the blade was ahead of the mower', () => {
    const all = corners(mownBand([[p(0, 0), p(2, 0)]], cut).band!);
    const [xs, ys] = [all.map(([x]) => x), all.map(([, y]) => y)];
    expect(Math.min(...xs)).toBeCloseTo(0.23 - 0.165);
    expect(Math.max(...xs)).toBeCloseTo(2.23 + 0.165);
    expect(Math.min(...ys)).toBeCloseTo(-0.165);
    expect(Math.max(...ys)).toBeCloseTo(0.165);
  });

  it('leaves no grass between lanes a few centimetres apart, more of it stays', () => {
    const ys = (y: number) => corners(mownBand([[p(0, y), p(2, y)]], cut).band!).map((c) => c[1]);
    const gap = (apart: number) => Math.min(...ys(cut.blade + apart)) - Math.max(...ys(0));
    expect(gap(0.045)).toBeLessThan(0);
    expect(gap(0.12)).toBeCloseTo(0.07);
  });

  it('is lighter one way than back', () => {
    const light = (band: Float32Array, y: number) => corners(band).filter((c) => Math.abs(c[1] - y) < 0.2).map((c) => c[2]);
    const band = mownBand([[p(0, 0), p(2, 2)], [p(3, 1), p(1, -1)]], cut).band!;
    const lights = corners(band).map((c) => c[2]);
    expect(Math.max(...lights)).toBeCloseTo(1);
    expect(Math.min(...lights)).toBeCloseTo(0);
    expect(new Set(light(mownBand([[p(0, 0), p(2, 0)], [p(0, 1), p(2, 1)]], cut).band!, 0)).size).toBe(1);
  });

  it('keeps the light lanes light while they lie about north to south', () => {
    const bandOf = steadyBand();
    // the first lane goes up, a hair to the left or the right of straight
    const first = [0, 1, -1, 1, -1].map((lean) => {
      const band = bandOf([[p(0, 0), p(lean * 0.01, 4)], [p(1, 4), p(1 + lean * 0.01, 0)]], cut)!;
      return Math.round(corners(band)[0][2]);
    });
    expect(new Set(first).size).toBe(1);
  });

  it('is none without a stretch', () => expect(mownBand([], cut).band).toBeNull());
});
