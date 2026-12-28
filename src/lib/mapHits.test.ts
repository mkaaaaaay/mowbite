import {describe, expect, it} from 'vitest';
import {closed, thingsAt, type Drawn} from './mapHits';

const square = (x: number, y: number, size: number) => [
  {x, y},
  {x: x + size, y},
  {x: x + size, y: y + size},
  {x, y: y + size},
];
const line = (y: number) => [
  {x: 0, y},
  {x: 10, y},
];

describe('what of the map is tapped', () => {
  it('is the points first, then the lines, the nearest first, then the areas', () => {
    const drawn: Drawn[] = [
      {key: 'mower', points: [{x: 5.4, y: 5}]},
      {key: 'dock', points: [{x: 5.1, y: 5}]},
      {key: 'track', lines: [line(5.3)]},
      {key: 'planTodo', lines: [line(9), line(5.1)]},
      {key: 'mow', outlines: [square(0, 0, 10)]},
    ];
    expect(thingsAt({x: 5, y: 5}, 0.5, drawn)).toEqual(['dock', 'mower', 'planTodo', 'track', 'mow']);
    expect(thingsAt({x: 5, y: 5}, 0.2, drawn)).toEqual(['dock', 'planTodo', 'mow']);
    expect(thingsAt({x: 2, y: 7}, 0.5, drawn)).toEqual(['mow']);
    expect(thingsAt({x: -3, y: 7}, 0.5, drawn)).toEqual([]);
  });

  it('is five at most, the uppermost area always one of them', () => {
    const points = (['mower', 'dock', 'seen', 'margins', 'checks', 'order'] as const).map((key) => ({key, points: [{x: 5, y: 5}]}));
    const areas: Drawn[] = [
      {key: 'obstacle', outlines: [square(4, 4, 2)]},
      {key: 'mow', outlines: [square(0, 0, 10)]},
    ];
    expect(thingsAt({x: 5, y: 5}, 0.5, [...areas, ...points])).toEqual(['mower', 'dock', 'seen', 'margins', 'obstacle']);
    expect(thingsAt({x: 5, y: 5}, 0.5, points)).toHaveLength(5);
  });

  it('is a thing once, a big one from its rim on, a small area from beside it and a strip as wide as it is', () => {
    expect(thingsAt({x: 5, y: 5}, 0.2, [{key: 'seen', points: [{x: 6, y: 5, r: 0.9}]}])).toEqual(['seen']);
    expect(thingsAt({x: 5, y: 5}, 0.2, [{key: 'mow', outlines: [square(0, 0, 10), square(4, 4, 3)]}])).toEqual(['mow']);
    const beside: Drawn[] = [{key: 'obstacle', outlines: [square(5.3, 5, 0.3)]}];
    expect([thingsAt({x: 5, y: 5}, 0.4, beside), thingsAt({x: 5, y: 5}, 0.1, beside)]).toEqual([['obstacle'], []]);
    expect(thingsAt({x: 5, y: 5}, 0.4, [{key: 'mow', outlines: [square(5.3, 5, 3)]}])).toEqual([]);
    const strip = (wide: number): Drawn[] => [{key: 'swath', strips: {lines: [line(5.2)], wide}}];
    expect([thingsAt({x: 5, y: 5}, 0.4, strip(0.1)), thingsAt({x: 5, y: 5}, 0, strip(0.25))]).toEqual([[], ['swath']]);
    expect(thingsAt({x: 5, y: 5}, 0.1, [{key: 'keptOut', discs: [{x: 5, y: 6, r: 1.1}]}])).toEqual(['keptOut']);
  });

  it('has the last side of an outline too', () => {
    const drawn: Drawn[] = [{key: 'edge', lines: [closed(square(0, 0, 10))]}];
    expect(thingsAt({x: 0.1, y: 5}, 0.2, drawn)).toEqual(['edge']);
    expect(thingsAt({x: 5, y: 5}, 0.2, [{key: 'edge', lines: [[]]}, {key: 'body'}])).toEqual([]);
  });
});
