import {expect, it, vi} from 'vitest';
import type {MapArea} from '@/hooks/useMowerMap';
import type {Layer} from '@/lib/mapThings';
import {rendered} from '@/test/hooks';
import {useMapPicks} from './useMapPicks';

const square = (size: number) => [
  {x: 0, y: 0},
  {x: size, y: 0},
  {x: size, y: size},
  {x: 0, y: size},
];
const area = (id: string, type: string, size: number): MapArea => ({id, properties: {type}, outline: square(size)});
const areas = [area('lawn', 'mow', 10), area('path', 'nav', 8), area('bed', 'obstacle', 6)];

// a second tap at 1, 1 with the svg in meters
const tapped = (selected: string, hidden: Layer[] = []) => {
  const onSelectArea = vi.fn();
  const svg = {getScreenCTM: () => ({inverse: () => null}), createSVGPoint: () => ({x: 0, y: 0, matrixTransform: () => ({x: 1, y: 1})})};
  const [props, view, more] = [
    {map: {areas, docking_stations: []}, selectedAreaId: selected, onSelectArea},
    {toLocal: (x: number, y: number) => [x, y]},
    {svgRef: {current: svg}, frameRef: {current: null}, areas, hidden: new Set(hidden)},
  ] as unknown as Parameters<typeof useMapPicks>;
  rendered(useMapPicks, props, view, more).selectAt(selected, 1, 1);
  return onSelectArea.mock.calls.flat();
};

it('goes through the areas under a tap, without the ones switched off in the layers', () => {
  expect(['bed', 'path', 'lawn'].flatMap((id) => tapped(id))).toEqual(['path', 'lawn', 'bed']);
  expect(tapped('lawn', ['obstacle'])).toEqual(['path']);
  expect(tapped('bed', ['nav'])).toEqual(['lawn']);
  expect(tapped('lawn', ['nav', 'obstacle'])).toEqual([]);
});
