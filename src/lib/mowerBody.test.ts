import type {MapArea} from '@/hooks/useMowerMap';
import {describe, expect, it} from 'vitest';
import {containsPoint, outlineAt} from './geometry';
import {wheelBoxes} from './robotShape';
import {TRON_SHAPE, TRON_WHEELS} from './tronShape';
import {cmMetres} from './i18n';
import {
  autoOutlineModel,
  bladeCut,
  bladeSeconds,
  bodyFrom,
  bodyShape,
  grownOutline,
  measuredOutline,
  modelChoices,
  modelLabel,
  modelOf,
  MOWER_MODELS,
  OUTLINE_LEEWAY,
  dockFootprint,
  outlineOf,
  outsideLimits,
  plannerOutline,
  plannerSizes,
  insideEdge,
  isPin,
  PIN_SIDE,
  pinAt,
  realEdges,
  realInsides,
  roundBends,
  sizesBody,
  spotPlaces,
  standing,
  steadyBody,
  swathAfter,
  swathEnd,
  wheelSets,
  withModelOutline,
  type MowerBody,
  type PlannerSettings,
  osOutline,
  type Geometry,
} from './mowerBody';

const settings = (values: Record<string, unknown>): PlannerSettings => ({
  settings: Object.fromEntries(
    Object.entries(values).map(([k, value]) => [k, {value, default: null, stored: true, type: 'number', settable: true}]),
  ),
});

describe('the blade the strip on the map is drawn with', () => {
  const body: MowerBody = {width: 0.41, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0};
  const planner = (values: Record<string, unknown>, stored = true): PlannerSettings => {
    const s = settings({robot_width: null, ...values});
    for (const k of Object.values(s.settings)) k.stored = stored;
    return s;
  };

  it("is the one of the mower's sizes, whatever the planner says", () => {
    expect(bladeCut(body, planner({mower_width: 0.22}))).toBe(body);
    expect(bladeCut(body, null)).toBe(body);
  });

  it("is the planner's where it was set there, without making a body of it", () => {
    const s = planner({mower_width: 0.22, blade_ahead: 0.1});
    expect(bodyFrom(s)).toBeNull();
    expect(bladeCut(null, s)).toEqual({blade: 0.22, bladeAhead: 0.1, bladeOffset: 0});
    expect(bladeCut({...body, blade: 0}, s)?.blade).toBe(0.22);
  });

  it("is not known from the planner's default, the lane spacing or nothing", () => {
    expect(bladeCut(null, planner({mower_width: 0.18}, false))).toBeNull();
    expect(bladeCut(null, planner({tool_width: 0.13}))).toBeNull();
    expect(bladeCut(null, planner({mower_width: 0}))).toBeNull();
    expect(bladeCut(null, null)).toBeNull();
    expect(bladeCut(undefined, undefined)).toBeNull();
  });
});

it('the sets of wheels to choose from are those the app has pictures of', () => {
  const geo = (ids: string[]) => ({wheel_sets: ids.map((id) => ({id}))}) as Geometry;
  expect([null, {} as Geometry, geo(['old', 'new']), geo(['old', 'new', 'to_come'])].map(wheelSets)).toEqual([[], [], ['old', 'new'], ['old', 'new']]);
});

describe('steadyBody', () => {
  it('gives the same object for the same sizes', () => {
    const a: MowerBody = {width: 0.41, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0};
    expect(steadyBody(a)).toBe(a);
    expect(steadyBody({...a})).toBe(a);
    const b = {...a, width: 0.4};
    expect(steadyBody(b)).toBe(b);
    expect(steadyBody({...a})).not.toBe(a);
    expect(steadyBody(null)).toBeNull();
  });
});

describe('mower body', () => {
  it('needs width, front and rear', () => {
    expect(bodyFrom(null)).toBeNull();
    expect(bodyFrom(settings({robot_width: 0.4, robot_front: 0.43}))).toBeNull();
    expect(bodyFrom(settings({robot_width: 0.4, robot_front: 0.43, robot_rear: null}))).toBeNull();
    expect(bodyFrom(settings({robot_width: 0, robot_front: 0.43, robot_rear: 0.14}))).toBeNull();
    expect(bodyFrom(settings({robot_width: 0.4, robot_front: 0.43, robot_rear: 0.14, mower_width: 0.18, blade_ahead: 0.17}))).toEqual({
      width: 0.4,
      front: 0.43,
      rear: 0.14,
      blade: 0.18,
      bladeAhead: 0.17,
      bladeOffset: 0,
    });
  });

  it('puts the body around the point the mower follows, turned with its heading', () => {
    const b = {width: 0.4, front: 0.43, rear: 0.14, blade: 0.18, bladeAhead: 0.17, bladeOffset: 0.05};
    const east = bodyShape(b, 1, 2, 0);
    expect(east.corners.map((c) => [+c.x.toFixed(6), +c.y.toFixed(6)])).toEqual([
      [1.43, 2.2],
      [0.86, 2.2],
      [0.86, 1.8],
      [1.43, 1.8],
    ]);
    expect(east.blade.x).toBeCloseTo(1.17);
    expect(east.blade.y).toBeCloseTo(2.05); // left of heading east is north
    expect(east.middle.x).toBeCloseTo(1.145);
    // facing north: ahead is +y, left is -x
    const north = bodyShape(b, 0, 0, Math.PI / 2);
    expect(north.blade.x).toBeCloseTo(-0.05);
    expect(north.blade.y).toBeCloseTo(0.17);
    expect(north.corners[0].x).toBeCloseTo(-0.2);
    expect(north.corners[0].y).toBeCloseTo(0.43);
  });
});

