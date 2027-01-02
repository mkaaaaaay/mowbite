import {beforeAll, describe, expect, it} from 'vitest';
import {controlsOf, shapeOf, thingOf} from './boards';
import {chain, moved, placeBy, turnBy, turnedOver, turnedX, turnedY, turnedZ, type Vec3} from './matrix';
import type {LoadedModels} from './models';
import {ownBoards, type BoardName} from './mower';
import {MOWERS} from './mowers';
import {GREEN} from './play';
import {playAntenna} from './playAntenna';
import {playBoard, playHardware, type BoardShown} from './playBoard';
import {playBody, type BodyShown} from './playBody';
import {playDisc} from './playDisc';
import {playPlatform} from './playPlatform';
import {playWheelSet} from './playWheelSet';
import {playCorrection, playFix} from './playSky';
import {glider, REST, since, swung, type Shot, type StageMower} from './stage';
import {frameOf} from './shows';
import {anyDisc, bodyOfLight, discOf, faced, heightsOf, wheelOf} from './stageShapes';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';

const reach = (corners: {at: readonly number[]}[]) => Math.max(...corners.map(({at}) => Math.hypot(at[0], at[1])));

describe('what goes over to a new value', () => {
  it('begins and ends softly', () => {
    expect([swung(1, 3, 0), swung(1, 3, 2), swung(1, 3, 9)]).toEqual([0, 0.5, 1]);
  });
  it('is there at once the first time and in a calm picture', () => {
    const g = glider();
    expect(g.to([3], {dt: 0.1, calm: false})).toEqual([3]);
    expect(g.to([5], {dt: 0.1, calm: true})).toEqual([5]);
  });
  it('goes on from where it is when the value changes on the way', () => {
    const g = glider();
    g.to([0], {dt: 0.1, calm: false});
    for (let i = 0; i < 5; i++) g.to([1], {dt: 0.1, calm: false});
    const [half] = g.to([1], {dt: 0, calm: false});
    expect(half).toBeCloseTo(0.5);
    const [turned] = g.to([0], {dt: 0.01, calm: false});
    expect(turned).toBeCloseTo(half, 2);
  });
  it('knows for how long something is as it is', () => {
    const change = since();
    expect(change('a', 0.1)).toBe(Infinity);
    expect(change('b', 0.1)).toBe(0);
    expect(change('b', 0.1)).toBeCloseTo(0.1);
  });
});

describe('what stands on the stage', () => {
  it.each([0.24, 0.281])('has the blade disc %s m across, its hub as it is', async (across) => {
    const {parts} = await loaded('tron', 'large');
    const disc = discOf(parts.blade, MOWERS.tron.discs!, across);
    expect(disc).toHaveLength(parts.blade.order.length);
    expect(reach(disc) * 2).toBeCloseTo(across, 3);
  });
  it('has the small one in a shape of its own, its three blades as far out as it cuts', async () => {
    const {parts} = await loaded('tron', 'large');
    expect(parts.blade.materials.map((m) => m.name)).toEqual(expect.arrayContaining(['pan', 'blade']));
    const disc = discOf(parts.blade, MOWERS.tron.discs!, 0.22);
    expect(disc).not.toHaveLength(parts.blade.order.length);
    // (the corners of a blade are a little further out than the middle of its tip)
    expect(reach(disc)).toBeGreaterThan(0.1095);
    expect(reach(disc)).toBeLessThan(0.1105);
    const tips = disc.filter(({at: [x, y]}) => Math.hypot(x, y) > 0.108).map(({at: [x, y]}) => Math.round(Math.atan2(y, x) / (Math.PI / 9)));
    expect(new Set(tips).size).toBeGreaterThanOrEqual(3);
    expect(Math.max(...disc.map(({at}) => Math.abs(at[2])))).toBeLessThan(0.008);
  });
  it('has a disc and a body to be made as big as typed', () => {
    expect(reach(anyDisc())).toBeCloseTo(0.5, 2);
    const body = bodyOfLight();
    const [x, y] = [0, 1].map((i) => body.map(({at}) => at[i]));
    expect([Math.min(...x), Math.max(...x)].map((v) => Math.round(v * 20) / 20)).toEqual([0, 1]);
    expect(Math.max(...y)).toBeCloseTo(-Math.min(...y), 5);
    expect(Math.max(...y)).toBeGreaterThan(0.48);
  });
  it('has every triangle turned to where its normals point', () => {
    const corners = faced([...bodyOfLight(), ...wheelOf(0.1, 0.055)]);
    for (let i = 0; i < corners.length; i += 3) {
      const [a, b, c] = [corners[i], corners[i + 1], corners[i + 2]];
      const [u, v] = [b, c].map((p) => p.at.map((n, k) => n - a.at[k]));
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      expect(n[0] * a.normal[0] + n[1] * a.normal[1] + n[2] * a.normal[2]).toBeGreaterThan(-1e-6);
    }
  });
});

