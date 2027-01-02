import {beforeAll, describe, expect, it} from 'vitest';
import {CALIBRATING, inside, MOWING, onOutline, outline, STRIPS, stationOf, trail} from './garden';
import type {LoadedModels} from './models';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {GREEN, RED} from './play';
import {playGarden, type DriveAt, type GardenShown} from './playGarden';
import {playGround} from './playGround';
import {playRelease} from './playRelease';
import type {Work} from './propped';
import type {Shot, StageMower} from './stage';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';

const KEYS = Object.keys(MOWERS) as MowerKey[];
const models = {} as Record<MowerKey, LoadedModels>;
beforeAll(async () => {
  for (const key of KEYS) models[key] = await loaded(key);
});
const on = (key: MowerKey): StageMower => ({mower: MOWERS[key], models: models[key]});
const spotOf = ({picture: {stands}}: Shot) => stands!;
const has = ({picture: {things}}: Shot, mesh: string, as?: string) => things.some((t) => t.mesh === mesh && t.as === as);

describe('the example of a garden', () => {
  it('has its outline closed and the strips and the calibration drive inside it', () => {
    const [a, b] = [onOutline(0), onOutline(1)];
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-6);
    for (const {y, from, to} of STRIPS) expect([inside(from, y), inside(to, y)]).toEqual([true, true]);
    for (let t = 0; t <= CALIBRATING.long; t += 0.1) expect(inside(...(CALIBRATING.at(t).spot.slice(0, 2) as [number, number]))).toBe(true);
  });
  it('never jumps on its ways', () => {
    for (const way of [MOWING, CALIBRATING])
      for (let t = 0; t < way.long; t += 0.02) {
        const [a, b] = [way.at(t).spot, way.at(t + 0.02).spot];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.06);
      }
  });
  it('is small enough for the device to take', () => {
    for (const {at} of outline(0.17, true)) expect(Math.max(...at.map(Math.abs))).toBeLessThan(1.024);
  });
  it('draws the calibration drive as far as it got', () => {
    const far = (t: number) => trail(t).reduce((sum, {long}) => sum + long, 0);
    expect(far(0)).toBe(0);
    expect(far(1)).toBeLessThan(far(3));
    expect(far(CALIBRATING.long)).toBeCloseTo(1.7 + 0.76 + 1.55);
  });
  it.each(KEYS)('has the station of %s without its cable', (key) => {
    const station = stationOf(models[key]);
    if (!station) return;
    const names = new Set(Array.from(station.order, (i) => station.materials[station.material[i]].name));
    expect(names.has('cable')).toBe(false);
    expect(names.size).toBeGreaterThan(2);
  });
});

const garden = (step: GardenShown['step'], drive: DriveAt = 'docked', more: Partial<GardenShown> = {}): GardenShown => ({step, dock: true, area: true, drive, ...more});

describe.each(KEYS)('the steps in the garden with %s', (key) => {
  it('never turns green before the mower says it passed', () => {
    for (const step of ['station', 'area', 'calibration', 'dock_test', 'mow'] as const) {
      const go = played(playGarden(on(key)));
      for (const drive of ['docked', 'leaves', 'mows', 'paused', 'returns', 'stands'] as const) expect(isGreen(go(garden(step, drive), 3))).toBe(false);
      expect(isGreen(go(garden(step), 1, true))).toBe(true);
    }
  });
  it('has the dock as light until it is recorded', () => {
    const go = played(playGarden(on(key)));
    const before = go(garden('station', 'stands', {dock: false}), 3);
    expect([has(before, 'station'), has(before, 'station', 'hologram')]).toEqual([false, true]);
    const after = go(garden('station'), 3, true);
    expect([has(after, 'station'), has(after, 'station', 'hologram')]).toEqual([true, false]);
  });
  it('is on the contacts only once it passed', () => {
    const go = played(playGarden(on(key)));
    const home = spotOf(go(garden('dock_test'), 1));
    expect(spotOf(go(garden('dock_test', 'leaves'), 4))[0]).toBeCloseTo(home[0] + 0.95);
    const back = go(garden('dock_test', 'returns'), 20);
    expect(spotOf(back)[0]).toBeCloseTo(home[0] + 0.24);
    expect(back.rings).not.toContain(GREEN);
    const there = go(garden('dock_test'), 1.5, true);
    expect(spotOf(there)).toEqual(home);
    expect(there.rings).toContain(GREEN);
  });
  it('comes home from wherever it mowed', () => {
    const go = played(playGarden(on(key)));
    go(garden('mow'), 1);
    go(garden('mow', 'mows'), 9);
    let last = go(garden('mow', 'returns'), 0.05);
    for (let t = 0; t < 120; t++) {
      const shot = go(garden('mow', 'returns'), 0.05);
      expect(Math.hypot(spotOf(shot)[0] - spotOf(last)[0], spotOf(shot)[1] - spotOf(last)[1])).toBeLessThan(0.35);
      last = shot;
    }
    expect(spotOf(last)[1]).toBeCloseTo(0);
  });
});

