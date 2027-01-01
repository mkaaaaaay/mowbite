import type {GardenThings} from '@/components/gardenLook';
import type {MapArea} from '@/hooks/useMowerMap';
import {thin} from '@/hooks/useMowerTrack';
import {length} from '@/lib/planProgress';
import {describe, expect, it} from 'vitest';
import {cutAt, cutSquares, drawnOf, lately, pieces, uncut, type Lawn} from './lines';
import {edgesOf, offWay, stripesFrom, stripesOf} from './stripes';

const LANE = 0.16;
const ANGLE = 0.5;
const rect = (x0: number, y0: number, x1: number, y1: number) => [{x: x0, y: y0}, {x: x1, y: y0}, {x: x1, y: y1}, {x: x0, y: y1}];
const area = (id: string, type: string, outline: MapArea['outline']) => ({id, outline, properties: {type, name: ''}}) as MapArea;
const edges = edgesOf([area('lawn', 'mow', rect(0, 0, 10, 8)), area('path', 'nav', rect(10, 3, 12, 4))]);
// two passes along the edge, then lanes
const passes = [0, 1].map((n) => {
  const d = 0.08 + n * LANE;
  const r = rect(d, d, 10 - d, 8 - d);
  return [...r, r[0]];
});
const lanes = Array.from({length: 30}, (_, i) => {
  const across = -1 + i * LANE;
  const at = (along: number) => ({x: 4 + Math.cos(ANGLE) * along - Math.sin(ANGLE) * across, y: 3 + Math.sin(ANGLE) * along + Math.cos(ANGLE) * across});
  return i % 2 ? [at(2), at(-2)] : [at(-2), at(2)];
});

describe('the stripes', () => {
  it('go as the plan does: its angle, how far apart, and the passes along the edge', () => {
    const s = stripesFrom([...passes, ...lanes], edges, 0.18, 3)!;
    expect(offWay(s.angle, ANGLE)).toBeLessThan(0.01);
    expect(s.lane).toBeCloseTo(LANE, 2);
    expect(s.rounds).toBe(2);
    expect(s.roundsAt).toBeCloseTo(0.08, 1);
    // a lane lies in the middle of a stripe
    const [{x, y}] = lanes[4];
    const off = (-Math.sin(s.angle) * x + Math.cos(s.angle) * y - s.at) / s.lane;
    expect(Math.abs(off - Math.round(off))).toBeLessThan(0.15);
  });
  it('have as many passes as are set where none show', () => expect(stripesFrom(lanes, edges, 0.18, 3)!.rounds).toBe(3));
  it('are not made up out of too little', () => {
    expect(stripesFrom([], edges, 0.18, 3)).toBeNull();
    expect(stripesFrom([lanes[0]], edges, 0.18, 3)).toBeNull();
    expect(stripesFrom(passes, edges, 0.18, 3)).toBeNull();
  });
  it('go along the lawns and the obstacles, not the paths', () => expect(edges).toHaveLength(1));
  it('of a lawn go as the plan, else as the last mow on it, else as its angle', () => {
    const [here, there] = [area('here', 'mow', rect(0, 0, 10, 8)), area('there', 'mow', rect(30, 0, 40, 8))];
    const look = {angles: [1, 2], lawns: new Map([['here', 0], ['there', 1]])} as unknown as GardenThings;
    const jobs = [{job_id: 'a', timestamp: 1, segments: lanes.map((l) => ({attributes: {blades: true}, points: l.map((p) => [p.x, p.y] as [number, number])}))}];
    const of = (more = {}) => stripesOf([here, there], {edges, look, jobs: null, blade: 0.18, passes: 3, ...more});
    expect([of().here, of().there].map((s) => [s.angle, s.rounds])).toEqual([[1, 3], [2, 3]]);
    expect(offWay(of({jobs}).here.angle, ANGLE)).toBeLessThan(0.02);
    expect(of({jobs}).there.angle).toBe(2);
    expect(offWay(of({plan: {areaId: 'here', lines: lanes}}).here.angle, ANGLE)).toBeLessThan(0.02);
  });
});