describe("the Tron's own boards", () => {
  const boards = ownBoards(MOWERS.tron)!;
  const at = (name: BoardName): Vec3[] => shapeOf(boards, name).map((c) => placeBy(thingOf(boards, name).model, c.at));
  const long = (all: Vec3[], axis: number) => Math.max(...all.map((p) => p[axis])) - Math.min(...all.map((p) => p[axis]));

  it.each(['main', 'drive', 'cutter', 'rtk', 'gnss'] as const)('%s is under its hull, as big as it is', async (name) => {
    const {parts} = await loaded('tron');
    const {nose, tail, side} = frameOf({parts} as LoadedModels);
    const high = heightsOf(parts.body);
    const all = at(name);
    for (const [x, y, z] of all) {
      expect(x < nose && x > tail && Math.abs(y) < side).toBe(true);
      expect(z).toBeGreaterThan(0.05);
      expect(z).toBeLessThan(high(x, y) + 0.01);
    }
    const {size, stands} = boards[name];
    // (its plugs stand out over its edges)
    expect(Math.abs(long(all, 1) - size[0])).toBeLessThan(0.025);
    expect(Math.abs(long(all, stands ? 2 : 0) - size[1])).toBeLessThan(0.02);
    expect(long(all, stands ? 0 : 2)).toBeLessThan(0.025);
  });
  it('has the receiver on the board beside its antenna', () => {
    const [x, y, z] = boards.receiver;
    expect(Math.min(...at('rtk').map((p) => Math.hypot(p[0] - x, p[1] - y, p[2] - z)))).toBeLessThan(0.012);
  });
  it('the others have one for all of it', () => {
    const {own, main, drive, cutter} = controlsOf(MOWERS.nx);
    expect([own, drive === main, cutter === main]).toEqual([false, true, true]);
  });
});

describe('the stage of the blade disc', () => {
  let models: LoadedModels;
  beforeAll(async () => {
    models = await loaded('tron', 'large');
  });
  const discs = [
    {id: 'small', value: 0.22},
    {id: 'large', value: 0.281},
  ];
  const at = (shot: Shot, id: string) => shot.picture.things.find((t) => t.mesh === id)!.model.slice(12, 15);

  it('shows the underside and brings up the one picked, green once it is saved', () => {
    const go = played(playDisc({mower: MOWERS.tron, models}, {discs, picked: null}));
    const none = go({discs, picked: null}, 4);
    expect(none.picture.mower!.raised).toBeCloseTo(1);
    const small = go({discs, picked: 'small'}, 2);
    expect(at(small, 'small')[2]).toBeGreaterThan(at(small, 'large')[2] + 0.1);
    const large = go({discs, picked: 'large'}, 2);
    expect(at(large, 'large')[2]).toBeGreaterThan(at(large, 'small')[2] + 0.1);
    expect(isGreen(large)).toBe(false);
    const saved = go({discs, picked: 'large'}, 3, true);
    expect(isGreen(saved)).toBe(true);
    expect(saved.picture.mower!.raised).toBeCloseTo(0);
    expect(saved.view.pitch).toBeCloseTo(REST.pitch);
  });
  it('is where it ends at once on a device with less motion', () => {
    const shot = played(playDisc({mower: MOWERS.tron, models}, {discs, picked: 'small'}), true)({discs, picked: 'small'}, 0.05);
    expect(shot.picture.mower!.raised).toBe(1);
    expect(shot.picture.pulses).toEqual([]);
    expect(at(shot, 'small')[2]).toBeGreaterThan(at(shot, 'large')[2] + 0.1);
  });
});

