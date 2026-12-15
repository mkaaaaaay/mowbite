import {describe, expect, it} from 'vitest';
import type {MowerMap} from '@/hooks/useMowerMap';
import {DROPPED_WORDS, droppedSettings, mapKey, NEW_AREA_SETTINGS, recordedIn, sameContent, sameMap, samePlanning} from './sameMap';
import {closedRings} from './rings';

const map = (): MowerMap => ({
  areas: [
    {id: 'a', properties: {name: 'Front', type: 'mow'}, outline: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}]},
    {id: 'b', properties: {type: 'obstacle'}, outline: [{x: 0.2, y: 0.2}, {x: 0.4, y: 0.2}, {x: 0.4, y: 0.4}]},
  ],
  docking_stations: [{id: 'd', position: {x: 2, y: 2}, heading: 1}],
});

describe('sameMap', () => {
  it('takes the same map that came again (new objects) as the same', () => {
    expect(sameMap(map(), map())).toBe(true);
  });

  it('spots a moved point, a changed setting, a new area and a moved dock', () => {
    const moved = map();
    moved.areas[1].outline[0] = {x: 0.25, y: 0.2};
    expect(sameMap(map(), moved)).toBe(false);

    const renamed = map();
    renamed.areas[0].properties.name = 'Back';
    expect(sameMap(map(), renamed)).toBe(false);

    const added = map();
    added.areas.push({id: 'c', properties: {type: 'nav'}, outline: []});
    expect(sameMap(map(), added)).toBe(false);

    const dock = map();
    dock.docking_stations[0].heading = 2;
    expect(sameMap(map(), dock)).toBe(false);
  });

  it('counts other fields of map.json too', () => {
    expect(sameMap(map(), {...map(), version: 2} as MowerMap)).toBe(false);
  });
});

describe('sameContent', () => {
  it('takes a map as the mower writes it back as the same: keys sorted, outlines closed, numbers a little off', () => {
    const sent = map();
    const back = closedRings(map());
    back.areas[0] = {outline: back.areas[0].outline, properties: {type: 'mow', name: 'Front'}, id: 'a'};
    back.areas[1].outline[0] = {x: 0.2 + 1e-9, y: 0.2};
    expect(sameMap(sent, back)).toBe(false);
    expect(sameContent(sent, back)).toBe(true);
  });

  it('takes what the mower leaves out or fills in as the same: active and mowable when true, an empty name, the type, other fields', () => {
    const sent = map();
    const outline = [{x: 3, y: 3}, {x: 4, y: 3}, {x: 4, y: 4}];
    sent.areas.push({id: 'c', properties: {name: '', active: true, mowable: true, mow_around: false}, outline});
    const back = {...map(), areas: [...map().areas, {id: 'c', properties: {type: 'draft', mow_around: false}, outline}]};
    expect(sameContent({...sent, version: 2} as MowerMap, back)).toBe(true);
  });

  it('spots a setting the mower dropped or set otherwise', () => {
    const sent = map();
    sent.areas[0].properties.mow_around = false;
    expect(sameContent(sent, map())).toBe(false);
    const off = map();
    off.areas[0].properties.active = false;
    expect(sameContent(off, map())).toBe(false);
  });

  it('takes a map an older openmower wrote back without the newer area settings as the same, not one set otherwise', () => {
    const sent = map();
    sent.areas[0].properties = {...sent.areas[0].properties, mowable: false, angle_min: 0.1, angle_max: 0.5, drawn: true};
    sent.areas[1].properties.drawn = true;
    expect(sameContent(map(), sent)).toBe(true);
    const back = map();
    back.areas[0].properties.angle_min = 0.2;
    expect(sameContent(back, sent)).toBe(false);
  });

  it("does not take the mower's old map coming again as the one sent when only what an older openmower drops differs", () => {
    const sent = map();
    sent.areas[0].properties.mowable = false;
    expect(sameContent(map(), sent)).toBe(true);
    expect(sameContent(map(), sent, map())).toBe(false);
    expect(sameContent(map(), map(), map())).toBe(true);
    const back = map();
    back.areas[0].properties.name = 'Other';
    expect(sameContent(back, {...sent, areas: [{...sent.areas[0], properties: {...sent.areas[0].properties, name: 'Other'}}, sent.areas[1]]}, map())).toBe(true);
  });

  it('still spots a real change', () => {
    const back = map();
    back.areas[0].outline[1] = {x: 1.01, y: 0};
    expect(sameContent(map(), back)).toBe(false);
    const setting = map();
    setting.areas[0].properties.angle = 0.5;
    expect(sameContent(map(), setting)).toBe(false);
  });
});

