import type {MowerMap} from '@/hooks/useMowerMap';
import {describe, expect, it} from 'vitest';
import {convertedOutline, frameRefused, openParts, otherFrame} from './frameOpen';
import {closedRings} from './rings';
import {sameContent} from './sameMap';

const sq = [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}];
const open = {points: sq};
const map: MowerMap = {
  frame: 'utm',
  areas: [
    {id: 'a', properties: {name: 'Front'}, outline: sq},
    {id: 'b', properties: {name: 'Back'}, outline: sq, frame_open: open},
  ],
  docking_stations: [{id: 'd', position: {x: 0, y: 0}, heading: 0, frame_open: {position: {x: 1, y: 1}, heading: 0.1}}],
};

describe('parts of the map not settled yet', () => {
  it('are found with their names, the docks last', () => {
    expect(openParts(map).map((p) => [p.id, p.dock, p.name])).toEqual([['b', false, 'Back'], ['d', true, undefined]]);
    expect(openParts(null)).toEqual([]);
  });
  it('have the outline they would get, none from points that are none', () => {
    expect(convertedOutline(open)).toEqual(sq);
    expect(convertedOutline({})).toBeNull();
    expect(convertedOutline({points: [...sq.slice(1), {x: NaN, y: 0}]})).toBeNull();
  });
  it('stand for a dock with a square round its new position, turned like it', () => {
    const square = convertedOutline({position: {x: 2, y: 3}, heading: Math.PI / 2})!;
    expect(square).toHaveLength(4);
    expect(square[0].x).toBeCloseTo(1.7);
    expect(square[0].y).toBeCloseTo(3.3);
    expect(convertedOutline({position: {x: 2, y: 3}})).toBeNull();
  });
  it('go back to the mower as they came, with the frame', () => {
    const sent = closedRings(map);
    expect(sent.frame).toBe('utm');
    expect(sent.areas[1].frame_open).toEqual(open);
  });
  it("don't keep a saved map from counting as stored", () => {
    const settled = {...map, areas: map.areas.map((a) => ({id: a.id, properties: a.properties, outline: a.outline}))};
    expect(sameContent(settled, map)).toBe(true);
  });
});

describe('otherFrame', () => {
  const m = (frame?: string): MowerMap => ({areas: [], docking_stations: [], ...(frame && {frame})});
  it('the map turned by an update since the edits started, or back', () => {
    expect(otherFrame(m(), m('utm'))).toBe(true);
    expect(otherFrame(m('utm'), m())).toBe(true);
    expect(otherFrame(m('utm'), m('utm'))).toBe(false);
    expect(otherFrame(m(), m())).toBe(false);
  });

  it('nothing to compare without both maps', () => {
    expect(otherFrame(null, m('utm'))).toBe(false);
    expect(otherFrame(m(), null)).toBe(false);
  });

  it('a mower that gives its frame turns down a map without it, not an empty one', () => {
    expect(frameRefused({...map, frame: undefined}, m('utm'))).toBe(true);
    expect(frameRefused(map, m('utm'))).toBe(false);
    expect(frameRefused({areas: [], docking_stations: []}, m('utm'))).toBe(false);
    for (const mower of [m(), null]) expect(frameRefused(map, mower)).toBe(false);
  });
});
