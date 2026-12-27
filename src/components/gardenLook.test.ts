import {pinSquare} from '@/app/map/editing';
import type {MapArea} from '@/hooks/useMowerMap';
import {demoMap} from '@/lib/demo/garden';
import de from '@/lib/i18n/de';
import {isPin, pinAt, sizesBody} from '@/lib/mowerBody';
import {createElement, Fragment} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {coversOf, lifeScene} from './gardenLife';
import {areaLook, drawThing, facing, fillOf, gardenThings, groundOf, inSquare, isThing, PIN_KEYS, pinSize, pinTapped, placeThing, placeThings} from './gardenLook';
import {PICTURE_KEYS, PICTURES} from './gardenPictures';

const area = (name: string, type = 'obstacle', id = 'a'): MapArea => ({id, properties: {name, type}, outline: []});

describe('areaLook', () => {
  it('goes by the name, the more particular names first', () => {
    expect(areaLook(area('Hauswand'))).toBe('wall');
    expect(areaLook(area('Gartenhaus'))).toBe('shed');
    expect(areaLook(area('Haus'))).toBe('house');
    expect(areaLook(area('Apfelbaum'))).toBe('fruitTree');
    expect(areaLook(area('Tanne'))).toBe('conifer');
    expect(areaLook(area('Baum'))).toBe('tree');
    expect(areaLook(area('Steingarten'))).toBe('rockGarden');
    expect(areaLook(area('Pool'))).toBe('pool');
    expect(areaLook(area('Planschbecken'))).toBe('roundPool');
    expect(areaLook(area('Gartentisch'))).toBe('table');
    expect(areaLook(area('Grill'))).toBe('grill');
    expect(areaLook(area('Sandpit'))).toBe('sandbox');
  });

  it('draws an obstacle without a known name as a bed, a way as gravel', () => {
    expect(areaLook(area('Dagmar'))).toBe('bed');
    expect(areaLook(area('', 'nav'))).toBe('gravel');
  });

  it('draws a way only as a ground, steps or a bridge', () => {
    expect(areaLook(area('Weg', 'nav'))).toBe('paving');
    // a sandbox is a thing, for a way the name gives sand
    expect(areaLook(area('Sandkasten', 'nav'))).toBe('sand');
    expect(areaLook(area('Treppe', 'nav'))).toBe('woodSteps');
    expect(areaLook(area('Holztreppe', 'nav'))).toBe('woodStairs');
    expect(areaLook(area('Steinstufen', 'nav'))).toBe('stoneSteps');
    expect(areaLook(area('Trittsteine', 'nav'))).toBe('steppingStones');
    expect(areaLook(area('Brücke', 'nav'))).toBe('bridge');
  });

  it('knows the plants and beds by their names', () => {
    const names: [string, string][] = [
      ['Schmetterlingsflieder', 'butterflyBush'],
      ['Flieder', 'floweringBush'],
      ['Hortensien', 'hydrangea'],
      ['Rhododendron', 'rhododendron'],
      ['Rosenbeet', 'roseBed'],
      ['Rosen', 'rose'],
      ['Rosenbogen', 'pergola'],
      ['Lavendel', 'lavender'],
      ['Buchskugel', 'boxwood'],
      ['Farn', 'fern'],
      ['Ziergras', 'grass'],
      ['Rasen', 'meadow'],
      ['Funkien', 'hosta'],
      ['Bambus', 'bamboo'],
      ['Fächerahorn', 'japaneseMaple'],
      ['Staudenbeet', 'perennialBed'],
      ['Tulpen', 'springBed'],
      ['Sommerblumen', 'summerBed'],
      ['Efeu', 'groundCover'],
      ['Kräutergarten', 'herbGarden'],
      ['Kräuterspirale', 'herbSpiral'],
      ['Gemüsebeet', 'vegetables'],
    ];
    for (const [name, look] of names) expect([name, areaLook(area(name))]).toEqual([name, look]);
  });

  it('knows a stump from a tree', () => {
    expect(areaLook(area('Baumstumpf'))).toBe('stump');
    expect(areaLook(area('Baumscheibe'))).toBe('tree');
  });

  it('takes the picture picked over the name, an unknown one not', () => {
    expect(areaLook(area('Baum', 'obstacle', 'x'), {x: 'pond'})).toBe('pond');
    expect(areaLook(area('Baum', 'obstacle', 'x'), {x: 'castle'})).toBe('tree');
  });
});

describe('groundOf', () => {
  it('puts grass or paving around a thing, a ground stays itself', () => {
    expect(groundOf('tree')).toBe('meadow');
    expect(groundOf('pool')).toBe('paving');
    expect(groundOf('gravel')).toBe('gravel');
  });
});

