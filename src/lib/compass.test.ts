import {expect, it} from 'vitest';
import {compass} from './compass';

it('the nearest point of the compass, clockwise from east, over the full turn too', () => {
  expect([0, 44, 90, 180, 270, 337, 338, 360, -90, 725].map(compass)).toEqual(['east', 'southeast', 'south', 'west', 'north', 'northeast', 'east', 'east', 'north', 'east']);
});
