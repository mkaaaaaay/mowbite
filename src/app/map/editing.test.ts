import type {MapArea, MowerMap} from '@/hooks/useMowerMap';
import {PIN_SIDE, pinAt} from '@/lib/mowerBody';
import {angleInRange} from '@/lib/mowStripes';
import {describe, expect, it} from 'vitest';
import {DEG, decorRedo, decorUndo, drawnEdge, edgeChoice, endsJob, activeObstacle, goneLooks, isExternal, jobLeft, markDrawn, mergeLoss, mowerMap, normDeg, obstacleLost, onlyPinsChanged, saveQuestion, overrideError, PIN_TILES, piecesOf, pinSquare, pinsFrom, pinTiles, withEdge} from './editing';

describe('overrideError', () => {
  it('takes empty (global value) and values within the mower limits', () => {
    expect(overrideError('outline_count', '')).toBeNull();
    expect(overrideError('outline_count', '3')).toBeNull();
    expect(overrideError('outline_overlap_count', '0')).toBeNull();
    expect(overrideError('outline_offset', '-0.25')).toBeNull();
    expect(overrideError('outline_offset', '1')).toBeNull();
  });

  it('turns down what the mower would ignore or misread', () => {
    // -2 would count as "not set", 1.5 as 1
    expect(overrideError('outline_count', '-2')).not.toBeNull();
    expect(overrideError('outline_count', '1.5')).not.toBeNull();
    expect(overrideError('outline_overlap_count', '300')).not.toBeNull();
    expect(overrideError('outline_offset', '5')).not.toBeNull();
    expect(overrideError('outline_offset', '-1.2')).not.toBeNull();
  });
});

