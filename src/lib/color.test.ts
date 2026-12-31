import {expect, it} from 'vitest';
import {asHex, colorDistance, mixOver} from './color';

it('tells how far a color is from the mowing area on the map', () => {
  const lawn = mixOver('#67e087', 0.56, '#30343a');
  expect(lawn).toBe('#4f9465');
  expect(colorDistance(lawn, lawn)).toBe(0);
  expect(colorDistance('#000000', '#ffffff')).toBeCloseTo(100, 0);
  expect(Math.round(colorDistance('#ef5350', lawn))).toBe(94);
  expect(Math.round(colorDistance('#67e087', lawn))).toBe(35);
});

it('takes a short color as a long one', () => {
  expect(asHex('#fA0')).toBe('#ffaa00');
  expect(asHex('#FDD835')).toBe('#fdd835');
});
