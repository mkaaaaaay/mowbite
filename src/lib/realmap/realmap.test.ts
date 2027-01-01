import {gardenThings} from '@/components/gardenLook';
import type {MapArea} from '@/hooks/useMowerMap';
import {describe, expect, it} from 'vitest';
import {boxWithin, changed, evened, runsCut, trailCut} from './cut';
import {brightnessIn, mapLight, sunStep} from './light';
import {across, fineOf, levelFor, levelWithin, OWN, partOf, patchesOf, TILE, tileBox, tilesOver} from './tiles';
import {AREA, drawnAsLeaves, KIND, LEAF, longestWay, meets, piecesOf, worldOf, type Box} from './world';

const CUTTER = {blade: 0.18, bladeAhead: 0, bladeOffset: 0};
const line = (n: number, y = 0) => Array.from({length: n}, (_, i) => ({x: i * 0.3, y, b: true}));
const rect = (left: number, low: number, right: number, high: number) => [[left, low], [right, low], [right, high], [left, high]].map(([x, y]) => ({x, y}));

describe('the tiles', () => {
  const seen: Box = [-3, -2, 5, 4];
  it('cover what is looked at, the ones in its middle first', () => {
    const tiles = tilesOver(seen, 12);
    for (const [x, y] of [[-3, -2], [5, 4], [1, 1], [-3, 4]]) expect(tiles.some((t) => meets(tileBox(t), [x - 0.001, y - 0.001, x + 0.001, y + 0.001]))).toBe(true);
    expect(meets(tileBox(tiles[0]), [0.9, 0.9, 1.1, 1.1])).toBe(true);
    expect(tilesOver(seen, 12, 1).length).toBeGreaterThan(tiles.length);
  });
  it('lie a pixel over the next ones', () => {
    const [a, b] = tilesOver([0.1, -0.2, 2 * (OWN / fineOf(12)) - 0.1, -0.1], 12).sort((p, q) => p.left - q.left);
    expect((a.left + across(a) - b.left) * a.fine).toBeCloseTo(TILE - OWN);
  });
  it('are as fine as asked for, or a little finer or coarser', () => {
    for (const fine of [20, 33, 60, 127, 200]) expect(Math.abs(Math.log2(fineOf(levelFor(fine)) / fine))).toBeLessThan(0.36);
    expect(levelFor(1)).toBe(levelFor(3));
  });
  it('have all of the garden in one tile’s width', () => {
    expect(OWN / fineOf(levelWithin([0, 0, 40, 25]))).toBeGreaterThanOrEqual(40);
  });
  it('tell which part of one a place is in', () => {
    const [tile] = tilesOver(seen, 12);
    const [left, low, right, high] = tileBox(tile);
    expect(partOf(tile, [-Infinity, -Infinity, Infinity, Infinity])).toEqual([0, 0, TILE, TILE]);
    expect(partOf(tile, [right + 1, low, right + 2, high])).toBeNull();
    expect(partOf(tile, [left, high - 10 / tile.fine, left + 20 / tile.fine, high])).toEqual([0, 0, 20, 10]);
  });
});

describe('the cut', () => {
  it('is where the blade was on, one line for a straight lane', () => {
    const lane = [...line(5), {x: 1.5, y: 0, b: false}, {x: 1.8, y: 0, b: false}];
    expect([...trailCut([lane], CUTTER)].map((v) => Math.round(v * 100) / 100)).toEqual([0, 0, 1.2, 0, 1]);
    expect(trailCut([lane.map((p) => ({...p, b: false}))], CUTTER)).toHaveLength(0);
  });
  it('changes only at the end of a trail that grows', () => {
    const [before, after] = [trailCut([line(4), line(4, 2)], CUTTER), trailCut([line(4), line(6, 2)], CUTTER)];
    expect(changed(before, before)).toBeNull();
    expect(changed(before, after)!.map((lines) => lines.length)).toEqual([5, 5]);
    expect(changed(before, after)![1][1]).toBeCloseTo(2);
  });
  it('of a line across changes only what it goes through', () => {
    const across = new Float32Array([0, 0, 10, 10, 1]);
    expect(boxWithin(across, 0, [2, 1, 4, 3])).toEqual([2, 2, 3, 3]);
    expect(boxWithin(across, 0, [6, 1, 9, 4])).toBeNull();
    expect(boxWithin(new Float32Array([0, 2, 10, 2, 1]), 0, [6, 1, 9, 4])).toEqual([6, 2, 9, 2]);
    expect(boxWithin(new Float32Array([0, 5, 10, 5, 1]), 0, [6, 1, 9, 4])).toBeNull();
  });
  it('of the runs before keeps how fresh it is', () => {
    const segments = [{attributes: {blades: true}, points: [[0, 0], [1, 0]] as [number, number][]}, {attributes: {blades: false}, points: [[1, 0], [3, 0]] as [number, number][]}];
    expect([...runsCut([{segments, fresh: 0.5}], CUTTER)]).toEqual([0, 0, 1, 0, 0.5]);
  });
  it('loses the wobble, not the corners', () => {
    const wobbly = Array.from({length: 20}, (_, i) => ({x: i * 0.05, y: i % 2 ? 0.01 : -0.01}));
    expect(Math.max(...evened(wobbly).slice(4, -4).map((p) => Math.abs(p.y)))).toBeLessThan(0.004);
    expect(evened([{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}])[1]).toEqual({x: 1, y: 0});
  });
});