describe('body spots', () => {
  it('draws one body per place', () => {
    // a turn on the spot reported 30 times, a loop corner over half a metre of path, a drive between parts further away
    const spin = Array.from({length: 30}, (_, i) => ({x: 1, y: 1, yaw: i * 0.2, kind: 'spin'}));
    const corner = Array.from({length: 6}, (_, i) => ({x: 1.2 + i * 0.1, y: 1, yaw: 0, kind: 'loop'}));
    const transit = [{x: 5, y: 5, yaw: 1, kind: 'transit'}];
    const places = spotPlaces([...spin, ...corner, ...transit]);
    expect(places).toHaveLength(2);
    expect(places[0].kinds).toEqual(['spin', 'loop']);
    expect(places[1]).toEqual({spot: transit[0], kinds: ['transit']});
    expect(spotPlaces([])).toEqual([]);
  });
});

const body = {width: 0.4, front: 0.43, rear: 0.14, blade: 0.18, bladeAhead: 0.17, bladeOffset: 0};

describe('mower sizes in the app', () => {
  it('takes the sizes set in the app, width, front and rear needed', () => {
    expect(sizesBody(undefined)).toBeNull();
    expect(sizesBody({width: 0.4, front: 0.43})).toBeNull();
    expect(sizesBody({width: 0, front: 0.43, rear: 0.14})).toBeNull();
    expect(sizesBody({width: 0.4, front: 0.43, rear: 0.14, blade: 0.18, bladeAhead: 0.17})).toEqual(body);
    // a blade wider than 40 cm isn't taken
    expect(sizesBody({width: 0.4, front: 0.43, rear: 0.14, blade: 0.5})?.blade).toBe(0);
  });

  it('turns a drawn blade slower than the real one', () => {
    expect(bladeSeconds(2400)).toBe(2.5);
    expect(bladeSeconds(2450)).toBe(2.5);
    expect(bladeSeconds(100)).toBe(10);
    expect(bladeSeconds(-30000)).toBe(1);
  });
});

describe('cut strip', () => {
  it('follows the blade ahead of the track in one line', () => {
    // there and back on two lanes 0.15 m apart, a turn on the spot at each end
    const track = [
      {x: 0, y: 0},
      {x: 5, y: 0},
      {x: 5, y: 0.15},
      {x: 0, y: 0.15},
    ];
    const {strip} = swathAfter(track, body, null);
    expect(strip[0].x).toBeCloseTo(0.17);
    expect(strip[0].y).toBeCloseTo(0);
    expect(strip[1].x).toBeCloseTo(5.17);
    // the lane back starts where the mower faces west, its blade 0.17 m to the west of the track
    expect(strip.at(-1)!.x).toBeCloseTo(-0.17);
    expect(strip.at(-1)!.y).toBeCloseTo(0.15);
    // in between the blade swings round at the end of the lanes
    expect(strip.length).toBeGreaterThan(10);
    expect(Math.min(...strip.slice(1, -1).map((q) => q.x))).toBeGreaterThan(4.7);
  });

  it('rounds the ends of a stretch like the blade', () => {
    const half = swathEnd({x: 0, y: 0}, {x: 1, y: 0}, 0.09);
    expect(half[0].x).toBeCloseTo(1);
    expect(Math.abs(half[0].y)).toBeCloseTo(0.09);
    expect(half[4].x).toBeCloseTo(1.09);
    expect(half[4].y).toBeCloseTo(0);
    expect(half[8].x).toBeCloseTo(1);
  });

  it('takes no heading from a tiny first step', () => {
    const track = [
      {x: 0, y: 0},
      {x: 0.005, y: -0.005},
      {x: 2, y: 0.1},
      {x: 4, y: 0.3},
    ];
    const {strip} = swathAfter(track, body, null);
    expect(strip[0].y).toBeCloseTo(0.17 * Math.sin(Math.atan2(0.1, 2)), 4);
  });

  it('has nothing for a mower standing still', () => {
    expect(swathAfter([{x: 1, y: 1}], body, null).strip).toEqual([]);
    expect(swathAfter([{x: 1, y: 1}, {x: 1.03, y: 1}], body, null).strip).toEqual([]);
  });
});

describe('cut strip on a wobbly track', () => {
  it('keeps the blade steady along a lane with gps wobble', () => {
    // a lane east with 1 cm wobble every 6 cm
    const track = Array.from({length: 60}, (_, i) => ({x: i * 0.06, y: i % 2 ? 0.01 : -0.01}));
    const {strip} = swathAfter(track, body, null);
    expect(strip.length).toBeGreaterThan(50);
    // the blade 17 cm ahead wobbles little more than the track itself
    for (const p of strip.slice(6)) expect(Math.abs(p.y)).toBeLessThan(0.025);
  });
});