describe('turned over from one way to another', () => {
  const ends = [chain(turnedZ(0.4), turnedY(-0.3)), chain(moved(1, 2, 3), turnedX(Math.PI), turnedY(0.3)), turnedZ(Math.PI), chain(turnedZ(-2.9), turnedY(3))];
  const ways: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  it('is like the one at first and like the other at last, and stays in place', () => {
    for (const from of ends)
      for (const to of ends)
        for (const [way, like] of [[0, from], [1, to]] as const)
          for (const v of ways) {
            const turned = turnedOver(from, to, way);
            expect([...turnBy(turned, v), ...placeBy(turned, [0, 0, 0])]).toEqual([...turnBy(like, v), 0, 0, 0].map((n) => expect.closeTo(n, 4)));
          }
  });
  it('is halfway round on the short way', () => {
    expect(turnBy(turnedOver(turnedZ(-0.2), turnedZ(1), 0.5), [1, 0, 0])).toEqual([Math.cos(0.4), Math.sin(0.4), 0].map((n) => expect.closeTo(n, 4)));
  });
});

describe('the stage of the wheels', () => {
  let models: LoadedModels;
  beforeAll(async () => {
    models = await loaded('tron2', 'large');
  });
  const play = () => playWheelSet({mower: MOWERS.tron2, models});
  const at = (shot: Shot, mesh: string) => [...shot.picture.things.find((t) => t.mesh === mesh)!.model.slice(12, 15)];
  const axle = ({picture}: Shot, name: 'left' | 'frontRight') => placeBy(picture.mower!.hold, [...models.parts[name].place.slice(12, 15)] as unknown as Vec3).map((v) => expect.closeTo(v, 2));
  const meshes = ({picture}: Shot) => new Set(picture.things.map((t) => t.mesh.split(' ')[0]));

  it('has both sets on the floor first, and the mower up without any', () => {
    const on = play();
    const none = played(on)({picked: null}, 4);
    expect(on.without).toEqual(expect.arrayContaining(['left', 'right', 'frontLeft', 'frontRight', 'roller', 'roller2']));
    expect(none.picture.mower!.raised).toBeCloseTo(1);
    // the old ones are on the left
    expect([at(none, 'old left')[1] < 0, at(none, 'new left')[1] > 0]).toEqual([true, true]);
    for (const id of ['old', 'new']) expect(at(none, `${id} left`)[2]).toBeCloseTo(0.1125);
    expect(none.inks.length).toBeGreaterThan(0);
  });
  it('brings the picked ones to the axles and back again for the others, green once it is saved', () => {
    const go = played(play());
    go({picked: null}, 4);
    const first = go({picked: 'new'}, 2);
    expect([at(first, 'new left'), at(first, 'new frontRight')]).toEqual([axle(first, 'left'), axle(first, 'frontRight')]);
    expect(at(first, 'old left')[2]).toBeCloseTo(0.1125);
    const other = go({picked: 'old'}, 2);
    expect(at(other, 'old left')).toEqual(axle(other, 'left'));
    expect(at(other, 'new left')[2]).toBeCloseTo(0.1125);
    expect([isGreen(other), meshes(other)]).toEqual([false, new Set(['old', 'new'])]);
    const saved = go({picked: 'old'}, 3, true);
    expect([isGreen(saved), meshes(saved)]).toEqual([true, new Set(['old'])]);
    expect(saved.picture.mower!.raised).toBeCloseTo(0);
    expect(saved.view.pitch).toBeCloseTo(REST.pitch);
  });
  it('has the ones on already on their axles from the first picture on', () => {
    const shot = played(play())({picked: 'new'}, 0.05);
    expect(at(shot, 'new left')).toEqual(axle(shot, 'left'));
  });
  it('is where it ends at once on a device with less motion', () => {
    const shot = played(play(), true)({picked: 'old'}, 0.05);
    expect([shot.picture.mower!.raised, shot.picture.pulses]).toEqual([1, []]);
    expect(at(shot, 'old frontRight')).toEqual(axle(shot, 'frontRight'));
  });
});