describe('the lines', () => {
  const lawn: Lawn = {edges, stripes: () => ({lane: LANE, angle: ANGLE, at: 0, rounds: 2, roundsAt: 0.08})};
  const along = (way: number, n = 30) => Array.from({length: n}, (_, i) => ({x: 5 + Math.cos(way) * i * 0.1, y: 3 + Math.sin(way) * i * 0.1, b: true}));
  it('are clear along a lane and along the edge, faint across and without the blades', () => {
    expect(drawnOf(along(ANGLE), lawn)).toMatchObject({turns: [], off: []});
    expect(drawnOf(along(ANGLE + Math.PI), lawn).lanes).toHaveLength(1);
    expect(drawnOf(along(ANGLE + 1), lawn)).toMatchObject({lanes: [], off: []});
    expect(drawnOf(along(0).map((p) => ({...p, y: 0.1})), lawn).lanes).toHaveLength(1);
    expect(drawnOf(along(ANGLE).map((p) => ({...p, b: false})), lawn)).toMatchObject({lanes: [], turns: []});
  });
  it('are told apart the same with only the ends of what is straight, as the trail has them', () => {
    // along the edge, across to the other side and along that one
    const drive = [{x: 1, y: 0.1}, {x: 9, y: 0.1}, {x: 5, y: 7.9}, {x: 1, y: 7.9}];
    const dense = drive.flatMap((p, i) => {
      const q = drive[i + 1];
      return q ? Array.from({length: 160}, (_, k) => ({x: p.x + ((q.x - p.x) * k) / 160, y: p.y + ((q.y - p.y) * k) / 160, b: true})) : [{...p, b: true}];
    });
    const few = thin(dense);
    expect(few.length).toBeLessThan(12);
    const far = (lines: {x: number; y: number}[][]) => lines.reduce((s, l) => s + length(l), 0);
    const [a, b] = [drawnOf(few, lawn), drawnOf(dense, lawn)];
    expect(far(a.turns)).toBeGreaterThan(7);
    expect(Math.abs(far(a.turns) - far(b.turns))).toBeLessThan(0.3);
    expect(Math.abs(far(a.lanes) - far(b.lanes))).toBeLessThan(0.3);
    expect(a.lanes.flat().length + a.turns.flat().length).toBeLessThan(20);
  });
  it('join up where the kind changes', () => {
    const line = along(ANGLE).map((p, i) => ({...p, b: i < 15}));
    const {lanes, off} = drawnOf(line, lawn);
    expect(lanes[0].at(-1)).toEqual(off[0][0]);
  });
  it('are cut off after so many meters', () => {
    const line = [{x: 0, y: 0}, {x: 2, y: 0}, {x: 2, y: 3}];
    expect(cutAt(line, 3)).toEqual([[...line.slice(0, 2), {x: 2, y: 1}], [{x: 2, y: 1}, {x: 2, y: 3}]]);
    expect(cutAt(line, 9)[1]).toEqual([]);
    expect(pieces(line, [1, 1, 9])).toHaveLength(3);
    expect(pieces(line, [9, 1])).toHaveLength(1);
  });
  it('look back from the mower over the last pieces of the trail', () => {
    const line = along(0);
    const back = lately([line.slice(0, 20), line.slice(19)], 2);
    expect(back[0]).toEqual(line.at(-1));
    expect(back.at(-1)!.x).toBeCloseTo(line.at(-1)!.x - 2);
    expect(lately([], 2)).toEqual([]);
  });
  it('of the plan stay only over tall grass', () => {
    const cut = cutSquares(new Float32Array([2, -1, 2, 1, 1, 4, -1, 4, 1, 0.2]), 0.18);
    const left = uncut([{x: 0, y: 0}, {x: 6, y: 0}], cut);
    expect(left).toHaveLength(2);
    expect(left[0].at(-1)!.x).toBeGreaterThan(1.5);
    expect(left[1][0].x).toBeLessThan(2.5);
    expect(left[1].at(-1)).toEqual({x: 6, y: 0});
  });
});
