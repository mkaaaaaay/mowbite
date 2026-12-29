import {describe, expect, it} from 'vitest';
import {between, growing, lookedAt, near, reachFor, SMALL_LIMITS, slidBy, LARGE_LIMITS, turnedBy, withStation, zoomedBy} from './camera';
import {MOWERS} from './mowers';

const {start: START, small: SMALL} = MOWERS.tron.views;

describe('looking at the mower', () => {
  it('turns and zooms within its limits', () => {
    expect(turnedBy(SMALL, 0, 9999, SMALL_LIMITS).pitch).toBe(1.3);
    expect(turnedBy(SMALL, 0, -9999, SMALL_LIMITS).pitch).toBe(0.08);
    expect(turnedBy(START, 10, 0, LARGE_LIMITS).yaw).toBeCloseTo(START.yaw - 0.09);
    expect(zoomedBy(SMALL, 0.01, SMALL_LIMITS).distance).toBe(0.55);
    expect(zoomedBy(START, 100, LARGE_LIMITS).distance).toBe(5);
  });

  it('goes back the short way round', () => {
    const far = {...START, yaw: START.yaw + 2 * Math.PI - 0.2};
    expect(between(far, START, 0.5).yaw).toBeCloseTo(far.yaw + 0.1);
    expect(near(between(far, START, 1), START)).toBe(true);
  });

  it('keeps the mower in the picture when slid', () => {
    const t = slidBy(START, 1e6, 1e6, 100).target;
    expect(Math.abs(t[1])).toBeLessThanOrEqual(0.6);
    expect(t[0]).toBeLessThanOrEqual(0.9);
  });

  it('hides the lines once turned, the values too close up', () => {
    expect(lookedAt(SMALL, SMALL)).toEqual({turned: false, close: false});
    expect(lookedAt({...SMALL, yaw: 2}, SMALL)).toEqual({turned: true, close: false});
    expect(lookedAt({...SMALL, distance: 0.6}, SMALL)).toEqual({turned: true, close: true});
  });

  it('gets the station into the picture', () => {
    expect(withStation(START, {x: 0, y: 0})).toEqual({...START, field: 1.45});
    const r = reachFor({x: 0, y: 0}, {x: -1.5, y: 0, turn: 0}, 1);
    const l = withStation(START, r);
    expect(l.distance).toBeGreaterThan(START.distance);
    expect(l.field).toBeGreaterThan(2);
    expect(l.target[0]).toBeLessThan(START.target[0]);
  });

  it('grows out of the small picture: as big and at the same place first, the large one at the end', () => {
    const [from, to] = [{...SMALL, field: 0.78, grass: 0.85}, {...START, field: 1.45, grass: 1}];
    const [small, large] = [{left: 20, top: 100, width: 400, height: 200}, {left: 0, top: 0, width: 800, height: 600}];
    const first = growing(from, small, to, large, 0);
    expect(first).toMatchObject({yaw: from.yaw, pitch: from.pitch, target: from.target, field: 0.78});
    expect(first.distance).toBeCloseTo(3 * from.distance);
    expect(first.shift![0]).toBeCloseTo(-180 / 400);
    expect(first.shift![1]).toBeCloseTo(100 / 300);
    const end = growing(from, small, to, large, 1);
    expect(end).toMatchObject({distance: to.distance, field: 1.45, grass: 1});
    expect(end.shift!.map(Math.abs)).toEqual([0, 0]);
  });
});