describe('the light', () => {
  it('gets darker as the sun sets, with longer shadows, and stays light enough to read the map', () => {
    const [day, evening, night] = [40, 5, -20].map((e) => mapLight(sunStep(e)));
    expect(evening.slope).toBeLessThan(day.slope);
    expect(evening.sun[2]).toBeLessThan(day.sun[2]);
    expect(night.sky[0]).toBeLessThan(evening.sky[0]);
    expect(night.sky[0]).toBeGreaterThan(0.15);
  });
  it('darkens the pictures drawn for the day', () => {
    const [day, evening, night] = [40, 5, -20].map((e) => brightnessIn(mapLight(sunStep(e))));
    expect(day).toBe(1);
    expect(evening).toBeLessThan(0.9);
    expect(night).toBeLessThan(evening);
    expect(night).toBeGreaterThan(0.4);
  });
  it('changes in steps', () => expect(sunStep(17)).toBe(sunStep(15)));
});

describe('the garden', () => {
  const area = (id: string, type: string, outline: MapArea['outline'], name = '', more = {}): MapArea => ({id, outline, properties: {type, name, ...more}}) as MapArea;
  const areas = [
    area('lawn', 'mow', rect(0, 0, 10, 8), '', {angle: 0.3}),
    area('off', 'mow', rect(12, 0, 16, 8), '', {active: false}),
    area('path', 'nav', rect(10, 3, 12, 4)),
    area('bed', 'obstacle', rect(2, 2, 4, 4), 'Beet'),
    area('tree', 'obstacle', rect(6, 5, 7, 6), 'Baum'),
    area('bench', 'obstacle', rect(6, 1, 8, 2), 'Bank'),
  ];
  const fit = {minX: 0, minY: 0, m: 20, padX: 20, padY: 20};
  const look = gardenThings(areas, undefined, null, fit);
  const world = worldOf(areas, look, fit, () => ({lane: 0.16, angle: 0.3, at: 0, rounds: 2, roundsAt: 0.08}));
  const numbers = (i: number) => [...world.areas.slice(i * AREA, (i + 1) * AREA)];

  it('has every area as what it is', () => {
    expect(world.shapes).toHaveLength(areas.length);
    expect(areas.map((_, i) => numbers(i)[0])).toEqual([KIND.lawn, KIND.lawn, KIND.gravel, KIND.soil, KIND.meadow, KIND.meadow]);
    expect(numbers(0)[2]).toBeCloseTo(Math.cos(0.3));
    expect([numbers(0)[7], numbers(1)[7]]).toEqual([0, 1]);
  });
  it('has the plants where the garden style has them, a tree over the mower', () => {
    expect(['bed', 'tree', 'bench'].map((id) => drawnAsLeaves(look.things.get(id)!))).toEqual([true, true, false]);
    const [left, low, right, high] = world.crowns[0];
    expect((left + right) / 2).toBeCloseTo(6.5, 0);
    expect((low + high) / 2).toBeCloseTo(5.5, 0);
    // a bed's shrubs stay inside, its border goes along the edge
    const {data} = world.leaves;
    for (let i = 0; i < data.length; i += LEAF) {
      const [x, y, r, over] = [data[i], data[i + 1], data[i + 3], data[i + 14]];
      if (!over) expect(x > 1.9 && x < 4.1 && y > 1.9 && y < 4.1 && r < 0.3).toBe(true);
    }
  });
  it('lays slabs along the longest edge, rounded corners or not', () => {
    const path = [[0.15, 0], [1.05, 0], [1.2, 0.15], [1.2, 3.25], [1.05, 3.4], [0.15, 3.4], [0, 3.25], [0, 0.15]].map(([x, y]) => ({x, y}));
    expect(Math.abs(Math.cos(longestWay(path)))).toBeCloseTo(0);
  });
  it('knows where its pieces lie', () => {
    const {runs} = piecesOf(new Float32Array(100), 1, (i) => [i, i, i + 1, i + 1]);
    expect(runs.reduce((n, r) => n + r.count, 0)).toBe(100);
    expect(runs[1].box).toEqual([runs[1].from, runs[1].from, runs[1].from + runs[1].count, runs[1].from + runs[1].count]);
  });
});

describe('the pieces of a standing picture', () => {
  it('lie side by side over all of the picture', () => {
    const pieces = patchesOf({left: 3, top: 7, fine: 50}, 764, 860);
    expect(pieces.map((p) => p.at)).toEqual([[0, 0], [TILE, 0], [0, TILE], [TILE, TILE]]);
    expect(pieces[3].patch).toEqual({left: 3 + TILE / 50, top: 7 - TILE / 50, fine: 50});
  });
});
