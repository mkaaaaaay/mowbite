import {describe, expect, it} from 'vitest';
import {boundsOf, fitIn, HEIGHT, PADDING, wholeView, WIDTH} from './mapFrame';

const garden = (width: number, height: number) =>
  boundsOf({areas: [{outline: [{x: 0, y: 0}, {x: width, y: height}]}]} as unknown as Parameters<typeof boundsOf>[0])!;
// how high the garden is drawn in the square
const drawnHeight = (width: number, height: number) => height * fitIn(garden(width, height)).scale;

describe('wholeView', () => {
  it('is the square where all of it is seen', () => {
    expect(wholeView(drawnHeight(10, 30), 1)).toEqual({x: 0, y: 0, size: WIDTH});
    expect(wholeView(drawnHeight(30, 10), 1)).toEqual({x: 0, y: 0, size: WIDTH});
  });

  it('is big enough for a high garden in a low frame, in its middle', () => {
    const height = drawnHeight(10, 30);
    const {x, y, size} = wholeView(height, 0.6);
    expect(size * 0.6).toBeCloseTo(height + 2 * PADDING);
    expect(x + size / 2).toBeCloseTo(WIDTH / 2);
    expect(y + size / 2).toBeCloseTo(HEIGHT / 2);
  });

  it('leaves a wide garden as big as it is', () => {
    expect(wholeView(drawnHeight(30, 10), 0.6).size).toBe(WIDTH);
  });
});