describe('pins', () => {
  const pin = (id: string, x: number, y: number): MapArea => ({id, properties: {type: 'decor', pin: true}, outline: pinSquare(x, y)});
  const lawn: MapArea = {id: 'l', properties: {type: 'mow'}, outline: pinSquare(0, 0).map((p) => ({x: p.x * 100, y: p.y * 100}))};
  const map = (...areas: MapArea[]): MowerMap => ({areas, docking_stations: [{id: 'd', position: {x: 1, y: 1}, heading: 0}]});

  it('stands in the middle of its square, moved it keeps its 4 points', () => {
    const p = pin('p', 2.3, -1.7);
    expect(p.outline).toHaveLength(4);
    expect(pinAt(p)).toEqual({x: expect.closeTo(2.3, 9), y: expect.closeTo(-1.7, 9)});
    const xs = p.outline.map((q) => q.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(PIN_SIDE, 9);
    const moved = {...p, outline: pinSquare(4, 5)};
    expect(moved.outline).toHaveLength(4);
    expect(pinAt(moved)).toEqual({x: expect.closeTo(4, 9), y: expect.closeTo(5, 9)});
  });

  it('notices when nothing but pins changed', () => {
    const base = map(lawn, pin('p', 1, 1));
    expect(onlyPinsChanged(base, base)).toBe(true);
    expect(onlyPinsChanged(base, map(lawn))).toBe(true);
    expect(onlyPinsChanged(base, map(lawn, pin('p', 2, 1), pin('q', 3, 3)))).toBe(true);
    expect(onlyPinsChanged(base, map({...lawn, properties: {type: 'mow', name: 'Front'}}, pin('p', 1, 1)))).toBe(false);
    expect(onlyPinsChanged(base, map(pin('p', 1, 1)))).toBe(false);
    expect(onlyPinsChanged(base, {...base, docking_stations: [{id: 'd', position: {x: 1, y: 1}, heading: 1}]})).toBe(false);
    // decoration in a pin's place is an area of its own, one that lost pin keeps its square and stays one
    expect(onlyPinsChanged(base, map(lawn, {...pin('p', 1, 1), properties: {type: 'decor'}, outline: pinSquare(1, 1).slice(0, 3)}))).toBe(false);
    expect(onlyPinsChanged(base, map(lawn, {...pin('p', 1, 1), properties: {type: 'decor'}}))).toBe(true);
  });

  it('ends a job the mower interrupted with a change beyond pins, says so while it stays after the drop', () => {
    const base = map(lawn, pin('p', 1, 1));
    const named = map({...lawn, properties: {type: 'mow', name: 'Front'}}, pin('p', 1, 1));
    expect(endsJob(true, base, named)).toBe(true);
    expect(endsJob(true, null, base)).toBe(true);
    // pictures only, nothing at all, or no job the mower offers to drop: as before
    expect(endsJob(true, base, map(lawn, pin('p', 3, 2)))).toBe(false);
    expect(endsJob(true, base, base)).toBe(false);
    expect(endsJob(false, base, named)).toBe(false);
    expect(jobLeft(true, true)).toBe(true);
    expect(jobLeft(false, false)).toBe(true);
    expect(jobLeft(false, true)).toBe(false);
  });

  it("takes the pins of the mower's map back, the areas stay as they are", () => {
    const live = map(lawn, pin('p', 1, 1), pin('q', 2, 2));
    const edited = map({...lawn, properties: {type: 'mow', name: 'Front'}}, pin('p', 3, 3), pin('n', 4, 4));
    const back = pinsFrom(edited, live);
    expect(back.areas[0].properties.name).toBe('Front');
    expect(back.areas.slice(1)).toEqual(live.areas.slice(1));
    expect(onlyPinsChanged(edited, back)).toBe(true);
    expect(back.docking_stations).toBe(edited.docking_stations);
  });

  it('undoes while decorating no further than where it started, redoes only pins', () => {
    const start = map(lawn);
    const one = map(lawn, pin('p', 1, 1));
    const two = map(lawn, pin('p', 2, 1));
    expect(decorUndo(start, start, [])).toBe(false);
    // a step before it is there, but not for decorating
    expect(decorUndo(start, start, [map()])).toBe(false);
    expect(decorUndo(one, start, [start])).toBe(true);
    expect(decorUndo(two, start, [start, one])).toBe(true);
    // no start known: as long as there are steps
    expect(decorUndo(start, null, [map()])).toBe(true);
    expect(decorRedo(one, [two])).toBe(true);
    expect(decorRedo(start, [])).toBe(false);
    // undone before decorating: a change to an area, it stays undone
    expect(decorRedo(start, [map({...lawn, properties: {type: 'mow', name: 'Front'}})])).toBe(false);
  });

  it('puts back the pictures of pins no longer on the map, the others stay as they are', () => {
    const kept = {p: {looks: 'gnome', lookSizes: 0.4}, n: {}, q: {}};
    expect(goneLooks(kept, map(lawn, pin('p', 1, 1)))).toEqual({n: {}, q: {}});
    expect(goneLooks(kept, null)).toEqual(kept);
    expect(goneLooks({}, map(lawn))).toEqual({});
  });

  it("offers the pins' pictures first, the most used in front, then the usual ones", () => {
    expect(pinTiles([])).toEqual(PIN_TILES);
    expect(pinTiles(['lamp', 'statue', 'lamp', 'gnome', 'statue', 'lamp'])).toEqual(['lamp', 'statue', 'gnome', 'pot', 'bush', 'tree', 'bench', 'umbrella', 'grill']);
    // as often: the one set first
    expect(pinTiles(['rose', 'fern']).slice(0, 3)).toEqual(['rose', 'fern', 'gnome']);
  });
});

describe('mowerMap', () => {
  const lawn = (name: string): MowerMap => ({
    areas: [{id: 'l', properties: {name, type: 'mow'}, outline: [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}]}],
    docking_stations: [],
  });
  const old = lawn('Old');
  const sent = {map: lawn('New'), over: old};

  it('is the map sent while the mower still has the one before, also once it came back as the mower wrote it', () => {
    expect(mowerMap(old, null)).toBe(old);
    expect(mowerMap(old, sent)).toBe(sent.map);
    const back = lawn('New');
    back.areas[0].properties.active = true;
    expect(mowerMap(back, sent)).toBe(sent.map);
  });

  it('is the mower\'s own when another one came', () => {
    const other = lawn('Other');
    expect(mowerMap(other, sent)).toBe(other);
  });
});