describe('placeThing', () => {
  const square = [
    {x: 0, y: 0},
    {x: 10, y: 0},
    {x: 10, y: 10},
    {x: 0, y: 10},
  ];
  it('puts a round thing into the biggest circle', () => {
    const p = placeThing('umbrella', square);
    expect(p.cx).toBeCloseTo(5, 0);
    expect(p.cy).toBeCloseTo(5, 0);
    expect(p.w).toBeGreaterThan(9);
    expect(p.w).toBeLessThanOrEqual(10);
  });

  it('lays a long thing along the long side, inside the area', () => {
    const strip = [
      {x: 0, y: 0},
      {x: 40, y: 0},
      {x: 40, y: 10},
      {x: 0, y: 10},
    ];
    const p = placeThing('table', strip);
    expect(Math.abs(p.deg) % 180).toBeCloseTo(0, 0);
    expect(p.w).toBeGreaterThan(p.h * 3);
    expect(p.w).toBeLessThanOrEqual(40);
    expect(p.h).toBeLessThanOrEqual(10);
  });

  it('turns it with the area', () => {
    const a = Math.PI / 6;
    const turned = [
      [0, 0],
      [40, 0],
      [40, 10],
      [0, 10],
    ].map(([x, y]) => ({x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a)}));
    expect(placeThing('car', turned).deg).toBeCloseTo(30, 0);
  });
});

describe('placeThings', () => {
  // 10 svg units a meter
  const m = 10;
  const rect = (w: number, h: number) => [
    {x: 0, y: 0},
    {x: w * m, y: 0},
    {x: w * m, y: h * m},
    {x: 0, y: h * m},
  ];
  const inside = (o: {x: number; y: number}[], x: number, y: number) => x >= o[0].x && x <= o[1].x && y >= o[0].y && y <= o[2].y;

  it('draws a parasol on a small foot as big as a parasol, over the edge', () => {
    const [p] = placeThings('umbrella', rect(1, 1), m, 'a');
    expect(p.w).toBeCloseTo(2.6 * m, 5);
    expect(p.over).toBe(true);
    expect(p.cx).toBeCloseTo(5, 0);
  });

  it('takes the size picked for the area', () => {
    expect(placeThings('umbrella', rect(1, 1), m, 'a', 3.4)[0].w).toBeCloseTo(34, 5);
  });

  it('keeps a lamp as small as a lamp in a big area', () => {
    const [p] = placeThings('lamp', rect(4, 4), m, 'a');
    expect(p.w).toBeCloseTo(0.7 * m, 5);
    expect(p.over).toBeFalsy();
  });

  it('fills a bigger bed with several bushes, each inside it', () => {
    const o = rect(4, 2.5);
    const places = placeThings('bush', o, m, 'a');
    expect(places.length).toBeGreaterThan(2);
    for (const p of places) {
      expect(inside(o, p.cx, p.cy)).toBe(true);
      expect(p.w).toBeLessThanOrEqual(2.2 * m + 1e-9);
    }
    // every one its own seed but the first, the area's
    expect(new Set(places.map((p) => p.seed)).size).toBe(places.length);
  });

  it('stands bushes whole inside their area, smaller where it is narrow', () => {
    const o = rect(4, 0.6);
    for (const p of placeThings('bush', o, m, 'a')) {
      expect(p.cy - p.w / 2).toBeGreaterThanOrEqual(-1e-9);
      expect(p.cy + p.w / 2).toBeLessThanOrEqual(0.6 * m + 1e-9);
    }
  });

  it('stands the shrubs of a mixed bed whole inside it and apart, the same every time', () => {
    const o = rect(8, 2);
    const shrubs = placeThings('bed', o, m, 'a').filter((p) => p.look);
    expect(shrubs.length).toBeGreaterThan(1);
    for (const p of shrubs) {
      expect(p.look).toBe('bush');
      for (const [c, w] of [[p.cx, 8 * m], [p.cy, 2 * m]]) {
        expect(c - p.w / 2).toBeGreaterThan(0);
        expect(c + p.w / 2).toBeLessThan(w);
      }
    }
    for (const [i, a] of shrubs.entries()) for (const b of shrubs.slice(i + 1)) expect(Math.hypot(a.cx - b.cx, a.cy - b.cy)).toBeGreaterThan((a.w + b.w) / 2);
    expect(placeThings('bed', o, m, 'a')).toEqual(placeThings('bed', o, m, 'a'));
  });

  it('puts a row of conifers into a long narrow strip', () => {
    expect(placeThings('conifer', rect(8, 0.8), m, 'a').length).toBeGreaterThan(5);
  });

  it('draws one tree over a small foot, several in a big area', () => {
    expect(placeThings('tree', rect(1.5, 1.5), m, 'a')).toHaveLength(1);
    expect(placeThings('tree', rect(14, 9), m, 'a').length).toBeGreaterThan(2);
  });

  it('keeps a car as long and wide as a car on a big drive', () => {
    const [p] = placeThings('car', rect(9, 6), m, 'a');
    expect(p.w).toBeCloseTo(5.2 * m, 5);
    expect(p.h).toBeCloseTo(2.3 * m, 5);
  });

  it('takes a size of its own, bigger than its area not cut to it', () => {
    const [lamp] = placeThings('lamp', rect(1, 1), m, 'a', 0.5);
    expect(lamp.w).toBeCloseTo(5, 5);
    expect(lamp.loose).toBeFalsy();
    const [house] = placeThings('house', rect(6, 4), m, 'a', 9);
    expect(house.w).toBeCloseTo(90, 5);
    expect(house.loose).toBe(true);
  });

  it('lies the way it is turned, along it', () => {
    const [bench] = placeThings('bench', rect(3, 3), m, 'a', undefined, 90);
    expect(bench.deg).toBeCloseTo(90, 5);
    expect(bench.w).toBeGreaterThanOrEqual(bench.h);
    expect(placeThings('table', rect(3, 2), m, 'a', undefined, 30)[0].deg).toBeCloseTo(30, 5);
  });

  it('spreads a bed over its whole area', () => {
    const o = [
      {x: 0, y: 0},
      {x: 40, y: 0},
      {x: 30, y: 20},
    ];
    expect(placeThings('perennialBed', o, m, 'a')).toEqual([{cx: 20, cy: 10, deg: 0, w: 40, h: 20}]);
  });

  it('leaves steps as long as their area, but no wider than steps', () => {
    const [p] = placeThings('woodSteps', rect(6, 3), m, 'a');
    expect(p.w).toBeGreaterThan(5 * m);
    expect(p.h).toBeCloseTo(2.2 * m, 5);
  });

  it('puts nothing on an outline with all its points on a line, nor on one under a centimeter deep', () => {
    const line = [0, 1, 2].map((i) => ({x: i * m, y: i * m}));
    expect(placeThings('house', line, m, 'a', 9)).toEqual([]);
    expect(placeThings('lamp', line, m, 'a')).toEqual([]);
    for (const look of ['raisedBed', 'house', 'kennel', 'lounge', 'perennialBed']) expect(placeThings(look, rect(4, 0.002), m, 'a')).toEqual([]);
  });
});

