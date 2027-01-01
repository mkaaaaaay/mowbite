import {describe, expect, it} from 'vitest';
import type {Pose} from '../poseEaser';
import type {LoadedModels} from './models';
import {createMotion, dockFrom, riseOn, rolled, swung, wheelsOf, type Live} from './motion';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {surroundings} from './surroundings';
import {loaded} from './testModels';

const at = (x: number, y: number, heading: number): Pose => ({x, y, heading});

const models = Object.fromEntries(await Promise.all((Object.keys(MOWERS) as MowerKey[]).map(async (key) => [key, await loaded(key)]))) as Record<MowerKey, LoadedModels>;
const wheels = wheelsOf(MOWERS.tron, models.tron);

describe('how far the wheels roll', () => {
  it('straight on all by the same, back the other way round', () => {
    const f = rolled(at(1, 1, Math.PI / 2), at(1, 1.05, Math.PI / 2), wheels)!;
    expect(f.left).toBeCloseTo(0.05);
    expect(f.right).toBeCloseTo(0.05);
    expect(f.frontLeft).toBeCloseTo(f.frontRight);
    expect(rolled(at(0, 0, 0), at(-0.05, 0, 0), wheels)!.left).toBeCloseTo(-0.05);
  });

  it('on the spot against each other, also past half a turn', () => {
    const f = rolled(at(0, 0, 3.1), at(0, 0, -3.1), wheels)!;
    expect(f.turn).toBeCloseTo(2 * Math.PI - 6.2);
    expect(f.right).toBeCloseTo(-f.left);
    expect(f.right).toBeGreaterThan(0);
  });

  it('not at all with a jump', () => {
    expect(rolled(at(0, 0, 0), at(1, 0, 0), wheels)).toBeNull();
    expect(rolled(at(0, 0, 0), at(0, 0, 1), wheels)).toBeNull();
  });
});

it('sees the station where it is, standing the way the mower backs into it', () => {
  // in it: against the station's heading
  const inDock = dockFrom(at(2, 3, 1 - Math.PI), at(2, 3, 1), true);
  expect(inDock.x).toBeCloseTo(0);
  expect(inDock.y).toBeCloseTo(0);
  expect(inDock.turn).toBeCloseTo(0);
  // half a metre out in front of it, the station is behind the mower
  const out = dockFrom(at(0.5, 0, 0), at(0, 0, Math.PI), true);
  expect(out.x).toBeCloseTo(-0.5);
  expect(out.turn).toBeCloseTo(0);
  // one that drives in stands with its heading, the station is ahead of it
  const ahead = dockFrom(at(-0.5, 0, 0), at(0, 0, 0));
  expect([ahead.x, ahead.turn]).toEqual([0.5, 0]);
});

const live = (more: Partial<Live> = {}): Live => ({
  data: true,
  pose: at(0, 0, 0),
  speed: 0,
  dock: null,
  docked: false,
  tilt: null,
  wheels: null,
  rpm: 0,
  lifted: false,
  glow: null,
  led: null,
  charge: 0.5,
  tints: null,
  track: true,
  logo: true,
  mown: null,
  light: null,
  weather: null,
  ...more,
});
// drives for so many seconds, 50 pictures each
function drive(calm: boolean, seconds: number, make: (t: number) => Partial<Live>, mower: MowerKey = 'tron') {
  const m = createMotion(calm, MOWERS[mower], models[mower]);
  let scene = m.step(0, live(make(0)));
  for (let i = 1; i <= seconds * 50; i++) scene = m.step(i * 20, live(make(i / 50)));
  return {m, scene};
}