describe('the steps in the garden', () => {
  it('leaves out what was skipped', () => {
    const shot = played(playGarden(on('tron')))(garden('mow', 'mows', {dock: false, area: false}), 8);
    expect(['station', 'line', 'lawn'].map((m) => has(shot, m) || has(shot, m, 'light') || has(shot, m, 'hologram'))).toEqual([false, false, false]);
  });
  it('stands still while it is paused and goes on from there', () => {
    const go = played(playGarden(on('tron')));
    const at = spotOf(go(garden('mow', 'mows'), 7));
    expect(spotOf(go(garden('mow', 'paused'), 3))).toEqual(at);
    const next = spotOf(go(garden('mow', 'mows'), 0.1));
    expect(Math.hypot(next[0] - at[0], next[1] - at[1])).toBeLessThan(0.3);
  });
  it('shows what is to do as a hologram only until it is done', () => {
    for (const step of ['station', 'area', 'calibration'] as const) {
      const go = played(playGarden(on('tron')));
      expect(go(garden(step), 3.5).picture.mower!.ghost).toBeDefined();
      expect(go(garden(step), 2, true).picture.mower!.ghost).toBeUndefined();
    }
  });
  it('stands still with less motion', () => {
    for (const step of ['station', 'area', 'calibration', 'mow'] as const) {
      const go = played(playGarden(on('tron')), true);
      const at = garden(step, 'mows');
      const [a, b] = [go(at, 0.2), go(at, 2)];
      expect([b.picture.things, b.picture.stands, b.view]).toEqual([a.picture.things, a.picture.stands, a.view]);
    }
  });
});

const work = (part: string | null, more: Partial<Work> = {}): Work => ({up: true, runs: !!part, part, asks: false, input: false, failed: false, done: 0, ...more});
describe.each(KEYS)('driving on the ground with %s', (key) => {
  it('is red only while the input is on, and never touches what is in its way before', () => {
    const go = played(playGround(on(key)));
    for (const part of ['stop', 'bumper']) {
      const waits = go(work(part), 2.5);
      expect([waits.inks, waits.rings].flat()).not.toContain(RED);
      const crate = waits.picture.things.find((t) => t.mesh === 'crate' && !t.as);
      if (crate) expect(crate.model[12]).toBeGreaterThan(go(work(part, {input: true}), 0.5).picture.things.find((t) => t.mesh === 'crate')!.model[12]);
      const {color} = go(work(part, {input: true}), 0.5).picture;
      expect(color[0]).toBeGreaterThan(color[2]);
    }
  });
  it('is back straight and green once it passed', () => {
    const go = played(playGround(on(key)));
    expect(Math.abs(go(work('turn'), 1.6).picture.stands![2])).toBeGreaterThan(1);
    expect(isGreen(go(work('straight'), 2))).toBe(false);
    const passed = go(work(null, {done: 4}), 3, true);
    expect(isGreen(passed)).toBe(true);
    expect(passed.picture.stands![2]).toBeCloseTo(0);
  });
});

describe.each(KEYS)('the release of %s', (key) => {
  it('lights up only what passed, one after the other', () => {
    const go = played(playRelease(on(key)));
    expect(go({passed: [], restarts: false}, 4).picture.things).toEqual([]);
    const first = go({passed: ['stop', 'blade'], restarts: false}, 1.2);
    expect(first.picture.things.map((t) => t.mesh)).toEqual(['stop']);
    const all = go({passed: ['stop', 'blade'], restarts: false}, 2);
    expect(all.picture.things.map((t) => t.mesh)).toEqual(['stop', 'bladeMotor']);
    expect(isGreen(all)).toBe(false);
  });
  it('stands there whole and green once it is released', () => {
    const go = played(playRelease(on(key)));
    expect(isGreen(go({passed: ['stop'], restarts: true}, 3))).toBe(false);
    const done = go({passed: ['stop'], restarts: false}, 2, true);
    expect([isGreen(done), done.picture.mower!.built, done.picture.things]).toEqual([true, undefined, []]);
  });
});
