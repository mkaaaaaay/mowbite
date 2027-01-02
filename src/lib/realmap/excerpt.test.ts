import {gardenThings} from '@/components/gardenLook';
import type {MapArea, Point} from '@/hooks/useMowerMap';
import {containsPoint} from '@/lib/geometry';
import {nearestEdge} from '@/lib/mowDirection';
import {describe, expect, it} from 'vitest';
import {excerptOf, mainLawn, marksOn, mowerSpot} from './excerpt';
import type {Box} from './world';

const rect = (left: number, low: number, right: number, high: number) => [[left, low], [right, low], [right, high], [left, high]].map(([x, y]) => ({x, y}));
const area = (id: string, type: string, outline: Point[], name = '', more = {}): MapArea => ({id, outline, properties: {type, name, ...more}}) as MapArea;
const PHONE = {wide: 382, high: 430, covered: 92};
const middle = ([left, low, right, high]: Box) => ({x: (left + right) / 2, y: (low + high) / 2});

describe('the part of the garden shown', () => {
  it('is the biggest lawn that is mowed', () => {
    const areas = [area('a', 'mow', rect(0, 0, 4, 4)), area('b', 'mow', rect(0, 0, 9, 9), '', {active: false}), area('c', 'mow', rect(0, 0, 8, 8), '', {mowable: false}), area('d', 'mow', rect(0, 0, 6, 5))];
    expect(mainLawn(areas)?.id).toBe('d');
    expect(mainLawn(areas.slice(1, 3))).toBeNull();
    expect(mainLawn([])).toBeNull();
  });
  it('has all of a lawn that fits, in the middle of what is seen', () => {
    const {box, seen} = excerptOf(rect(10, 20, 18, 26), [], PHONE);
    expect(box[2] - box[0]).toBeCloseTo(8 * 1.12);
    expect(middle(seen)).toEqual({x: expect.closeTo(14), y: expect.closeTo(23)});
    // as high for its width as the picture, what's covered lies under what's seen
    expect((box[3] - box[1]) / (box[2] - box[0])).toBeCloseTo(PHONE.high / PHONE.wide);
    expect(box[3]).toBe(seen[3]);
    expect(((seen[1] - box[1]) * PHONE.wide) / (box[2] - box[0])).toBeCloseTo(92);
  });
  it('is 5 m wide round a tiny lawn and 14 m of a big one', () => {
    const wide = (lawn: Point[]) => {
      const {box} = excerptOf(lawn, [], PHONE);
      return box[2] - box[0];
    };
    expect(wide(rect(0, 0, 2, 2))).toBeCloseTo(5);
    expect(wide(rect(0, 0, 35, 30))).toBeCloseTo(14);
    expect(wide(rect(0, 0, 2, 40))).toBeCloseTo(14);
  });
  it('goes round the thing nearest to the middle of a big lawn, but not over its edge', () => {
    const lawn = rect(0, 0, 40, 30);
    const at = (...marks: Point[]) => middle(excerptOf(lawn, marks, PHONE).seen);
    expect(at()).toEqual({x: expect.closeTo(20), y: expect.closeTo(15)});
    expect(at({x: 38, y: 28}, {x: 24, y: 12})).toEqual({x: expect.closeTo(24), y: expect.closeTo(12)});
    const {seen} = excerptOf(lawn, [{x: 39, y: 1}], PHONE);
    expect(seen[2]).toBeCloseTo(40);
    expect(seen[1]).toBeCloseTo(0);
  });
  it('counts trees, beds and obstacles on it, nothing else standing there', () => {
    const lawn = area('lawn', 'mow', rect(0, 0, 20, 20));
    const pin = (id: string, x: number, y: number) => area(id, 'decor', rect(x - 0.05, y - 0.05, x + 0.05, y + 0.05), '', {pin: true});
    const areas = [lawn, area('bed', 'obstacle', rect(4, 4, 6, 6), 'Beet'), area('path', 'nav', rect(8, 8, 9, 9)), area('away', 'obstacle', rect(30, 4, 32, 6)), pin('tree', 10, 10), pin('chair', 12, 12)];
    const look = gardenThings(areas, {tree: 'tree', chair: 'bench'}, null, {minX: 0, minY: 0, m: 10, padX: 0, padY: 0});
    expect(marksOn(lawn, areas, look)).toEqual([{x: 5, y: 5}, {x: expect.closeTo(10), y: expect.closeTo(10)}]);
  });
});

describe('the mower in it', () => {
  const stripes = {lane: 0.16, angle: 2.5, at: 0.05, rounds: 3, roundsAt: 0.08};
  const size = {long: 0.6, wide: 0.42};
  const lawn = area('lawn', 'mow', rect(0, 0, 10, 8));
  const place: Box = [0, 4, 10, 7];

  it('stands on a lane along it, heading to the right', () => {
    const spot = mowerSpot(lawn, [lawn], [], stripes, size, place)!;
    const lanes = (-Math.sin(stripes.angle) * spot.x + Math.cos(stripes.angle) * spot.y - stripes.at) / stripes.lane;
    expect(lanes).toBeCloseTo(Math.round(lanes));
    expect(Math.sin(spot.heading - stripes.angle)).toBeCloseTo(0);
    expect(Math.cos(spot.heading)).toBeGreaterThan(0);
    expect(Math.hypot(spot.x - 5, spot.y - 5.5)).toBeLessThan(0.2);
  });
  it('keeps clear of the edges, what stands there and the pictures over the lawn', () => {
    const bed = area('bed', 'obstacle', rect(3, 4.5, 6, 6.5));
    const tree = {x: 7.5, y: 5.5, r: 1};
    const spot = mowerSpot(lawn, [lawn, bed], [tree], stripes, size, place)!;
    expect(containsPoint(lawn.outline, spot.x, spot.y)).toBe(true);
    for (const o of [lawn, bed]) expect(nearestEdge(spot, o.outline).dist).toBeGreaterThan(0.5);
    expect(Math.hypot(spot.x - tree.x, spot.y - tree.y)).toBeGreaterThan(1.36);
    expect(spot.y).toBeGreaterThan(4.36);
  });
  it('is left out where it has no room', () => {
    expect(mowerSpot(lawn, [lawn], [], stripes, size, [0, 4, 10, 4.5])).toBeNull();
    expect(mowerSpot(lawn, [lawn], [{x: 5, y: 5, r: 9}], stripes, size, place)).toBeNull();
    const tiny = area('tiny', 'mow', rect(0, 0, 1, 1));
    expect(mowerSpot(tiny, [tiny], [], stripes, size, [-2, 0, 3, 3])).toBeNull();
  });
  it('minds nothing the lawn lies on', () => {
    const under = area('under', 'nav', rect(-5, -5, 20, 20));
    expect(mowerSpot(lawn, [under, lawn], [], stripes, size, place)).toEqual(mowerSpot(lawn, [lawn], [], stripes, size, place));
  });
});