describe('the picture', () => {
  it('keeps the lawn cut in the picture until it has faded', () => {
    const band = new Float32Array(18);
    expect(drive(false, 1, () => ({})).scene.mown).toBeNull();
    expect(drive(false, 1, () => ({mown: band})).scene.mown).toEqual({band, shown: 1});
    const fading = drive(false, 1.2, (t) => ({mown: t < 1 ? band : null})).scene.mown!;
    expect(fading.band).toBe(band);
    expect(fading.shown).toBeLessThan(0.7);
    expect(drive(false, 4, (t) => ({mown: t < 1 ? band : null})).scene.mown).toBeNull();
  });

  it('shows the speed it is told, back with a minus, also with poses coming in fits', () => {
    const {m} = drive(false, 2, (t) => ({speed: 0.4, pose: at(0.4 * t, 0, 0)}));
    expect(m.speed()).toBeCloseTo(0.4, 2);
    m.step(2600, live({speed: 0.4, pose: at(1.2, 0, 0)}));
    expect(m.speed()).toBeCloseTo(0.4, 2);
    expect(drive(false, 2, (t) => ({speed: 0.2, pose: at(-0.2 * t, 0, 0)})).m.speed()).toBeCloseTo(-0.2, 2);
    expect(drive(false, 2, (t) => ({data: t < 1, speed: 0.4, pose: at(0.4 * t, 0, 0)})).m.speed()).toBeCloseTo(0, 1);
  });

  it('drives with its wheels turning and its way ahead, and stands once no more comes', () => {
    const {m, scene} = drive(false, 2, (t) => ({speed: 0.4, pose: at(0.4 * t, 0, 0)}));
    expect(m.speed()).toBeCloseTo(0.4, 2);
    expect(scene.wheels.left).not.toBe(0);
    expect(scene.track).toMatchObject({back: false});
    let still = scene;
    for (let i = 0; i < 200; i++) still = m.step(2000 + i * 20, live({pose: at(0.8, 0, 0)}));
    expect(m.speed()).toBeCloseTo(0, 3);
    expect(still.track).toBeNull();
    const rest = m.step(6100, live({pose: at(0.8, 0, 0)}));
    expect(rest.wheels).toEqual(still.wheels);
  });

  it('bends its way like the one it takes, back it lies behind', () => {
    // a circle to the left, 2 m wide
    const {scene} = drive(false, 3, (t) => ({pose: at(Math.sin(0.3 * t), 1 - Math.cos(0.3 * t), 0.3 * t)}));
    expect(scene.track!.bend).toBeCloseTo(1, 1);
    expect(drive(false, 2, (t) => ({pose: at(-0.2 * t, 0, 0)})).scene.track!.back).toBe(true);
  });

  it('is gray and still without data', () => {
    const {scene} = drive(false, 2, (t) => ({data: false, pose: at(0.4 * t, 0, 0), rpm: 3000, glow: {why: 'stop', parts: ['stop']}}));
    expect(scene).toMatchObject({gray: true, track: null, blur: 0, glow: {lit: {}, dim: 1}});
    expect(scene.wheels.left).toBe(0);
  });

  it('has the wind die down without data and come back with it', () => {
    const {m} = drive(false, 2, () => ({}));
    const went = (from: number, data: boolean) => {
      const was = m.air();
      for (let i = 1; i <= 50; i++) m.step(from + i * 20, live({data}));
      return m.air() - was;
    };
    expect(went(2000, true)).toBeCloseTo(1, 1);
    const dying = went(3000, false);
    expect(dying).toBeGreaterThan(0.2);
    expect(dying).toBeLessThan(0.6);
    for (let i = 0; i < 4; i++) went(4000 + i * 1000, false);
    expect(went(8000, false)).toBeLessThan(0.001);
    went(9000, true);
    expect(went(10000, true)).toBeGreaterThan(0.9);
  });

  it('stays as it was seen last once the data stops', () => {
    const {m, scene} = drive(false, 4, () => ({docked: true, lifted: true, tilt: {pitch: 0.1, roll: 0.05}, pose: at(0, 0, 0), dock: at(0, 0, Math.PI)}));
    let after = scene;
    for (let i = 1; i <= 100; i++) after = m.step(4000 + i * 20, live({data: false, docked: true, lifted: true, pose: at(0, 0, 0), dock: at(0, 0, Math.PI)}));
    expect(after.dock).not.toBeNull();
    for (const k of ['lift', 'pitch', 'roll'] as const) expect(after[k]).toBeCloseTo(scene[k], 3);
    expect(after.rise.rear).toBeCloseTo(scene.rise.rear, 3);
    // beside the station it leans, and goes on leaning
    const out = drive(false, 4, () => ({tilt: {pitch: 0.1, roll: 0.05}, pose: at(0, 0, 0)}));
    for (let i = 1; i <= 100; i++) after = out.m.step(4000 + i * 20, live({data: false, pose: at(0, 0, 0)}));
    expect(after.pitch).toBeCloseTo(0.1, 2);
  });

  it('gets dark round a part that glows, and light again after it', () => {
    const {m, scene} = drive(false, 1, () => ({glow: {why: 'stop', parts: ['stop', 'wheels']}}));
    expect(scene.glow.lit).toEqual({stop: expect.closeTo(1, 1), wheels: expect.closeTo(1, 1)});
    expect(scene.glow.dim).toBeCloseTo(0.34, 1);
    expect(scene.inside).toBe(0);
    let after = scene;
    for (let i = 1; i <= 100; i++) after = m.step(1000 + i * 20, live());
    expect([after.glow.lit.stop, after.glow.dim]).toEqual([expect.closeTo(0, 2), expect.closeTo(1, 2)]);
    // gone at once without data
    m.step(3020, live({glow: {why: 'stop', parts: ['stop']}}));
    expect(m.step(3040, live({data: false, glow: {why: 'stop', parts: ['stop']}})).glow).toMatchObject({lit: {}, dim: 1});
  });

  it('breathes slowly, not with less motion', () => {
    const glow = {why: 'stop', parts: ['stop']} as const;
    const bright = (calm: boolean) => {
      const m = createMotion(calm, MOWERS.tron, models.tron);
      return Array.from({length: 60}, (_, i) => m.step(i * 100, live({glow})).glow.bright);
    };
    expect([Math.min(...bright(false)), Math.max(...bright(false))]).toEqual([expect.closeTo(0.75, 2), expect.closeTo(1, 2)]);
    expect(new Set(bright(true))).toEqual(new Set([1]));
  });

  it('shows what is inside while something there is too warm, and stays lighter at night', () => {
    const {scene} = drive(false, 1, () => ({glow: {why: 'heat', parts: ['blade']}}));
    expect([scene.inside, scene.glow.dim]).toEqual([expect.closeTo(1, 1), expect.closeTo(0.5, 1)]);
    const night = surroundings({elevation: -14, azimuth: 0});
    expect(drive(false, 1, () => ({light: night, glow: {why: 'stop', parts: []}})).scene.glow.dim).toBeGreaterThan(0.6);
  });

  it('stands right on the station in the dock, even without a position', () => {
    // 4 cm off by the position
    const {scene} = drive(false, 4, () => ({docked: true, pose: at(0.04, 0, 0), dock: at(0, 0, Math.PI)}));
    expect(Math.abs(scene.dock!.x)).toBeLessThan(0.001);
    expect(scene.rise.rear).toBeGreaterThan(0.0099);
    expect(drive(false, 1, () => ({docked: true, pose: null})).scene.dock).toEqual({x: 0, y: 0, turn: 0});
    expect(drive(false, 1, () => ({pose: at(5, 0, 0), dock: at(0, 0, Math.PI)})).scene.dock).toBeNull();
  });

  it('stands on the plate as high as its wheels are on it, beside it on the lawn', () => {
    const on = (key: MowerKey, x: number, y = 0, turn = 0) => riseOn({x, y, turn}, MOWERS[key]);
    expect(on('nx', 0)).toEqual({rear: 0.0116, front: 0.0182});
    // the front wheels are on it first
    expect(on('nx', 0.3)).toEqual({rear: 0, front: 0.0151});
    expect(on('nx', 0.6)).toEqual({rear: 0, front: 0});
    expect(on('nx', 0, 0.3)).toEqual({rear: 0, front: 0});
    expect(on('nx', 0, 0, 1)).toEqual({rear: 0, front: 0});
    // the Tron backs in, only its drive wheels get on it
    expect(on('tron', 0)).toEqual({rear: 0.01, front: 0});
    expect(on('tron', -0.06).rear).toBeCloseTo(0.005);
    expect(on('tron', -0.12)).toEqual({rear: 0, front: 0});
  });

  it('has the station ahead of one that drives in, nose first', () => {
    const {scene} = drive(false, 1, () => ({pose: at(-1, 0, 0), dock: at(0, 0, 0)}), 'tango');
    expect(scene.dock).toEqual({x: 1, y: 0, turn: 0});
    expect(drive(false, 4, () => ({docked: true, pose: at(0.03, 0, 0), dock: at(0, 0, 0)}), 'tango').scene.rise).toEqual({rear: expect.closeTo(0.0082, 4), front: expect.closeTo(0.0062, 4)});
  });

  it('lies as the mower does, on the station on its plate and never too steep', () => {
    const tilt = {pitch: -0.1, roll: 0.05};
    const {m, scene} = drive(false, 2, () => ({tilt}));
    expect([scene.pitch, scene.roll]).toEqual([expect.closeTo(-0.1, 4), expect.closeTo(0.05, 4)]);
    expect(m.tilt()).toEqual({pitch: expect.closeTo(-0.1, 4), roll: expect.closeTo(0.05, 4)});
    const docked = drive(false, 2, () => ({tilt, docked: true}));
    expect([docked.scene.pitch, docked.m.tilt()?.pitch]).toEqual([0, expect.closeTo(-0.1, 4)]);
    const carried = drive(false, 2, () => ({tilt: {pitch: 1.5, roll: -3}}));
    expect([carried.scene.pitch, carried.scene.roll]).toEqual([expect.closeTo(0.6, 4), expect.closeTo(-0.6, 4)]);
    // level again once it doesn't say any more
    const gone = drive(false, 4, (t) => ({tilt: t < 1 ? tilt : null}));
    expect([gone.m.tilt(), gone.scene.pitch]).toEqual([null, expect.closeTo(0, 4)]);
  });

  it('turns its drive wheels as fast as measured, also where they slip', () => {
    const r = models.tron.parts.left.place[14];
    const {scene} = drive(false, 1, () => ({pose: at(0, 0, 0), wheels: {left: 0.2, right: -0.1}}));
    expect(scene.wheels.left).toBeCloseTo(0.2 / r, 2);
    expect(scene.wheels.right).toBeCloseTo(-0.1 / r, 2);
    expect(scene.wheels.frontLeft).toBe(0);
  });

  it('with less motion nothing turns, everything else is there at once', () => {
    const {scene} = drive(true, 1, (t) => ({pose: at(0.4 * t, 0, 0), rpm: 3000, lifted: true, tints: {}}));
    expect(scene.wheels).toEqual({left: 0, right: 0, frontLeft: 0, frontRight: 0});
    expect(scene.blade).toBe(0);
    expect(scene.inside).toBe(1);
    expect(scene.lift).toBeGreaterThan(0.07);
  });
});

