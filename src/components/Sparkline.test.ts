import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import Sparkline from './Sparkline';

// a value a day, then a week without one
const samples = [0, 1, 2, 9, 10].map((day, i) => ({t: day * 86_400_000, v: [80, 60, 120, 250, 75][i]}));
const lines = (joined: boolean) => renderToStaticMarkup(createElement(Sparkline, {samples, joined})).match(/<polyline/g)?.length ?? 0;

describe('Sparkline', () => {
  it('draws no line over a time without values, joined one goes through all of them (a charge each)', () => {
    expect(lines(false)).toBe(2);
    expect(lines(true)).toBe(1);
  });

  it('draws what lies between the lowest and the highest only when asked to, over no gap either', () => {
    const steps = samples.map((s) => ({...s, lo: s.v - 5, hi: s.v + 5}));
    const areas = (band: boolean) => renderToStaticMarkup(createElement(Sparkline, {samples: steps, bare: true, band})).match(/<polygon points="([^"]+)"/g) ?? [];
    expect(areas(false)).toHaveLength(0);
    expect(areas(true).map((p) => p.split(' ').length - 1)).toEqual([6, 4]);
  });
});
