import {describe, expect, it} from 'vitest';
import {checkAntenna} from './AntennaFields';

describe('checkAntenna', () => {
  const mower = {x: 0.1, y: 0.02};

  it('takes two numbers in cm and says whether they differ from the mower', () => {
    expect(checkAntenna({x: '10', y: '2'}, mower)).toMatchObject({bad: null, changed: null});
    expect(checkAntenna({x: '12,5', y: '-3'}, mower)).toMatchObject({bad: null, changed: {x: 0.125, y: -0.03}});
  });

  it('names an empty or odd field instead of taking it as 0 or ignoring it', () => {
    expect(checkAntenna({x: '12', y: ''}, mower)).toMatchObject({bad: 'antenna_y', changed: null});
    expect(checkAntenna({x: '', y: '5'}, mower)).toMatchObject({bad: 'antenna_x', changed: null});
    expect(checkAntenna({x: '1', y: 'a'}, mower).bad).toBe('antenna_y');
  });
});