describe('samePlanning', () => {
  it('passes over names, cutting heights, decoration, drafts, docks and the order of areas and keys', () => {
    const next = map();
    next.areas[0].properties = {type: 'mow', name: 'Back', mow_height_mm: 50};
    next.areas.reverse();
    next.areas.push({id: 'p', properties: {type: 'decor', pin: true}, outline: [{x: 0, y: 0}, {x: 0.1, y: 0}, {x: 0.1, y: 0.1}]});
    next.areas.push({id: 'q', properties: {}, outline: [{x: 3, y: 3}, {x: 4, y: 3}, {x: 4, y: 4}]});
    next.docking_stations[0].heading = 2;
    expect(samePlanning(map(), next)).toBe(true);
  });

  it("spots an area's planner values, settings, outline and an obstacle", () => {
    const changed = (f: (m: MowerMap) => void) => {
      const next = map();
      f(next);
      return !samePlanning(map(), next);
    };
    expect(changed((m) => (m.areas[0].properties.planner = {pattern: 'spiral'}))).toBe(true);
    expect(changed((m) => (m.areas[0].properties.angle = 0.5))).toBe(true);
    expect(changed((m) => (m.areas[0].outline[1] = {x: 1.2, y: 0}))).toBe(true);
    expect(changed((m) => m.areas.pop())).toBe(true);
  });
});

describe('mapKey', () => {
  it('stays the same when the mower sends the same map again: keys in another order, outlines closed, less than a mm off', () => {
    const again = closedRings(map());
    again.areas[0] = {outline: again.areas[0].outline, properties: {type: 'mow', name: 'Front'}, id: 'a'};
    again.areas[1].outline[1] = {x: 0.4 + 3e-4, y: 0.2};
    expect(mapKey(again)).toBe(mapKey(map()));
  });

  it('changes with an area more, a point moved by a cm or a setting', () => {
    const added = map();
    added.areas.push({id: 'c', properties: {type: 'nav'}, outline: [{x: 3, y: 3}, {x: 4, y: 3}, {x: 4, y: 4}]});
    expect(mapKey(added)).not.toBe(mapKey(map()));
    const moved = map();
    moved.areas[1].outline[0] = {x: 0.21, y: 0.2};
    expect(mapKey(moved)).not.toBe(mapKey(map()));
    const named = map();
    named.areas[0].properties.name = 'Back';
    expect(mapKey(named)).not.toBe(mapKey(map()));
  });
});

describe('recordedIn', () => {
  const area = (id: string, type: string) => ({id, properties: {type}, outline: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}]});

  it('sees a saved area once the map has one more of its type', () => {
    const before = map();
    expect(recordedIn('mow', before, before)).toBe(false);
    expect(recordedIn('mow', before, {...before, areas: [...before.areas, area('c', 'nav')]})).toBe(false);
    expect(recordedIn('nav', before, {...before, areas: [...before.areas, area('c', 'nav')]})).toBe(true);
    expect(recordedIn('mow', before, {...before, areas: [...before.areas, area('c', 'mow'), area('e', 'obstacle')]})).toBe(true);
    expect(recordedIn('mow', null, {...before, areas: [area('c', 'mow')]})).toBe(true);
    // no map (yet): nothing came
    expect(recordedIn('mow', before, null)).toBe(false);
  });

  it('sees the docking station once it is another one than before', () => {
    const before = map();
    expect(recordedIn('dock', before, map())).toBe(false);
    expect(recordedIn('dock', before, {...before, docking_stations: [{id: 'd', position: {x: 2.1, y: 2}, heading: 1}]})).toBe(true);
    expect(recordedIn('dock', {...before, docking_stations: []}, map())).toBe(true);
    expect(recordedIn('dock', before, {...before, docking_stations: []})).toBe(false);
  });
});

describe('settings an older mower drops', () => {
  const sent = {id: 'a', properties: {type: 'mow', mowable: false, mow_around: true, margin: 0.3, planner: {angle: 1}}, outline: []};
  const kept = {id: 'a', properties: {type: 'mow'}, outline: []};

  it('notices each one the app relies on', () => {
    expect(droppedSettings(sent, kept)).toEqual(['mowable', 'mow_around', 'margin', 'planner']);
    expect(droppedSettings(sent, sent)).toEqual([]);
  });

  it('takes the mower that dropped them for having the map sent', () => {
    const m = map();
    const s = {...m, areas: [{...m.areas[0], properties: {...m.areas[0].properties, mow_around: true, margin: 0.3}}, m.areas[1]]};
    expect(sameContent(m, s)).toBe(true);
  });

  it('has a word for each, but drawn says it its own way', () => {
    for (const k of NEW_AREA_SETTINGS) if (k !== 'drawn') expect(DROPPED_WORDS[k]).toBeTruthy();
  });
});