describe('markDrawn', () => {
  const sq = [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}, {x: 0, y: 10}];
  const recorded: MapArea = {id: 'r', properties: {type: 'obstacle'}, outline: sq};
  const pin = (x: number): MapArea => ({id: 'p', properties: {type: 'decor', pin: true}, outline: pinSquare(x, 3)});
  const before: MowerMap = {areas: [recorded, pin(3)], docking_stations: []};
  const drawn = (m: MowerMap) => m.areas.filter((a) => a.properties.drawn).map((a) => a.id);

  it('leaves a recorded ring alone while only its settings or type change', () => {
    const renamed = {...before, areas: [{...recorded, properties: {type: 'mow', name: 'Bed'}}, before.areas[1]]};
    expect(markDrawn(renamed, before)).toBe(renamed);
    // the points back from the mower are new objects with the same values
    const back = {...before, areas: [{...recorded, outline: sq.map((p) => ({...p}))}, before.areas[1]]};
    expect(drawn(markDrawn(back, before))).toEqual([]);
  });

  it('marks a ring drawn, reshaped or cut off by hand, never a pin', () => {
    const moved = sq.map((p, i) => (i ? p : {x: 1, y: 0}));
    const next: MowerMap = {
      areas: [
        {...recorded, outline: moved},
        {id: 'n', properties: {type: 'mow'}, outline: sq},
        pin(5),
      ],
      docking_stations: [],
    };
    expect(drawn(markDrawn(next, before))).toEqual(['r', 'n']);
  });

  it('takes away the body that recorded a ring once it is reshaped, not when only its settings change', () => {
    const body = {robot_width: 0.4, robot_front: 0.3, robot_rear: 0.2, robot_outline: []};
    const own: MowerMap = {areas: [{...recorded, properties: {type: 'obstacle', recorded_body: body}}], docking_stations: []};
    const renamed = {...own, areas: [{...own.areas[0], properties: {...own.areas[0].properties, name: 'Bed'}}]};
    expect(markDrawn(renamed, own).areas[0].properties.recorded_body).toBe(body);
    const moved = markDrawn({...own, areas: [{...own.areas[0], outline: sq.map((p) => ({x: p.x + 1, y: p.y}))}]}, own);
    expect(moved.areas[0].properties).toEqual({type: 'obstacle', drawn: true});
    // drawn already (an older app left it), still without the body after the change
    const both: MowerMap = {areas: [{...recorded, properties: {type: 'obstacle', drawn: true, recorded_body: body}}], docking_stations: []};
    expect(markDrawn({...both, areas: [{...both.areas[0], outline: sq.slice(0, 3)}]}, both).areas[0].properties).toEqual({type: 'obstacle', drawn: true});
  });

  it('keeps drawn once set, also when the points go back', () => {
    const marked = markDrawn({...before, areas: [{...recorded, outline: sq.slice(0, 3)}]}, before);
    const back = {...marked, areas: [{...marked.areas[0], outline: sq}]};
    expect(drawn(markDrawn(back, marked))).toEqual(['r']);
  });
});

describe('normDeg', () => {
  it('keeps a range end within -180..180 as typed and wraps the rest', () => {
    expect([0, 180, -180, 360, 540, -190].map(normDeg)).toEqual([0, 180, -180, 0, -180, 170]);
  });

  it('makes 0 to 180 and -180 to 0 any way at all, not a fixed 0', () => {
    for (const [lo, hi] of [[0, 180], [-180, 0]]) {
      for (const a of [30, 90, 135]) expect(angleInRange(a * DEG, normDeg(lo) * DEG, normDeg(hi) * DEG)).toBeCloseTo(a * DEG);
    }
  });
});