describe('drawThing', () => {
  it('draws nothing in a box without width or height, and works out m from the box without one above 0', () => {
    for (const look of PICTURE_KEYS.filter(isThing)) {
      expect(drawThing(look, {x: 0, y: 0, w: 40, h: 0})).toBeNull();
      expect(() => drawThing(look, {x: 0, y: 0, w: 40, h: 30}, 'p', {m: 0})).not.toThrow();
    }
  });

  it('plants a small bed as densely as a big one', () => {
    // the paths' parts in what's drawn: two leaves for each tulip
    const parts = (node: unknown): number => {
      if (Array.isArray(node)) return node.reduce((s: number, n) => s + parts(n), 0);
      const props = (node as {props?: {d?: unknown; children?: unknown}} | null)?.props;
      if (!props) return 0;
      return (typeof props.d === 'string' && props.d.includes('Q') ? props.d.split('M').length - 1 : 0) + parts(props.children);
    };
    // a swatch's 0.8 m of spring bed, its tulips about 12 cm apart
    const tulips = parts(drawThing('springBed', {x: 4, y: 4, w: 32, h: 32}, 'p', {m: 40})) / 2;
    expect(tulips).toBeGreaterThan((0.8 * 0.8) / (0.12 * 0.12 * 0.87));
  });
});