describe('real edges', () => {
  const square = (id: string, type: string, x0: number, y0: number, size: number): MapArea =>
    ({
      id,
      properties: {type},
      outline: [
        {x: x0, y: y0},
        {x: x0 + size, y: y0},
        {x: x0 + size, y: y0 + size},
        {x: x0, y: y0 + size},
      ],
    }) as MapArea;
  const box = (o: {x: number; y: number}[]) => {
    const xs = o.map((p) => p.x);
    const ys = o.map((p) => p.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((v) => +v.toFixed(3));
  };

  // a rectangle 40 cm wide, 43 cm ahead of the rear axle and 18 cm behind it
  const rect: MowerBody = {width: 0.4, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.18, bladeOffset: 0};
  const inside = (rings: {x: number; y: number}[][], x: number, y: number) => rings.filter((r) => containsPoint(r, x, y)).length % 2 === 1;

  it('grows the lawn by half the width, round at the corners, areas side by side as one', () => {
    const {lawn} = realEdges([square('a', 'mow', 0, 0, 4), square('b', 'mow', 4, 0, 4), square('n', 'nav', 9, 0, 2)], rect);
    // the nav area not in it
    expect(lawn).toHaveLength(1);
    expect(inside(lawn, 2, -0.15)).toBe(true);
    expect(inside(lawn, 2, -0.25)).toBe(false);
    // a corner rounded by the 20 cm, the front reaches no further there
    expect(inside(lawn, 8.1, -0.1)).toBe(true);
    expect(inside(lawn, 8.17, -0.17)).toBe(false);
    const [x0, y0, x1, y1] = box(lawn[0]);
    for (const v of [x0, y0]) expect(v).toBeCloseTo(-0.2, 2);
    expect(x1).toBeCloseTo(8.2, 2);
    expect(y1).toBeCloseTo(4.2, 2);
  });

  it('takes the side off the obstacles it drove round', () => {
    const {obstacles} = realEdges([square('o', 'obstacle', 1, 1, 1)], rect);
    expect(obstacles).toHaveLength(1);
    const [x0, y0, x1, y1] = box(obstacles[0]);
    for (const v of [x0, y0]) expect(v).toBeCloseTo(1.2, 2);
    for (const v of [x1, y1]) expect(v).toBeCloseTo(1.8, 2);
  });

  it("finds an obstacle's real edge, none for one tighter than the width", () => {
    const [x0, y0, x1, y1] = box(insideEdge(square('o', 'obstacle', 1, 1, 1).outline, rect)!);
    for (const v of [x0, y0]) expect(v).toBeCloseTo(1.2, 2);
    for (const v of [x1, y1]) expect(v).toBeCloseTo(1.8, 2);
    expect(insideEdge(square('o', 'obstacle', 0, 0, 0.3).outline, rect)).toBeNull();
  });

  it('leaves out an obstacle the mower drove round tighter than its width', () => {
    expect(realEdges([square('o', 'obstacle', 0, 0, 0.3)], rect).obstacles).toEqual([]);
  });

  it('shrinks obstacles side by side together, no edge between them', () => {
    const areas = [square('a', 'obstacle', 1, 1, 1), square('b', 'obstacle', 2, 1, 1), square('w', 'nav', 1, 2.02, 2)];
    const {obstacles, grass} = realEdges(areas, rect);
    expect(obstacles).toHaveLength(1);
    expect(inside(obstacles, 2, 1.5)).toBe(true);
    expect(inside(grass.obstacles, 2, 1.5)).toBe(false);
    // the way 2 cm off is one with them too, the outside keeps its strip
    expect(inside(grass.obstacles, 1.5, 1.95)).toBe(false);
    expect(inside(grass.obstacles, 1.5, 1.1)).toBe(true);
    const of = realInsides(areas, rect);
    const [x0, , x1] = box(of.get('a')!);
    expect(x0).toBeCloseTo(1.2, 2);
    expect(x1).toBeCloseTo(2, 2);
    expect(box(of.get('b')!)[0]).toBeCloseTo(2, 2);
  });

  it('shrinks an obstacle lying in a way all round, one beside the way together with it', () => {
    // a tree in the middle of a terrace, a bed 2 cm off its side
    const areas = [square('w', 'nav', 0, 0, 4), square('t', 'obstacle', 1.5, 1.5, 1), square('b', 'obstacle', 4.02, 1, 1)];
    const of = realInsides(areas, rect);
    for (const [v, want] of box(of.get('t')!).map((v, i) => [v, [1.7, 1.7, 2.3, 2.3][i]])) expect(v).toBeCloseTo(want, 2);
    const [x0, , x1] = box(of.get('b')!);
    expect(x0).toBeCloseTo(4.02, 2);
    expect(x1).toBeCloseTo(4.82, 2);
    const {obstacles, grass} = realEdges(areas, rect);
    expect(inside(obstacles, 2, 2)).toBe(true);
    expect(inside(obstacles, 1.6, 2)).toBe(false);
    // the strip round the tree is the terrace, the bed's along the lawn is lawn
    expect(inside(grass.obstacles, 1.6, 2)).toBe(false);
    expect(inside(grass.obstacles, 4.1, 1.5)).toBe(false);
    expect(inside(grass.obstacles, 4.9, 1.5)).toBe(true);
  });

  it('shrinks an obstacle all round across where two ways meet and beside another way it touches', () => {
    // two terraces side by side, a tree across where they meet, a pot in the first against the second, one near the edge
    const areas = [
      square('w1', 'nav', 0, 0, 4),
      square('w2', 'nav', 4, 0, 4),
      square('t', 'obstacle', 3.5, 0.5, 1),
      square('p', 'obstacle', 3, 2.5, 1),
      square('e', 'obstacle', 0.1, 1.5, 1),
    ];
    const of = realInsides(areas, rect);
    const all = (id: string, want: number[]) => box(of.get(id)!).forEach((v, i) => expect(v).toBeCloseTo(want[i], 2));
    all('t', [3.7, 0.7, 4.3, 1.3]);
    all('p', [3.2, 2.7, 3.8, 3.3]);
    // none of their strips is lawn, the one by the terrace's edge neither
    const {grass} = realEdges(areas, rect);
    for (const [x, y] of [[3.6, 1], [4.4, 1], [3.9, 3], [0.15, 2]]) expect(inside(grass.obstacles, x, y)).toBe(false);
  });

  it('shrinks decoration like an obstacle, side by side together with one', () => {
    const areas = [square('a', 'obstacle', 1, 1, 1), square('b', 'decor', 2, 1, 1)];
    const as = [square('a', 'obstacle', 1, 1, 1), square('b', 'obstacle', 2, 1, 1)];
    expect(box(realInsides(areas, rect).get('b')!)).toEqual(box(realInsides(as, rect).get('b')!));
    expect(realEdges(areas, rect).obstacles).toHaveLength(1);
  });

  it('leaves pins out: they stand on the lawn, nothing goes round them', () => {
    const pin = (id: string, x: number, y: number): MapArea => ({...square(id, 'decor', x - 0.05, y - 0.05, 0.1), properties: {type: 'decor', pin: true}});
    const decor = square('d', 'decor', 1, 1, 1);
    expect([isPin(pin('p', 1, 1)), standing(pin('p', 1, 1)), isPin(decor), standing(decor)]).toEqual([true, false, false, true]);
    expect(isPin({...decor, properties: {type: 'obstacle', pin: true}})).toBe(false);
    // an openmower that dropped pin: its square says it, kept as floats too. any other decoration doesn't
    const lost = {...pin('p', 2.95, -7.3), properties: {type: 'decor'}};
    expect(isPin(lost)).toBe(true);
    expect(isPin({...lost, outline: lost.outline.map((p) => ({x: Math.fround(p.x), y: Math.fround(p.y)}))})).toBe(true);
    expect(isPin({...lost, properties: {type: 'obstacle'}})).toBe(false);
    expect(isPin(square('d', 'decor', 1, 1, PIN_SIDE * 2))).toBe(false);
    expect(isPin({...lost, outline: [...lost.outline, lost.outline[0]]})).toBe(false);
    // turned it isn't the square
    const turned = lost.outline.map((p) => ({x: 2.95 + (p.x - 2.95 - (p.y + 7.3)) * Math.SQRT1_2, y: -7.3 + (p.x - 2.95 + (p.y + 7.3)) * Math.SQRT1_2}));
    expect(isPin({...lost, outline: turned})).toBe(false);
    expect(pinAt(pin('p', 1.5, 2))).toEqual({x: expect.closeTo(1.5, 9), y: expect.closeTo(2, 9)});
    const areas = [square('a', 'mow', 0, 0, 4), square('o', 'obstacle', 1, 1, 1), square('w', 'nav', 3, 0, 1)];
    // one on the lawn, one in the obstacle, one on the way
    const pinned = [...areas, pin('p', 0.5, 3), pin('q', 1.5, 1.5), pin('r', 3.5, 0.5)];
    expect(realEdges(pinned, rect)).toEqual(realEdges(areas, rect));
    expect(realInsides(pinned, rect)).toEqual(realInsides(areas, rect));
  });

  it('keeps what the obstacles and ways give while only a lawn changes', () => {
    const sides = [square('o', 'obstacle', 1, 1, 1), square('w', 'nav', 3, 0, 2)];
    const before = realEdges([square('a', 'mow', 0, 0, 4), ...sides], rect);
    const after = realEdges([square('a', 'mow', 0, 0, 5), ...sides], rect);
    expect(after.obstacles).toBe(before.obstacles);
    expect(after.lawn).not.toEqual(before.lawn);
    expect(realInsides([square('a', 'mow', 0, 0, 5), ...sides], rect).get('o')).toBe(realInsides([...sides], rect).get('o'));
  });

  it("keeps an obstacle's real edge while one far off moves, works out the one moved and its neighbour again", () => {
    const far = square('c', 'obstacle', 6, 6, 1);
    const before = realInsides([square('a', 'obstacle', 1, 1, 1), square('b', 'obstacle', 2, 1, 1), far], rect);
    // a moved half a meter off b: they aren't one any more
    const a = square('a', 'obstacle', 1, 1, 1);
    a.outline[1] = {x: 1.5, y: 1};
    a.outline[2] = {x: 1.5, y: 2};
    const after = realInsides([a, square('b', 'obstacle', 2, 1, 1), far], rect);
    expect(after.get('c')).toBe(before.get('c'));
    expect(box(before.get('b')!)[0]).toBeCloseTo(2, 2);
    expect(box(after.get('b')!)[0]).toBeCloseTo(2.2, 2);
    expect(box(after.get('a')!)[2]).toBeCloseTo(1.3, 2);
  });

  it("keeps the lawns' real edge while only an obstacle moves", () => {
    const lawn = square('l', 'mow', 0, 0, 4);
    const before = realEdges([lawn, square('o', 'obstacle', 1, 1, 1)], rect);
    const after = realEdges([lawn, square('o', 'obstacle', 1.5, 1, 1)], rect);
    expect(after.lawn).toBe(before.lawn);
    expect(after.grass.outside).toBe(before.grass.outside);
    expect(after.obstacles).not.toEqual(before.obstacles);
  });

  it('counts the strip between a line and its real edge as lawn, outside the area and inside an obstacle', () => {
    const {grass} = realEdges([square('a', 'mow', 0, 0, 4), square('o', 'obstacle', 1, 1, 1)], rect);
    expect(inside(grass.outside, 2, -0.1)).toBe(true);
    expect(inside(grass.outside, 2, 0.1)).toBe(false);
    expect(inside(grass.outside, 2, -0.3)).toBe(false);
    expect(inside(grass.obstacles, 1.1, 1.5)).toBe(true);
    expect(inside(grass.obstacles, 1.5, 1.5)).toBe(false);
  });
});

describe('real outline', () => {
  const outline: [number, number][] = [
    [0.4, 0.1],
    [0.3, 0.2],
    [-0.1, 0.2],
    [-0.1, -0.2],
    [0.3, -0.2],
    [0.4, -0.1],
  ];

  it('takes robot_outline when it is at least 3 points, the rectangle otherwise', () => {
    const base = {robot_width: 0.4, robot_front: 0.4, robot_rear: 0.1};
    expect(bodyFrom(settings({...base, robot_outline: outline}))?.outline).toEqual(outline);
    expect(bodyFrom(settings({...base, robot_outline: null}))?.outline).toBeUndefined();
    expect(bodyFrom(settings({...base, robot_outline: outline.slice(0, 2)}))?.outline).toBeUndefined();
    expect(outlineOf([[0, 0], [1, NaN], [0, 1]])).toBeUndefined();
    // in cm, around another point, or tiny: no outline
    expect(outlineOf(outline.map(([a, l]) => [a * 100, l * 100]))).toBeUndefined();
    expect(outlineOf(outline.map(([a, l]) => [a + 0.6, l]))).toBeUndefined();
    expect(outlineOf(outline.map(([a, l]) => [a / 10, l / 10]))).toBeUndefined();
    for (const m of MOWER_MODELS.filter((x) => x.outline)) expect(outlineOf(m.outline)).toEqual(m.outline);
    expect(sizesBody({width: 0.4, front: 0.4, rear: 0.1, outline})?.outline).toEqual(outline);
  });

  it('draws the body along the outline, turned with the heading', () => {
    const b = {width: 0.4, front: 0.4, rear: 0.1, blade: 0.18, bladeAhead: 0.17, bladeOffset: 0, outline};
    const north = bodyShape(b, 1, 2, Math.PI / 2);
    expect(north.corners).toHaveLength(6);
    // ahead is +y, left is -x
    expect(north.corners[0].x).toBeCloseTo(0.9);
    expect(north.corners[0].y).toBeCloseTo(2.4);
  });

  it('grows an outline outwards with pointed corners, either way round', () => {
    const square: [number, number][] = [
      [0.1, 0.1],
      [-0.1, 0.1],
      [-0.1, -0.1],
      [0.1, -0.1],
    ];
    expect(grownOutline(square, 0.01)).toEqual([
      [0.11, 0.11],
      [-0.11, 0.11],
      [-0.11, -0.11],
      [0.11, -0.11],
    ]);
    expect(grownOutline([...square].reverse(), 0.01)).toEqual([
      [0.11, -0.11],
      [-0.11, -0.11],
      [-0.11, 0.11],
      [0.11, 0.11],
    ]);
  });

  it('finds the model of an outline grown for the planner', () => {
    for (const m of MOWER_MODELS.filter((x) => x.outline)) {
      const g = grownOutline(m.outline!, OUTLINE_LEEWAY);
      expect(Math.max(...g.map(([a]) => a))).toBeCloseTo(Math.max(...m.outline!.map(([a]) => a)) + OUTLINE_LEEWAY, 2);
      expect(Math.min(...g.map(([a]) => a))).toBeCloseTo(-m.sizes.rear - OUTLINE_LEEWAY, 2);
      expect(measuredOutline(g)).toEqual(m.outline);
    }
    expect(measuredOutline(outline)).toEqual(outline);
  });

  it('takes a size typed in cm only when it is all one number', () => {
    expect(cmMetres('41')).toBe(0.41);
    expect(cmMetres(' 18,5 ')).toBe(0.185);
    expect(cmMetres('-3')).toBe(-0.03);
    expect(cmMetres('.5')).toBe(0.005);
    for (const t of ['', '4 1', '41abc', '1e3', '41,5,5', '-', 'abc']) expect(cmMetres(t)).toBeNull();
  });

  it('keeps a stored outline as it is when saved again unchanged, a model one gets the leeway once', () => {
    const nx = MOWER_MODELS.find((m) => m.key === 'yf-nx')!.outline!;
    const other: [number, number][] = [
      [0.3, 0.2],
      [-0.1, 0.2],
      [-0.1, -0.2],
      [0.3, -0.2],
    ];
    const again = (o: [number, number][]) => plannerOutline(measuredOutline(o)!);
    for (const stored of [other, grownOutline(nx, OUTLINE_LEEWAY)]) {
      expect(again(again(again(stored)))).toEqual(stored);
    }
    expect(again(nx)).toEqual(grownOutline(nx, OUTLINE_LEEWAY));
    expect(again(again(nx))).toEqual(grownOutline(nx, OUTLINE_LEEWAY));
  });

  it('takes every model within the limits of the sizes, a slipped unit is outside', () => {
    for (const m of MOWER_MODELS) {
      for (const key of ['width', 'front', 'rear', 'blade'] as const) {
        if (m.sizes[key] !== undefined) expect([m.key, key, outsideLimits(key, m.sizes[key]!)]).toEqual([m.key, key, null]);
      }
    }
    // 0.18 typed for 18 cm, 180 for 18 cm
    expect(outsideLimits('blade', 0.0018)).toEqual({min: 5, max: 40});
    expect(outsideLimits('blade', 1.8)).toEqual({min: 5, max: 40});
    expect(outsideLimits('width', 0.0041)).toEqual({min: 10, max: 150});
    expect(outsideLimits('rear', 0)).toBeNull();
    expect(outsideLimits('rear', -0.01)).toEqual({min: 0, max: 150});
    expect(outsideLimits('bladeAhead', -5)).toBeNull();
  });

  it('fits the sizes of the models that have one', () => {
    for (const m of MOWER_MODELS.filter((x) => x.outline)) {
      const xs = m.outline!.map(([a]) => a);
      const ys = m.outline!.map(([, l]) => Math.abs(l));
      // the Tron's bar reaches 3 mm past the front of its sizes, its outline 5 mm
      expect(Math.max(...xs)).toBeCloseTo(m.sizes.front + (m.key === 'airseekers-tron' ? 0.005 : 0), 3);
      // the NX's outline ends 3 mm before the back of its rounded sizes
      expect(Math.min(...xs)).toBeCloseTo(-m.sizes.rear + (m.key === 'yf-nx-series' ? 0.003 : 0), 3);
      expect(Math.max(...ys)).toBeLessThanOrEqual(m.sizes.width / 2 + 0.001);
      expect(modelOf({...m.sizes, outline: m.outline})).toBe(m.key);
    }
  });
});

describe('the outline of MowBite OS', () => {
  const POINTS: [number, number][] = [[0.43, 0.06], [0.19, 0.21], [-0.16, 0.06], [-0.16, -0.06], [0.19, -0.21], [0.43, -0.06]];
  const PLATFORM = {robot_width: 0.42, robot_front: 0.43, robot_rear: 0.16};
  type Sizes = typeof PLATFORM;
  const os = (value: Sizes, outline: {value: unknown; stored?: boolean}) =>
    Object.fromEntries([
      ...Object.entries(value).map(([k, v]) => [k, {value: v, default: PLATFORM[k as keyof Sizes]}]),
      ['robot_outline', {default: POINTS, stored: false, ...outline}],
    ]) as Geometry['settings'];
  const drawn = (s: Geometry['settings'], typed: Partial<Record<keyof Sizes, number | null>> = {}) =>
    osOutline(s, (k) => (k in typed ? typed[k]! : (s[k].value as number)));

  it("goes with the platform's sizes only, also before they are saved", () => {
    const own = os(PLATFORM, {value: POINTS});
    expect(drawn(own)).toEqual(POINTS);
    expect(drawn(own, {robot_width: 0.47})).toBeNull();
    expect(drawn(own, {robot_rear: null})).toBeNull();
    const other = os({...PLATFORM, robot_width: 0.47}, {value: []});
    expect(drawn(other)).toBeNull();
    expect(drawn(other, {robot_width: 0.42})).toEqual(POINTS);
  });

  it('stays with any size once it was set for the mower, and is none where the mower has none', () => {
    expect(drawn(os(PLATFORM, {value: POINTS, stored: true}), {robot_width: 0.47})).toEqual(POINTS);
    expect(drawn(os(PLATFORM, {value: [], stored: true}))).toBeNull();
    expect(drawn({})).toBeNull();
  });
});

describe('docking station from above', () => {
  const geo = (value: unknown) => ({settings: {dock_footprint: {value}}});
  it('is the footprint the mower gives, none for an empty or broken list', () => {
    // ahead of the mower, which doesn't stand inside it
    const station = [[0.95, 0.28], [0.3, 0.28], [0.3, -0.28], [0.95, -0.28]];
    expect(dockFootprint(geo(station))).toEqual(station);
    expect(dockFootprint(geo([]))).toBeNull();
    expect(dockFootprint(geo([[0, 0], [1, 0]]))).toBeNull();
    expect(dockFootprint(geo([[0, 0], [1, 'a'], [0, 1]]))).toBeNull();
    expect(dockFootprint({settings: {}})).toBeNull();
    expect(dockFootprint(null)).toBeNull();
  });
  it('lies along the way the mower drives onto the contacts, turned round for one docking backwards', () => {
    const station = [[-0.3, 0.28], [-0.95, 0.28], [-0.95, -0.2], [-0.3, -0.2]];
    const contact = (x: number) => ({settings: {dock_footprint: {value: station}, dock_contact_x: {value: x}}});
    expect(dockFootprint(contact(-0.1))).toEqual([[0.3, -0.28], [0.95, -0.28], [0.95, 0.2], [0.3, 0.2]]);
    expect(dockFootprint(contact(0.2))).toEqual(station);
  });

  it('lies around the mower docked at the station, turned with it', () => {
    // facing north at 10, 5: ahead is up, left is west
    const [a, b] = outlineAt([[1, 0], [0, 0.5]], 10, 5, Math.PI / 2);
    expect(a.x).toBeCloseTo(10);
    expect(a.y).toBeCloseTo(6);
    expect(b.x).toBeCloseTo(9.5);
    expect(b.y).toBeCloseTo(5);
  });
});

describe('mower models', () => {
  it('knows the sizes measured on a real one, to the millimetre', () => {
    expect(modelOf({width: 0.42, front: 0.43, rear: 0.16, blade: 0.18, bladeAhead: 0.185})).toBe('yf-nx-series');
    expect(modelOf({width: 0.425, front: 0.47, rear: 0.1, blade: 0.18, bladeAhead: 0.18})).toBe('yf-classic500');
    expect(modelOf({width: 0.4, front: 0.425, rear: 0.157, blade: 0.18, bladeAhead: 0.178})).toBe('yf-sa650');
    expect(modelOf({width: 0.41, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.185})).toBe('yf-nx');
    expect(modelOf({width: 0.535, front: 0.57, rear: 0.205, blade: 0.3, bladeAhead: 0.225})).toBe('jd-tango-e5-series');
    expect(modelOf({width: 0.505, front: 0.6, rear: 0.21, blade: 0.3, bladeAhead: 0.225})).toBe('jd-tango-e5');
    expect(modelOf({...MOWER_MODELS[0].sizes, width: 0.43})).toBeNull();
    expect(modelOf(undefined)).toBeNull();
  });

  it('keeps the previous sizes of a mower measured anew with their outline, listed only while in use', () => {
    const twice = MOWER_MODELS.filter((m) => MOWER_MODELS.some((x) => x.former && x.label === m.label));
    expect(twice.map((m) => [m.key, modelLabel(m)])).toEqual([
      ['yf-nx-series', 'YardForce NX60 / NX80 / NX100'],
      ['yf-nx', 'YardForce NX60 / NX80 / NX100 (previous dimensions)'],
      ['jd-tango-e5-series', 'John Deere Tango E5 / SABO MOWiT 500F'],
      ['jd-tango-e5', 'John Deere Tango E5 / SABO MOWiT 500F (previous dimensions)'],
    ]);
    for (const m of twice) expect([autoOutlineModel(m.sizes)?.key, measuredOutline(plannerOutline(m.outline!))]).toEqual([m.key, m.outline]);
    const now = ['yf-nx-series', 'yf-classic500', 'yf-sa650', 'jd-tango-e5-series', 'airseekers-tron'];
    expect(modelChoices('yf-nx-series', null).map((m) => m.key)).toEqual(now);
    expect(modelChoices('', 'jd-tango-e5').map((m) => m.key)).toEqual([...now.slice(0, 4), 'jd-tango-e5', now[4]]);
    expect(modelChoices('jd-tango-e5', 'yf-nx')).toEqual(MOWER_MODELS);
  });

  it('has no outline of an SA650, none was measured', () => {
    const {sizes} = MOWER_MODELS.find((m) => m.key === 'yf-sa650')!;
    expect(autoOutlineModel(sizes)).toBeUndefined();
    expect(withModelOutline(sizes)).toEqual(sizes);
  });

  it("gives the Tron its outline measured on the mower, reaching the rectangle's sides and back, its bar 5 mm past the front", () => {
    const tron = MOWER_MODELS.find((m) => m.key === 'airseekers-tron')!;
    expect(autoOutlineModel(tron.sizes)).toBe(tron);
    const xs = tron.outline!.map(([x]) => x);
    const ys = tron.outline!.map(([, y]) => y);
    expect([Math.max(...xs), -Math.min(...xs), Math.max(...ys) - Math.min(...ys)]).toEqual([tron.sizes.front + 0.005, tron.sizes.rear, tron.sizes.width]);
  });

  it("covers every part of the Tron's shape and its drive wheels with the Tron's outline", () => {
    const tron = MOWER_MODELS.find((m) => m.key === 'airseekers-tron')!;
    // to half a millimetre: the hubs reach the outline's sides
    const around = grownOutline(tron.outline!, 0.0005).map(([x, y]) => ({x, y}));
    const {wheel_left, wheel_right} = wheelBoxes(TRON_WHEELS.track, TRON_WHEELS.wheel_radius, TRON_WHEELS.wheel_width);
    const out = [...TRON_SHAPE, {id: 'wheel_left', points: wheel_left}, {id: 'wheel_right', points: wheel_right}].flatMap((p) =>
      p.points.filter(([x, y]) => !containsPoint(around, x, y)).map((q) => [p.id, ...q]),
    );
    expect(out).toEqual([]);
  });
});

describe('outline on its own', () => {
  const nx = MOWER_MODELS.find((m) => m.key === 'yf-nx')!;

  it("goes with sizes that are exactly a model's, not with the rectangle kept or other sizes", () => {
    expect(autoOutlineModel(nx.sizes)?.key).toBe('yf-nx');
    expect(autoOutlineModel(nx.sizes, true)).toBeUndefined();
    expect(autoOutlineModel({...nx.sizes, width: 0.42})).toBeUndefined();
    expect(autoOutlineModel(undefined)).toBeUndefined();
    expect(withModelOutline(nx.sizes)?.outline).toEqual(nx.outline);
    expect(withModelOutline(nx.sizes, true)?.outline).toBeUndefined();
    expect(sizesBody(withModelOutline(nx.sizes))?.outline).toEqual(nx.outline);
    expect(withModelOutline(undefined)).toBeUndefined();
  });

  it('keeps an outline that is stored', () => {
    const own: [number, number][] = [
      [0.43, 0.1],
      [-0.18, 0.1],
      [-0.18, -0.1],
      [0.43, -0.1],
    ];
    expect(withModelOutline({...nx.sizes, outline: own})?.outline).toEqual(own);
  });

  it("reads the planner's sizes as the app's", () => {
    const s = settings({robot_width: 0.535, robot_front: 0.57, robot_rear: 0.205, mower_width: 0.3, blade_ahead: 0.225, blade_offset: 0});
    expect(plannerSizes(s)).toEqual({width: 0.535, front: 0.57, rear: 0.205, blade: 0.3, bladeAhead: 0.225, bladeOffset: 0});
    expect(autoOutlineModel(plannerSizes(s))?.key).toBe('jd-tango-e5-series');
    expect(autoOutlineModel(plannerSizes(settings({robot_width: 0.535, robot_front: 0.57})))).toBeUndefined();
  });
});

describe('strip in chunks', () => {
  const body = {width: 0.41, front: 0.43, rear: 0.18, blade: 0.18, bladeAhead: 0.185, bladeOffset: 0};

  it('goes on across the chunks of a trail as if it were one', () => {
    // a lane bending left, cut in two in the bend, the second chunk starting with the last point of the first
    const track = [
      ...Array.from({length: 20}, (_, i) => ({x: i * 0.1, y: 0})),
      ...Array.from({length: 20}, (_, i) => ({x: 1.9 + (i + 1) * 0.07, y: (i + 1) * 0.07})),
    ];
    const whole = swathAfter(track, body, null).strip;
    const one = swathAfter(track.slice(0, 24), body, null);
    const two = swathAfter(track.slice(23), body, one.state);
    expect(two.strip[0]).toBe(one.strip.at(-1));
    expect(two.strip.at(-1)!.x).toBeCloseTo(whole.at(-1)!.x, 9);
    expect(two.strip.at(-1)!.y).toBeCloseTo(whole.at(-1)!.y, 9);
  });
});

describe('round bends', () => {
  // a bend of radius 3 m with a point every 0.5 m, like a recorded track simplified to a centimetre
  const arc = Array.from({length: 13}, (_, i) => ({x: 3 * Math.sin(i / 6), y: 3 - 3 * Math.cos(i / 6), b: true}));

  it('draws a bend round through its points', () => {
    const r = roundBends(arc);
    for (const p of arc) expect(r).toContainEqual(p);
    // on the real circle, where the 0.5 m straight pieces are up to 1 cm off it; at the two ends, where the track
    // starts and stops mid bend, the curve leaves straight
    const off = (p: {x: number; y: number}) => Math.abs(Math.hypot(p.x, p.y - 3) - 3);
    const inner = r.filter((p) => Math.atan2(p.x, 3 - p.y) * 6 > 1 && Math.atan2(p.x, 3 - p.y) * 6 < 11);
    for (const p of inner) expect(off(p)).toBeLessThan(0.0005);
    for (const p of r) expect(off(p)).toBeLessThan(0.008);
    const turns = r.slice(2).map((c, i) => {
      const [a, b] = [r[i], r[i + 1]];
      return Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
    });
    expect(Math.max(...turns)).toBeLessThan((2 * Math.PI) / 180);
    expect(r.every((p) => p.b)).toBe(true);
  });

  it('keeps the corners of a turn and straight lanes as they are', () => {
    const lanes = [
      {x: 0, y: 0},
      {x: 5, y: 0},
      {x: 5, y: 0.14},
      {x: 0, y: 0.14},
    ];
    expect(roundBends(lanes)).toEqual(lanes);
    const straight = [
      {x: 0, y: 0},
      {x: 1, y: 0},
      {x: 2, y: 0},
    ];
    expect(roundBends(straight)).toEqual(straight);
  });
});
