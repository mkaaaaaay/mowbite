import {describe, expect, it} from 'vitest';
import type {MowerMap} from '@/hooks/useMowerMap';
import {layersOf, type Layer} from '@/lib/mapThings';
import type {MowerBody} from '@/lib/mowerBody';
import type {PlanPiece} from '@/lib/mowPlan';
import {drawnOn} from './mapDrawn';
import type {MapViewProps} from './mapViewProps';

const BODY: MowerBody = {width: 0.41, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0};
const square = (x: number, y: number, size: number) => [
  {x, y},
  {x: x + size, y},
  {x: x + size, y: y + size},
  {x, y: y + size},
];
const map: MowerMap = {
  areas: [
    {id: 'l', properties: {type: 'mow'}, outline: square(0, 0, 10)},
    {id: 'o', properties: {type: 'obstacle'}, outline: square(4, 4, 2)},
  ],
  docking_stations: [],
};
const found = (props: Partial<MapViewProps>, hidden: Layer[] = [], more: Partial<Parameters<typeof drawnOn>[1]> = {}) =>
  new Map(
    drawnOn({map, ...props}, {hidden: new Set(hidden), body: null, blade: null, cut: false, outline: false, grade: null, ...more}).map((d) => [d.key, d]),
  );

describe('what a tap on the map finds', () => {
  it('has the jumps of the plan without the collision check too', () => {
    const jumps = [{x: 1, y: 1}];
    const checks = found({jumpPlaces: jumps, turnPlaces: jumps}, layersOf('warnings'));
    expect([checks.get('jumps')?.points, checks.has('checks')]).toEqual([jumps, false]);
  });

  it('has the plan in pieces by the layers they are drawn in', () => {
    const line = (y: number) => [{x: 0, y}, {x: 9, y}];
    const pieces: PlanPiece[] = [
      {type: 'lane', points: line(1)},
      {type: 'turn', points: line(2)},
      {type: 'transit', points: line(3)},
      {type: 'lane', mopUp: true, points: line(4)},
      {type: 'turn', mopUp: true, points: line(5)},
      {type: 'transit', mopUp: true, points: line(6)},
    ];
    const rows = (hidden: Layer[]) => {
      const at = found({pieces}, hidden);
      return (['stripes', 'planTurns', 'planTransit', 'planMopUp'] as const).map((k) => (at.get(k)?.lines ?? []).map(([p]) => p.y));
    };
    expect(rows([])).toEqual([[1], [2], [3, 6], [4, 5]]);
    expect(rows(['planTransit'])).toEqual([[1], [2], [], [4, 5]]);
    expect(rows(['planMopUp'])).toEqual([[1], [2], [3], []]);
    expect(rows(['planTurns'])).toEqual([[1], [], [3, 6], [4]]);
    expect(rows(['stripes'])).toEqual([[], [], [], []]);
  });

  it('has the plan drawn anyway with its layer off, not what is left of it', () => {
    const lane = [{x: 0, y: 1}, {x: 9, y: 1}];
    const keys = (props: Partial<MapViewProps>) => [...found({stripes: [lane], progress: {todo: [lane]}, ...props}, layersOf('plan')).keys()].filter((k) => k.startsWith('plan') || k === 'stripes');
    expect(keys({})).toEqual([]);
    expect(keys({planAnyway: true})).toEqual(['stripes', 'planTurns', 'planTransit', 'planMopUp']);
  });

  it('has the real edges of obstacles only with the obstacles', () => {
    const edges = (hidden: Layer[]) => found({}, hidden, {body: BODY}).get('edge')?.lines?.length;
    expect([edges([]), edges(['obstacle']), edges(['edges'])]).toEqual([2, 1, undefined]);
  });
});