describe('the stage of the antenna', () => {
  it('has it where typed, measured, a 0 without a number', async () => {
    const models = await loaded('nx');
    const go = played(playAntenna({mower: MOWERS.nx, models}));
    expect(go({x: 0, y: 0}, 5).words).toEqual(['front']);
    const shot = go({x: -0.12, y: 0.04}, 2);
    const [x, y, z] = shot.picture.things[0].model.slice(12, 15);
    expect([x, y]).toEqual([expect.closeTo(-0.12), expect.closeTo(0.04)]);
    expect(z).toBeGreaterThan(0.1);
    expect(shot.words).toHaveLength(3);
    expect(shot.words.slice(1).map((w) => parseFloat(w))).toEqual([12, 4]);
    expect(isGreen(go({x: -0.12, y: 0.04}, 1, true))).toBe(true);
  });
});

describe('the stage of the dimensions', () => {
  const none: BodyShown['sizes'] = {robot_width: null, robot_front: null, robot_rear: null, mower_width: null, blade_ahead: null, blade_offset: null};
  const wide = (shot: Shot) => shot.picture.things.find((t) => t.mesh === 'body')!.model[5];

  it('measures the size of the field, an example without a number', () => {
    const go = played(playBody(null));
    expect(go({model: null, sizes: none, examples: {}, field: 'robot_width'}, 3).words).toEqual([]);
    const typed = go({model: null, sizes: {...none, robot_width: 0.52}, examples: {}, field: 'robot_width'}, 3);
    expect(typed.words.map((w) => parseFloat(w))).toEqual([52]);
    expect(wide(typed)).toBeCloseTo(0.52);
  });
  it('has the number of how far ahead the blade is clear of its disc', () => {
    const go = played(playBody(null));
    for (const [cut, beside] of [[0.18, 0.14], [0.281, 0.1905]]) {
      const {words, spots} = go({model: null, sizes: {...none, blade_ahead: 0.23, mower_width: cut}, examples: {}, field: 'blade_ahead'}, 3);
      expect([words.map((w) => parseFloat(w)), spots[0][1]]).toEqual([[23], expect.closeTo(beside)]);
    }
  });
  it('stays with the last valid one while there is none', () => {
    const go = played(playBody(null));
    go({model: null, sizes: {...none, robot_width: 0.52}, examples: {robot_width: 0.4}, field: 'robot_width'}, 3);
    expect(wide(go({model: null, sizes: none, examples: {robot_width: 0.4}, field: 'robot_width'}, 2))).toBeCloseTo(0.52);
  });
});