describe('saveQuestion', () => {
  it('asks while the mower is out or not known to be in, then for an interrupted job', () => {
    expect(saveQuestion(true, true, false)).toBeNull();
    expect(saveQuestion(true, true, true)).toBe('ends');
    expect(saveQuestion(false, true, false)).toBe('busy');
    // the last state seen said idle, but the connection is gone
    expect(saveQuestion(true, false, false)).toBe('offline');
    expect(saveQuestion(false, false, true)).toBe('offline');
  });
  it("asks on an OpenMower that can't drop a paused job, after what's more certain", () => {
    expect(saveQuestion(true, true, false, true)).toBe('keeps');
    expect(saveQuestion(true, true, true, true)).toBe('ends');
    expect(saveQuestion(false, true, false, true)).toBe('busy');
    expect(saveQuestion(true, false, false, true)).toBe('offline');
  });
});

describe('an obstacle given up', () => {
  const area = (type: string, more: object = {}): MapArea => ({id: type, properties: {type, name: type, ...more}, outline: []});

  it('is an obstacle the mower keeps out of: active, or without a setting', () => {
    expect(activeObstacle(area('obstacle'))).toBe(true);
    expect(activeObstacle(area('obstacle', {active: true}))).toBe(true);
    expect(activeObstacle(area('obstacle', {active: false}))).toBe(false);
    expect(activeObstacle(area('mow'))).toBe(false);
  });

  it('is an active obstacle getting another type', () => {
    expect(obstacleLost(area('obstacle'), 'decor')).toBe(true);
    expect(obstacleLost(area('obstacle'), 'obstacle')).toBe(false);
    expect(obstacleLost(area('obstacle', {active: false}), 'mow')).toBe(false);
    expect(obstacleLost(area('mow'), 'obstacle')).toBe(false);
  });

  it('is said before an obstacle is merged into a mowing area', () => {
    expect(mergeLoss(area('mow'), area('obstacle'))).toMatch(/obstacle the mower keeps out of.*plans over that place/);
  });

  it('names other settings of the same type merged in', () => {
    expect(mergeLoss(area('obstacle'), area('obstacle', {active: false}))).toMatch(/obstacle has different settings \(active\)\. Merged into obstacle/);
    expect(mergeLoss(area('mow', {margin: 0.2}), area('mow', {mow_around: true}))).toMatch(/\(mow around it, Own safety distance\)/);
    expect(mergeLoss(area('mow', {active: true}), area('mow', {mowable: true}))).toBeNull();
  });

  it('names another type merged in, nothing for the same type', () => {
    expect(mergeLoss(area('mow'), area('nav'))).toMatch(/nav is of another type/);
    expect(mergeLoss(area('mow'), area('mow'))).toBeNull();
  });
});

describe('an area cut into pieces', () => {
  const piece = pinSquare(0, 0);
  const lawn = (id: string, name?: string): MapArea => ({id, properties: {type: 'mow', name, angle: 1}, outline: pinSquare(5, 5)});
  const names = (areas: MapArea[]) => areas.map((a) => a.properties.name);

  it('keeps the name and the id with the first one, the others get numbers no area has yet', () => {
    const [front, back] = [lawn('f', 'Front'), lawn('b', 'Back')];
    const once = piecesOf(front, [piece, piece], [front, back]);
    expect(names(once)).toEqual(['Front', 'Front 2']);
    expect(once.map((a) => [a.id === 'f', a.properties.angle, a.outline])).toEqual([[true, 1, piece], [false, 1, piece]]);
    expect(names(piecesOf(once[0], [piece, piece], [...once, back]))).toEqual(['Front', 'Front 3']);
    expect(names(piecesOf(front, [piece, piece, piece], [front, lawn('x', 'Front 3')]))).toEqual(['Front', 'Front 2', 'Front 4']);
  });

  it('gives the pieces of one without a name none', () => {
    expect(names(piecesOf(lawn('f'), [piece, piece], []))).toEqual([undefined, undefined]);
  });
});

