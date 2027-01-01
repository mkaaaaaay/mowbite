import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import type {Sizes} from '@/lib/setup';
import {RobotTop} from './RobotTop';

const SIZES = {track: 0.32, wheel_radius: 0.1, wheel_width: 0.04, robot_front: 0.5, robot_rear: 0.11, robot_width: 0.41};
const hood = {id: 'hood', kind: 'body', points: [[0.5, 0.2], [-0.1, 0.2], [-0.1, -0.2], [0.5, -0.2]]};
const wheel = {id: 'wheel_left', kind: 'wheel', points: [[0.1, 0.2], [-0.1, 0.2], [-0.1, 0.18]]};
const drawn = (shape: unknown, mark?: string[], robot_outline: Sizes['settings'][string] = {value: null}) => {
  const settings = {...Object.fromEntries(Object.entries({...SIZES, robot_shape: shape}).map(([k, value]) => [k, {value}])), robot_outline};
  const html = renderToStaticMarkup(createElement(RobotTop, {sizes: {settings} as Sizes, mark}));
  return [...html.matchAll(/data-(?:part|mark)="(\w+)"/g)].map((m) => m[1]);
};

it('draws the drive wheels from the sizes under a shape that leaves them out', () => {
  expect(drawn([hood])).toEqual(['wheel_left', 'wheel_right', 'hood']);
  expect(drawn([hood], ['wheel_left'])).toEqual(['wheel_left', 'wheel_right', 'hood', 'wheel_left']);
});

it('keeps the drive wheels of a shape, and the outline alone without one', () => {
  expect(drawn([hood, wheel])).toEqual(['hood', 'wheel_left']);
  expect(drawn(null)).toEqual(['outline']);
});

it("leaves the platform's shape out once the mower goes by the rectangle of its own sizes", () => {
  const platform = hood.points;
  expect(drawn([hood, wheel], [], {value: platform, default: platform})).toEqual(['hood', 'wheel_left']);
  expect(drawn([hood, wheel], [], {value: [], default: platform})).toEqual(['outline']);
  expect(drawn([hood, wheel], [], {value: [], default: []})).toEqual(['hood', 'wheel_left']);
});