describe('the stages of the device', () => {
  let [tron, nx]: StageMower[] = [];
  beforeAll(async () => {
    [tron, nx] = [{mower: MOWERS.tron, models: await loaded('tron')}, {mower: MOWERS.nx, models: await loaded('nx')}];
  });
  const names = (shot: Shot) => shot.picture.things.map((t) => t.mesh);

  it('builds up the mower picked, and has it gone before another one comes', () => {
    const play = playPlatform(tron, 'tron');
    const go = played(play);
    expect(go({picked: 'tron'}, 0.3).picture.mower!.built).toBeDefined();
    expect(go({picked: 'tron'}, 2).picture.mower!.built).toBeUndefined();
    expect(play.gone!()).toBe(false);
    expect(go({picked: 'nx'}, 1).picture.mower).toBeNull();
    expect(play.gone!()).toBe(true);
    expect(played(playPlatform(null, null))({picked: null}, 1).picture.mower).toBeNull();
  });
  it('has the mower dark until its hardware is on, looked into while it restarts', () => {
    const go = played(playHardware(tron));
    const off = go({runs: false, on: false}, 2);
    expect(off.picture).toMatchObject({mower: {lit: 0, glass: undefined}, things: []});
    expect(off.inks).toEqual([]);
    const starts = go({runs: true, on: false}, 2);
    expect(starts.picture.mower).toMatchObject({lit: 0, open: true, glass: expect.anything()});
    expect(names(starts).slice(0, 4)).toEqual(['main', 'drive', 'cutter', 'battery']);
    expect(names(played(playHardware(nx))({runs: true, on: false}, 2)).slice(0, 2)).toEqual(['board', 'battery']);
    expect(starts.picture.light).toBeGreaterThan(off.picture.light!);
    expect(starts.inks.length).toBeGreaterThan(0);
    expect(starts.inks).not.toContain(GREEN);
    expect(isGreen(starts)).toBe(false);
    const on = go({runs: false, on: true}, 3, true);
    expect(on.picture).toMatchObject({mower: {lit: 1, glass: undefined}, light: 1, things: []});
    expect([isGreen(on), on.inks]).toEqual([true, []]);
  });

  const good = (...parts: string[]) => Object.fromEntries(['board', 'battery', 'motors', 'inputs'].map((p) => [p, parts.includes(p)])) as BoardShown['good'];
  const glowOf = (shot: Shot, mesh: string) => shot.picture.things.find((t) => t.mesh === mesh)!.glow!;
  it('has each part of the board green with its own value only', () => {
    const go = played(playBoard(tron));
    expect(go({runs: false, failed: false, good: good()}, 1).picture.things).toEqual([]);
    const asks = go({runs: true, failed: false, good: good()}, 3);
    expect(asks.inks).not.toContain(GREEN);
    const some = go({runs: true, failed: false, good: good('battery')}, 2);
    expect(some.inks).toContain(GREEN);
    const greens = (shot: Shot, ...meshes: string[]) => meshes.map((mesh) => glowOf(shot, mesh)[1] > glowOf(shot, mesh)[2]);
    expect(greens(some, 'battery', 'motor', 'main', 'drive', 'cutter')).toEqual([true, false, false, false, false]);
    expect(isGreen(some)).toBe(false);
    // the boards of the drives and of the blade with their motors
    expect(greens(go({runs: true, failed: false, good: good('motors')}, 2), 'battery', 'motor', 'main', 'drive', 'cutter')).toEqual([false, true, false, true, true]);
  });
  it('stays open and never green after the board failed', () => {
    const go = played(playBoard(tron));
    go({runs: true, failed: false, good: good()}, 2);
    const failed = go({runs: false, failed: true, good: good('battery')}, 5);
    expect(failed.picture.mower!.glass).toBeDefined();
    expect(glowOf(failed, 'main')[1]).toBeLessThan(glowOf(failed, 'main')[2]);
    expect(isGreen(failed)).toBe(false);
  });
  it('closes again once the board passed', () => {
    const go = played(playBoard(tron));
    go({runs: true, failed: false, good: good()}, 2);
    const all = {runs: false, failed: false, good: good('board', 'battery', 'motors', 'inputs')};
    expect(go(all, 1, true).picture.mower!.glass).toBeDefined();
    const closed = go(all, 2, true);
    expect(closed.picture.mower!.glass).toBeUndefined();
    expect(isGreen(closed)).toBe(true);
  });
  it('keeps the green parts in view on a device with less motion, closed where it had passed before', () => {
    const all = {runs: false, failed: false, good: good('board', 'battery', 'motors', 'inputs')};
    const go = played(playBoard(tron), true);
    go({runs: true, failed: false, good: good()}, 1);
    const passed = go(all, 0.05, true);
    expect(passed.picture.mower!.glass).toBeDefined();
    expect(glowOf(passed, 'main')[1]).toBeGreaterThan(glowOf(passed, 'main')[2]);
    const before = playBoard(tron).shoot(all, {time: 1, stood: 1, saved: Infinity, dt: 0.05, calm: true});
    expect(before.picture.mower!.glass).toBeUndefined();
  });
  it('is where it ends at once on a device with less motion', () => {
    const shot = played(playBoard(tron), true)({runs: false, failed: true, good: good('motors')}, 0.05);
    expect(shot.picture.pulses).toEqual([]);
    expect(names(shot)).toContain('motor');
    expect(shot.inks).toContain(GREEN);
    expect(played(playPlatform(tron, 'tron'), true)({picked: 'tron'}, 0.05).picture.mower).toMatchObject({raised: 0, built: undefined});
  });

  it('has the mast only for a station of its own', () => {
    const go = played(playCorrection(tron));
    expect(go({source: null, flows: false}, 1).inks).toEqual([]);
    const net = go({source: 'ntrip', flows: false}, 2);
    expect(names(net)).not.toContain('mast');
    const quiet = net.inks.length;
    expect(go({source: 'ntrip', flows: true}, 2).inks.length).toBeGreaterThan(quiet);
    expect(names(go({source: 'radio', flows: true}, 2))).toContain('mast');
  });
  it('draws the circle on the floor as wide as the mower reports it, with gaps where it is wider than the picture, none without', () => {
    const go = played(playFix(tron));
    const none = go({runs: true, accuracy: null}, 3);
    expect(none.wide).toBe(0);
    expect(go({runs: true, accuracy: 0.353}, 0.2).wide).toBeCloseTo(0.353, 2);
    const some = go({runs: true, accuracy: 0.353}, 2);
    expect(some.wide).toBeCloseTo(0.353, 2);
    expect([some.inks.includes(GREEN), isGreen(some)]).toEqual([false, false]);
    const far = go({runs: true, accuracy: 4}, 2);
    expect(far.wide).toBeCloseTo(1.15, 2);
    expect(far.inks.length).toBeGreaterThan(some.inks.length + 10);
    // further away for it, the stage's own ring dimmed
    expect(far.view.distance).toBeGreaterThan(some.view.distance * 1.2);
    expect(some.picture.ring[1]).toBeLessThan(none.picture.ring[1] * 0.6);
    const there = go({runs: false, accuracy: 0.02}, 3, true);
    expect([there.inks, isGreen(there)]).toEqual([[], true]);
  });
  it.each(['nx', 'classic', 'sa650'] as const)('puts the antenna on the %s, whose model has none', async (key) => {
    const on = {mower: MOWERS[key], models: await loaded(key)};
    const [x, , z] = played(playFix(on))({runs: false, accuracy: null}, 1).picture.things.find((t) => t.mesh === 'antenna')!.model.slice(12, 15);
    expect(x).toBeCloseTo(MOWERS[key].place.antenna[0]);
    expect(z).toBeGreaterThan(0.1);
  });
  it('looks into the Tron for its antenna from where the corrections come until its position passed', () => {
    const corrections = played(playCorrection(tron));
    expect(corrections({source: null, flows: false}, 1).picture).toMatchObject({mower: {glass: undefined}, things: []});
    const picked = corrections({source: 'ntrip', flows: true}, 2);
    expect(picked.picture.mower!.glass).toBeDefined();
    expect(names(picked)).toEqual(['gnss', 'rtk', 'blade']);
    const go = played(playFix(tron));
    expect(names(go({runs: true, accuracy: null}, 0.05))).toEqual(['gnss', 'rtk', 'blade']);
    expect(go({runs: false, accuracy: 0.02}, 2, true).picture).toMatchObject({mower: {glass: undefined}, things: []});
  });
  it('leaves the hull of the others closed for it', () => {
    for (const shot of [played(playCorrection(nx))({source: 'ntrip', flows: true}, 2), played(playFix(nx))({runs: true, accuracy: null}, 1)]) expect(shot.picture.mower!.glass).toBeUndefined();
  });
  it.each(['punisher', 'tango', 'mowit', 'mowit2'] as const)('puts none on the %s', async (key) => {
    const on = {mower: MOWERS[key], models: await loaded(key)};
    expect(names(played(playFix(on))({runs: false, accuracy: null}, 1))).toEqual([]);
  });
});