describe('gardenThings', () => {
  const fit = {minX: 0, minY: 0, m: 10, padX: 0, padY: 0};
  const square = (x: number, y: number, r: number) => [
    {x: x - r, y: y - r},
    {x: x + r, y: y - r},
    {x: x + r, y: y + r},
    {x: x - r, y: y + r},
  ];
  const tree: MapArea = {id: 't', properties: {type: 'obstacle', name: 'Baum'}, outline: square(5, 5, 1)};
  const lawn = (r: number): MapArea => ({id: 'l', properties: {type: 'mow'}, outline: square(5, 5, r)});

  it('hands out the same thing while only a lawn changes, a new one for another color', () => {
    const before = gardenThings([lawn(5), tree], undefined, null, fit).things.get('t');
    expect(gardenThings([lawn(6), tree], undefined, null, fit).things.get('t')).toBe(before);
    const red = gardenThings([lawn(6), tree], undefined, null, fit, {variants: {t: 'copper'}}).things.get('t');
    expect(red).not.toBe(before);
    expect(red?.variant).toBe('copper');
  });

  it('keeps the garden for the same mowing angle offset, works it out again for another', () => {
    const areas = [lawn(5), tree];
    const turned = gardenThings(areas, undefined, null, fit, {angleOffset: 0.5});
    expect(gardenThings(areas, undefined, null, fit, {angleOffset: 0.5})).toBe(turned);
    expect(gardenThings(areas, undefined, null, fit).angles).toEqual([turned.angles[0] - 0.5]);
    expect(gardenThings(areas, undefined, null, fit, {angleOffset: 1.2, angleAbsolute: true}).angles).toEqual([1.2]);
    expect(gardenThings(areas, undefined, null, fit).angles).toEqual([turned.angles[0] - 0.5]);
  });

  it('fills the area round a picture with the ground picked for it, a bed shows it between its plants', () => {
    const bed: MapArea = {id: 'b', properties: {type: 'obstacle', name: 'Beet'}, outline: square(5, 5, 1)};
    const g = gardenThings([lawn(5), tree, bed], undefined, null, fit, {grounds: {t: 'turf', b: 'soil'}});
    expect(fillOf(tree, g)).toBe('turf');
    expect(fillOf(bed, g)).toBe('soil');
    expect(g.things.get('b')?.bare).toBe(true);
    expect(g.things.get('t')?.bare).toBeUndefined();
    const auto = gardenThings([lawn(5), tree, bed], undefined, null, fit);
    expect(fillOf(tree, auto)).toBe(groundOf('tree'));
    expect(auto.things.get('b')?.bare).toBeUndefined();
  });

  it('draws decoration like an obstacle, by its name or the picture picked', () => {
    const decor: MapArea = {...tree, id: 'd', properties: {type: 'decor', name: 'Baum'}};
    const g = gardenThings([lawn(5), decor], {}, null, fit);
    expect(g.looks.get('d')).toBe('tree');
    expect(g.things.get('d')?.places).toEqual(gardenThings([lawn(5), {...tree, id: 'd'}], {}, null, fit).things.get('d')?.places);
    expect(gardenThings([lawn(5), decor], {d: 'rose'}, null, fit).looks.get('d')).toBe('rose');
  });

  it('leaves out a thing with no room in its area', () => {
    const flat: MapArea = {id: 'f', properties: {type: 'obstacle', name: 'Haus'}, outline: [0, 1, 2].map((i) => ({x: i, y: 1}))};
    const g = gardenThings([lawn(5), flat], undefined, null, fit);
    expect(g.looks.get('f')).toBe('house');
    expect(g.things.has('f')).toBe(false);
  });
});

describe('cantilever parasol', () => {
  const square = (x: number, y: number, r: number) => [
    {x: x - r, y: y - r},
    {x: x + r, y: y - r},
    {x: x + r, y: y + r},
    {x: x - r, y: y + r},
  ];
  const lawn: MapArea = {id: 'l', properties: {type: 'mow'}, outline: square(5, 5, 5)};
  const foot: MapArea = {id: 'f', properties: {type: 'obstacle', name: 'Ampelschirm'}, outline: square(5, 2, 0.3)};
  const table: MapArea = {id: 't', properties: {type: 'obstacle', name: 'Tisch'}, outline: square(7, 2, 0.8)};
  // the svg's y points down
  const at = (q: {x: number; y: number}) => ({x: q.x, y: -q.y});

  it('reaches over the table next to it, else into the lawn', () => {
    expect(areaLook(foot)).toBe('cantilever');
    expect(facing(foot, [lawn, foot, table], undefined, at)).toBeCloseTo(0, 5);
    expect(facing(foot, [lawn, foot], undefined, at)).toBeCloseTo(-90, 5);
  });

  it('is turned that way, the mower hidden under its canopy off to that side', () => {
    const [pl] = placeThings('cantilever', square(0, 0, 3), 10, 'f', undefined, 90);
    expect(pl.deg).toBe(90);
    const [cover] = coversOf([{i: 0, id: 'f', look: 'cantilever', m: 10, places: [pl]}]);
    expect(cover.cx).toBeCloseTo(0, 5);
    expect(cover.cy).toBeCloseTo(0.6 * pl.w, 5);
  });

  it('keeps its foot in its area, lying the way the area does, when the canopy turns', () => {
    // a square of 1 m turned 20°, the parasol turned to 90°
    const turned = (x: number, y: number) => ({x: x * Math.cos(0.349) - y * Math.sin(0.349), y: x * Math.sin(0.349) + y * Math.cos(0.349)});
    const [pl] = placeThings('cantilever', [turned(-5, -5), turned(5, -5), turned(5, 5), turned(-5, 5)], 10, 'f', undefined, 90);
    expect(pl.deg).toBe(90);
    expect(pl.foot!.deg).toBeCloseTo(20, 0);
    expect(pl.foot!.s).toBeGreaterThan(9.5);
    expect(pl.foot!.s).toBeLessThanOrEqual(10.01);
  });
});