describe('what a drawn line stands for', () => {
  const area = (properties: MapArea['properties']): MapArea => ({id: 'a', properties, outline: []});
  it('is a choice for drawn mowing and navigation areas only', () => {
    expect(edgeChoice({type: 'mow', drawn: true})).toBe(true);
    expect(edgeChoice({type: 'nav', drawn: true})).toBe(true);
    expect(edgeChoice({type: 'mow'})).toBe(false);
    expect(edgeChoice({type: 'obstacle', drawn: true})).toBe(false);
    expect(edgeChoice({type: 'mow', drawn: true, mowable: false, mow_around: true})).toBe(false);
  });
  it('counts as its own value, without one as what the planner takes on an active area', () => {
    expect(drawnEdge({type: 'mow', drawn: true})).toBe('hard');
    expect(drawnEdge({type: 'mow', drawn: true}, 'centre')).toBe('centre');
    expect(drawnEdge({type: 'mow', drawn: true, active: false}, 'centre')).toBe('hard');
    expect(drawnEdge({type: 'mow', drawn: true, drawn_edge: 'hard'}, 'centre')).toBe('hard');
    expect(drawnEdge({type: 'mow', drawn: true, drawn_edge: 'centre'}, 'hard')).toBe('centre');
    expect(drawnEdge({type: 'mow', drawn: true, drawn_edge: 'soft'}, 'centre')).toBe('hard');
    expect(drawnEdge({type: 'mow', drawn: true}, 'soft')).toBe('hard');
  });
  it('goes with a change that takes the choice away', () => {
    const centre = area({type: 'mow', drawn: true, drawn_edge: 'centre'});
    expect(withEdge(centre, {type: 'obstacle'})).toEqual({type: 'obstacle', drawn_edge: undefined});
    expect(withEdge(centre, {mow_around: true})).toEqual({mow_around: true, drawn_edge: undefined});
    expect(withEdge(centre, {type: 'nav'})).toEqual({type: 'nav'});
    expect(withEdge(area({type: 'mow', drawn: true}), {type: 'obstacle'})).toEqual({type: 'obstacle'});
  });
  // a planner that takes it for obstacles too (MowBite OS from OBSTACLE_EDGE_API on): without a value as its default says
  it('is a choice for a drawn obstacle where the planner takes it, as its default says without a value', () => {
    expect(edgeChoice({type: 'obstacle', drawn: true}, true)).toBe(true);
    expect(edgeChoice({type: 'obstacle'}, true)).toBe(false);
    expect(edgeChoice({type: 'decor', drawn: true}, true)).toBe(false);
    expect(drawnEdge({type: 'obstacle', drawn: true}, 'centre')).toBe('centre');
    expect(drawnEdge({type: 'obstacle', drawn: true, active: false}, 'centre')).toBe('centre');
    expect(drawnEdge({type: 'obstacle', drawn: true, drawn_edge: 'hard'}, 'centre')).toBe('hard');
    expect(drawnEdge({type: 'obstacle', drawn: true})).toBe('hard');
    const centre = area({type: 'mow', drawn: true, drawn_edge: 'centre'});
    expect(withEdge(centre, {type: 'obstacle'}, true)).toEqual({type: 'obstacle'});
    expect(withEdge(area({type: 'obstacle', drawn: true, drawn_edge: 'hard'}), {type: 'decor'}, true)).toEqual({type: 'decor', drawn_edge: undefined});
  });
});

describe('isExternal', () => {
  const m = (id: string): MowerMap => ({areas: [], docking_stations: [{id, position: {x: 0, y: 0}, heading: 0}]});
  it('the mower changed since the edits started', () => {
    expect(isExternal(m('a'), m('b'), m('a'))).toBe(true);
    expect(isExternal(m('a'), m('a'), m('a'))).toBe(false);
  });

  it('edits that started with no map on the mower, which has one now', () => {
    expect(isExternal(m('a'), null, m('b'))).toBe(true);
    expect(isExternal(null, null, m('b'))).toBe(false);
    expect(isExternal(m('a'), null, null)).toBe(false);
  });
});
