import {describe, expect, it} from 'vitest';
import type {TrackSegment} from '@/hooks/useMowHistory';
import {lanesBeside, measuredStripeAngle, stripeAngleDiff} from './mowDirection';

const rect = [
  {x: 1, y: -3},
  {x: 7, y: -3},
  {x: 7, y: 6},
  {x: 1, y: 6},
];

// a closed lap inset by d, sampled every 10 cm
function lap(d: number): [number, number][] {
  const c: [number, number][] = [
    [1 + d, -3 + d],
    [7 - d, -3 + d],
    [7 - d, 6 - d],
    [1 + d, 6 - d],
    [1 + d, -3 + d],
  ];
  const pts: [number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = c[i];
    const [bx, by] = c[i + 1];
    const n = Math.round(Math.hypot(bx - ax, by - ay) / 0.1);
    for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return pts;
}

// horizontal stripes through the inside
function stripes(): [number, number][] {
  const pts: [number, number][] = [];
  for (let y = -1; y <= 4; y += 0.5) {
    const dir = Math.round(y * 2) % 2 === 0 ? 1 : -1;
    for (let k = 0; k <= 40; k++) pts.push([dir > 0 ? 2 + k * 0.1 : 6 - k * 0.1, y]);
  }
  return pts;
}

const seg = (points: [number, number][]): TrackSegment => ({points, attributes: {blades: true}}) as unknown as TrackSegment;

describe('measuredStripeAngle', () => {
  it('ignores outline passes even when the pass count is unknown', () => {
    expect(measuredStripeAngle([seg(lap(0.3)), seg(lap(0.5)), seg(lap(0.7))], rect, 0.2)).toBeNull();
  });
  it('finds the stripe direction', () => {
    const r = measuredStripeAngle([seg(lap(0.3)), seg(stripes())], rect, 0.2);
    expect(r).not.toBeNull();
    expect(Math.abs(stripeAngleDiff(r!.angleDeg, 0))).toBeLessThan(2);
  });
});

describe('lanesBeside', () => {
  it('is where the lanes are, on the side of the angle set', () => {
    expect(lanesBeside(20, 28)).toBe(28);
    expect(lanesBeside(242, 70)).toBe(250);
    expect(lanesBeside(359, 7)).toBe(7);
    expect(lanesBeside(-10, 178)).toBe(358);
    expect(lanesBeside(2, 174)).toBe(354);
  });

  it('takes the bigger number at 90° from it', () => {
    expect(lanesBeside(20, 110)).toBe(290);
    expect(lanesBeside(242, 152)).toBe(332);
  });

  it('is nothing under 1° from it', () => {
    expect(lanesBeside(20, 20)).toBeUndefined();
    expect(lanesBeside(200, 20.9)).toBeUndefined();
    expect(lanesBeside(0, 179.5)).toBeUndefined();
    expect(lanesBeside(20, 20.9999)).toBe(21);
  });

  it('stays the end the lanes start from where the plan says it', () => {
    expect(lanesBeside(242, 70, true)).toBe(70);
    expect(lanesBeside(20, 200, true)).toBe(200);
  });
});