describe('outdoor stairs', () => {
  const rect = (x0: number, y0: number, x1: number, y1: number) => [
    {x: x0, y: y0},
    {x: x1, y: y0},
    {x: x1, y: y1},
    {x: x0, y: y1},
  ];

  it('goes by its name before the steps in a garden', () => {
    expect(areaLook({id: 's', properties: {type: 'obstacle', name: 'Außentreppe'}, outline: []})).toBe('outdoorStairs');
    expect(areaLook({id: 's', properties: {type: 'obstacle', name: 'Treppe'}, outline: []})).toBe('woodSteps');
  });

  it('stands over the mower in its own shape, the mower hidden under all of it', () => {
    const [pl] = placeThings('outdoorStairs', rect(0, 0, 40, 24), 10, 's');
    expect(pl.over).toBe(true);
    expect(pl.w).toBeGreaterThan(pl.h * 1.4);
    const [cover] = coversOf([{i: 0, id: 's', look: 'outdoorStairs', m: 10, places: [pl]}]);
    expect(cover.pts).toHaveLength(4);
    const xs = cover.pts!.map((p) => p[0]);
    const ys = cover.pts!.map((p) => p[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(pl.w, 5);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(pl.h, 5);
    expect(cover.r).toBeCloseTo(pl.h / 2, 5);
  });

  it("doesn't put other stairs and steps over the mower", () => {
    for (const look of ['woodStairs', 'woodSteps', 'stoneSteps']) expect(placeThings(look, rect(0, 0, 40, 24), 10, 's').some((pl) => pl.over)).toBe(false);
  });
});

describe('pins', () => {
  const fit = {minX: 0, minY: 0, m: 10, padX: 0, padY: 0};
  const at = inSquare(fit);
  const pin = (id: string, x: number, y: number, name?: string): MapArea => ({id, properties: {type: 'decor', pin: true, name}, outline: pinSquare(x, y)});
  const square = (x: number, y: number, r: number) => [
    {x: x - r, y: y - r},
    {x: x + r, y: y - r},
    {x: x + r, y: y + r},
    {x: x - r, y: y + r},
  ];
  const lawn: MapArea = {id: 'l', properties: {type: 'mow'}, outline: square(10, 10, 10)};

  it('takes things with a size of their own, no bed, ground or way', () => {
    for (const k of PIN_KEYS) {
      const pic = PICTURES[k];
      expect([k, !!pic.thing, !!pic.size, !!pic.fill, !!pic.tile, !!pic.way]).toEqual([k, true, true, false, false, false]);
    }
    for (const k of ['gnome', 'lamp', 'pot', 'grill', 'statue', 'bench', 'umbrella', 'tree']) expect(PIN_KEYS).toContain(k);
    for (const k of ['bed', 'perennialBed', 'gravel', 'woodSteps', 'house', 'pond']) expect(PIN_KEYS).not.toContain(k);
  });

  it('is drawn a third of the way from its smallest to its biggest size', () => {
    const sizes = Object.fromEntries(['gnome', 'lamp', 'pot', 'grill', 'statue', 'furniture', 'umbrella', 'tree', 'bench'].map((k) => [k, pinSize(k)]));
    expect(sizes).toEqual({gnome: 0.4, lamp: 0.4, pot: 0.7, grill: 0.9, statue: 0.9, furniture: 2.2, umbrella: 3.1, tree: 5, bench: 1.5});
  });

  it('stands once round where it is, its usual size or the one picked, not cut to its square nor filled', () => {
    const gnome = pin('p', 3, 4);
    const g = gardenThings([lawn, gnome], {p: 'gnome'}, null, fit);
    const places = g.things.get('p')!.places;
    expect(places).toHaveLength(1);
    const mid = at(pinAt(gnome));
    expect(places[0]).toMatchObject({cx: mid.x, cy: mid.y, deg: 0, loose: true});
    expect(places[0].w).toBeCloseTo(0.4 * fit.m, 9);
    expect(places[0].h).toBeCloseTo(0.4 * fit.m, 9);
    expect(places[0].over).toBeUndefined();
    expect(fillOf(gnome, g)).toBeNull();
    expect(g.looks.has('p')).toBe(false);
    const big = gardenThings([lawn, gnome], {p: 'gnome'}, null, fit, {sizes: {p: 0.6}, grounds: {p: 'gravel'}});
    expect(big.things.get('p')!.places[0].w).toBeCloseTo(6, 9);
    expect(big.grounds.has('p')).toBe(false);
  });

  it('reaches over the mower as a crown, a parasol, stairs or the mower garage', () => {
    for (const look of ['tree', 'umbrella', 'mowerGarage', 'outdoorStairs']) {
      const [pl] = gardenThings([lawn, pin('p', 5, 5)], {p: look}, null, fit).things.get('p')!.places;
      expect([look, pl.over]).toEqual([look, true]);
    }
  });

  it('is one of several only once, a bush as big as picked', () => {
    const places = gardenThings([lawn, pin('p', 5, 5)], {p: 'bush'}, null, fit, {sizes: {p: 2}}).things.get('p')!.places;
    expect(places).toHaveLength(1);
    expect(places[0].w).toBeCloseTo(20, 9);
  });

  it('lies a long one as deep for its length as at its usual size, turned as picked', () => {
    const bench = (own: {sizes?: Record<string, number>; turns?: Record<string, number>}) =>
      gardenThings([lawn, pin('p', 5, 5)], {p: 'bench'}, null, fit, own).things.get('p')!.places[0];
    expect([bench({}).w, bench({}).h].map((v) => +v.toFixed(6))).toEqual([15, 9]);
    expect([bench({sizes: {p: 3}}).w, bench({sizes: {p: 3}}).h].map((v) => +v.toFixed(6))).toEqual([30, 18]);
    expect(bench({turns: {p: 40}}).deg).toBe(40);
  });

  it('draws nothing for a picture that needs an area, nor without one', () => {
    expect(gardenThings([lawn, pin('p', 5, 5, 'Beet')], {}, null, fit).things.has('p')).toBe(false);
    expect(gardenThings([lawn, pin('p', 5, 5)], {p: 'perennialBed'}, null, fit).things.has('p')).toBe(false);
    expect(gardenThings([lawn, pin('p', 5, 5)], {}, null, fit).things.has('p')).toBe(false);
  });

  it('goes by its name without a picture picked, every picture by its own name', () => {
    for (const k of PIN_KEYS) {
      for (const name of [PICTURES[k].label, de[PICTURES[k].label]]) expect([name, areaLook(pin('p', 0, 0, name))]).toEqual([name, k]);
    }
  });

  it('keeps every thing with the outline it is cut to', () => {
    const tree: MapArea = {id: 't', properties: {type: 'obstacle', name: 'Baum'}, outline: square(12, 12, 1)};
    const bed: MapArea = {id: 'b', properties: {type: 'obstacle', name: 'Staudenbeet'}, outline: square(5, 15, 1.5)};
    const g = gardenThings([lawn, tree, pin('p', 3, 3), bed], {p: 'lamp'}, null, fit);
    expect(g.clips).toHaveLength(3);
    const bedClip = bed.outline.map(at).map((q) => `${q.x},${q.y}`).join(' ');
    expect(g.clips[g.things.get('b')!.i]).toBe(bedClip);
  });

  it('turns a cantilever parasol towards seats standing as pins, and a cantilever area too', () => {
    const seats = pin('s', 7, 5);
    const parasol = pin('c', 4, 5);
    const looks = {s: 'furniture', c: 'cantilever'};
    // the svg's y points down: to the east is 0
    expect(gardenThings([lawn, parasol, seats], looks, null, fit).things.get('c')!.places[0].deg).toBeCloseTo(0, 5);
    expect(gardenThings([lawn, parasol, seats], looks, null, fit, {turns: {c: 120}}).things.get('c')!.places[0].deg).toBe(120);
    const foot: MapArea = {id: 'f', properties: {type: 'obstacle', name: 'Ampelschirm'}, outline: square(5, 2, 0.3)};
    // the table north of it
    expect(facing(foot, [lawn, foot, pin('s', 5, 4)], {s: 'table'}, (q) => ({x: q.x, y: -q.y}))).toBeCloseTo(-90, 5);
  });

  it('is hit by a tap round its middle, the nearest one first, a crown only in its middle', () => {
    const areas = [lawn, pin('g', 3, 3), pin('l', 3.6, 3), pin('t', 10, 10)];
    const g = gardenThings(areas, {g: 'gnome', l: 'lamp', t: 'tree'}, null, fit);
    const tap = (x: number, y: number, reach = 2) => pinTapped(areas, g.things, at, at({x, y}), reach)?.id ?? null;
    expect(tap(3.1, 3)).toBe('g');
    expect(tap(3.4, 3)).toBe('l');
    // the lawn round them takes the tap
    expect(tap(5, 5)).toBeNull();
    // 5 m of crown, a tap 2 m off its middle is on the lawn under it, one in reach picks it
    expect(tap(12, 10)).toBeNull();
    expect(tap(10.1, 10)).toBe('t');
    // a big picture within its own size, a little reach or not
    const pool = [lawn, pin('p', 5, 5)];
    const big = gardenThings(pool, {p: 'roundPool'}, null, fit, {sizes: {p: 3}});
    expect(pinTapped(pool, big.things, at, at({x: 6.2, y: 5}), 2)?.id).toBe('p');
    expect(pinTapped(pool, big.things, at, at({x: 6.8, y: 5}), 2)).toBeNull();
    // drawn as nothing it's only its middle
    expect(pinTapped(pool, null, at, at({x: 5.1, y: 5}), 2)?.id).toBe('p');
    expect(pinTapped(pool, null, at, at({x: 5.5, y: 5}), 2)).toBeNull();
    // areas aren't pins
    expect(pinTapped([lawn], g.things, at, at({x: 10, y: 10}), 2)).toBeNull();
  });

  it('stands in the demo garden by its name', () => {
    const pins = demoMap().areas.filter(isPin);
    expect(pins.map((a) => areaLook(a)).sort()).toEqual(['bench', 'gnome', 'lamp', 'lamp']);
    for (const a of pins) expect(a.outline).toEqual(pinSquare(pinAt(a).x, pinAt(a).y).map((q) => ({x: expect.closeTo(q.x, 9), y: expect.closeTo(q.y, 9)})));
  });
});

describe('lifeScene', () => {
  const lawn: MapArea = {id: 'l', properties: {name: 'Lawn', type: 'mow'}, outline: [{x: 0, y: 0}, {x: 10, y: 0}, {x: 10, y: 10}, {x: 0, y: 10}]};
  const fit = {minX: 0, minY: 0, m: 40, padX: 0, padY: 0};
  const cuts = (track: {x: number; y: number}[][]) => {
    const scene = lifeScene({areas: [lawn], garden: {growth: true}, fit, uid: 'u', track});
    return [...renderToStaticMarkup(createElement(Fragment, null, scene?.lawn)).matchAll(/<g><path[^>]*><\/path><path[^>]*><\/path><\/g>/g)].map((m) => m[0]);
  };

  it("cuts the live trail in a path pair each piece, a new position only changes the last piece's", () => {
    const done = [{x: 1, y: 1}, {x: 5, y: 1}, {x: 5, y: 2}, {x: 1, y: 2}];
    const before = cuts([done, [{x: 1, y: 2}, {x: 1, y: 3}]]);
    const after = cuts([done, [{x: 1, y: 2}, {x: 1, y: 3}, {x: 4, y: 3}]]);
    expect(before).toHaveLength(2);
    expect(after).toHaveLength(2);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  it('cuts as wide as the blade is, 18 cm where that is not known', () => {
    const width = (blade?: number) => {
      const scene = lifeScene({areas: [lawn], garden: {growth: true}, fit, uid: 'u', blade, track: [[{x: 1, y: 1}, {x: 5, y: 1}]]});
      return Number(renderToStaticMarkup(createElement(Fragment, null, scene?.lawn)).match(/stroke-width="([\d.]+)"/)?.[1]);
    };
    expect(width(0.4)).toBeCloseTo(0.4 * fit.m);
    expect(width()).toBeCloseTo(0.18 * fit.m);
  });
});

describe('the weather on the lawn', () => {
  const at = (x: number, y: number, s: number) => [{x, y}, {x: x + s, y}, {x: x + s, y: y + s}, {x, y: y + s}];
  const areas: MapArea[] = [
    {id: 'l', properties: {name: 'Lawn', type: 'mow'}, outline: at(0, 0, 10)},
    {id: 'off', properties: {name: 'Back', type: 'mow', active: false}, outline: at(12, 0, 5)},
    {id: 'w', properties: {name: 'Path', type: 'nav'}, outline: at(8, 4, 4)},
    {id: 't', properties: {name: 'Tree', type: 'obstacle'}, outline: at(2, 2, 3)},
  ];
  const fit = {minX: 0, minY: 0, m: 20, padX: 0, padY: 0};
  const [january, march] = [Date.UTC(2026, 0, 10, 11), Date.UTC(2026, 2, 10, 11)];
  const datum = {lat: 52.4, lon: 9.7};
  const clear = {code: 1, temp: 8, raining: false, snowing: false, snowDepth: 0};
  const scene = (o: object) => lifeScene({areas, garden: {season: true}, fit, uid: 'u', now: march, datum, weather: clear, ...o})!;
  const lying = (weather: object | null, o?: object) => scene({weather: weather && {...clear, ...weather}, ...o}).weather;

  it('is one at a time: snow, else rain, else frost', () => {
    expect(lying({})).toBeNull();
    expect(lying({raining: true, temp: -1})).toBe('wet');
    expect(lying({}, {rain: true})).toBe('wet');
    expect(lying({snowing: true, code: 73})).toBe('snow');
    // the home assistant card may only know the code
    expect(lying({snowing: undefined, snowDepth: undefined, code: 85, raining: true})).toBe('snow');
  });

  it('keeps the snow while it lies there, also with the rain sensor wet', () => {
    expect(lying({snowDepth: 0.01})).toBe('snow');
    expect(lying({snowDepth: 0.05}, {rain: true})).toBe('snow');
    expect(lying({snowDepth: 0.004})).toBeNull();
  });

  it('has frost from 0° down in any month, without the weather only at a cold time', () => {
    expect(lying({temp: -2})).toBe('frost');
    expect(lying({temp: 0})).toBe('frost');
    expect(lying({temp: 2}, {now: january})).toBeNull();
    expect(lying(null, {now: Date.UTC(2026, 0, 10, 22)})).toBe('frost');
    expect(lying(null)).toBeNull();
  });

  it('is only there with the season switched on', () => {
    expect(scene({garden: {sun: true}, weather: {...clear, snowing: true}})).toMatchObject({weather: null, weatherLayer: null});
  });

  it('lies on the grass, less on a lawn switched off, not on the ways', () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, scene({weather: {...clear, raining: true}}).defs));
    const mask = html.match(/<mask id="ugrass".*?<\/mask>/)![0];
    expect([...mask.matchAll(/<polygon [^>]*fill="(#\w+)"(?: fill-opacity="([\d.]+)")?/g)].map((m) => [m[1], m[2]])).toEqual([
      ['#fff', undefined],
      ['#fff', '0.45'],
      ['#000', undefined],
      ['#fff', undefined],
    ]);
  });

  it('is as faint round what stands on a lawn switched off, up to its real edge too', () => {
    const table: MapArea = {id: 'b', properties: {name: 'Table', type: 'obstacle'}, outline: at(13, 1, 3)};
    const body = sizesBody({width: 0.4, front: 0.4, rear: 0.15});
    const mask = (list: MapArea[]) => {
      const html = renderToStaticMarkup(createElement(Fragment, null, scene({areas: list, body, weather: {...clear, raining: true}}).defs));
      const shapes = html.match(/<mask id="ugrass".*?<\/mask>/)![0];
      return {fills: [...shapes.matchAll(/<polygon [^>]*fill="(#\w+)"/g)].map((m) => m[1]), edge: /<path [^>]*fill="#737373" clip-path="url\(#ufaded\)"/.test(shapes), clip: html.includes('<clipPath id="ufaded">')};
    };
    // biggest first: both lawns, the path, the tree and the table
    expect(mask([...areas, table])).toEqual({fills: ['#fff', '#fff', '#000', '#fff', '#737373'], edge: true, clip: true});
    // on a lawn that's on nothing is faint
    expect(mask([...areas, {...table, outline: at(5, 5, 3)}])).toMatchObject({edge: false, clip: false});
  });

  it('makes the crowns as dark as the garden under them', () => {
    const crowns = (now: number) => renderToStaticMarkup(createElement(Fragment, null, scene({garden: {sun: true}, now, mower: {x: 1, y: 1}}).canopies));
    expect(crowns(Date.UTC(2026, 2, 10, 22))).toMatch(/crownLight[^>]*color="#0d1636" opacity="0.45" mask="url\(#unight\)"/);
    expect(crowns(march)).not.toContain('crownLight');
  });
});