describe('the casters of an NX', () => {
  const nx = wheelsOf(MOWERS.nx, models.nx);
  const {trail} = nx.front;

  it('stay straight ahead, swing outside in on a bend and all the way round going back', () => {
    const go = (from: number, ahead: number, turn: number, left: number, times: number) => {
      let a = from;
      for (let i = 0; i < times; i++) a = swung(a, {ahead, turn}, left, nx.front, trail!);
      return a;
    };
    expect(go(0, 0.01, 0, nx.front.side, 100)).toBeCloseTo(0);
    // on the spot to the left: square to the way from the middle between the drive wheels
    expect(go(0, 0, 0.02, 0, 200)).toBeCloseTo(Math.PI / 2, 2);
    // straight back from straight ahead, within 25 cm
    expect(Math.cos(go(0, -0.01, 0, nx.front.side, 25))).toBeLessThan(-0.95);
    expect(Math.abs(go(0, -0.01, 0, nx.front.side, 200))).toBeCloseTo(Math.PI, 2);
  });

  it('swing as the poses go, not with less motion, and it has no lights', () => {
    const back = (t: number) => ({pose: at(-0.2 * t, 0, 0.02 * Math.sin(t)), docked: t > 3, dock: at(0, 0, 0), led: {effect: 'solid', colors: ['#ff0000']}}) as Partial<Live>;
    const {scene} = drive(false, 4, back, 'nx');
    expect(Math.cos(scene.wheels.frontLeft)).toBeLessThan(-0.95);
    expect(Math.cos(scene.wheels.frontRight)).toBeLessThan(-0.95);
    expect(scene.leds.flat().some((v) => v > 0)).toBe(false);
    expect(drive(true, 4, back, 'nx').scene.wheels).toEqual({left: 0, right: 0, frontLeft: 0, frontRight: 0});
  });
});
