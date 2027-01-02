import {beforeAll, describe, expect, it} from 'vitest';
import {MOWERS} from './mowers';
import {playBody, type BodyShown} from './playBody';
import {playDriving, type DrivingShown} from './playDriving';
import type {StageMower} from './stage';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';

let nx: StageMower;
beforeAll(async () => {
  nx = {mower: MOWERS.nx, models: await loaded('nx')};
});
const typed = (name: NonNullable<DrivingShown['typed']>['name'], value: number, min: number, max: number): DrivingShown => ({typed: {name, value, min, max}});
const rows = (shot: {picture: {things: {mesh: string; model: Float32Array}[]}}) => shot.picture.things.filter((t) => t.mesh === 'tile').map((t) => t.model[12]);

describe('how it drives', () => {
  it('stands at rest until a number is typed in, and again after it', () => {
    const go = played(playDriving(nx));
    const rest = go({typed: null}, 2);
    expect([rest.picture.things, rest.picture.mower!.built]).toEqual([[], undefined]);
    expect(go(typed('deceleration', 0.5, 0.3, 1), 3).picture.mower!.built).toBeDefined();
    const after = go({typed: null}, 3);
    expect([after.picture.things, after.picture.mower!.built]).toEqual([[], undefined]);
    expect(after.picture.mower!.hold[12]).toBeCloseTo(0);
  });
  it('has its marks closer together the longer it brakes', () => {
    const lastGap = (value: number) => {
      const at = rows(played(playDriving(nx))(typed('deceleration', value, 0.3, 1), 3.6));
      return at.length;
    };
    expect(lastGap(0.3)).toBeGreaterThan(lastGap(1));
  });
  it('leans as far as typed, with the number', () => {
    const shot = played(playDriving(nx))(typed('tilt_limit', 22, 15, 34), 3);
    expect(shot.words.map((w) => parseFloat(w))).toEqual([22]);
    expect(Math.asin(shot.picture.mower!.hold[2]) * (180 / Math.PI)).toBeCloseTo(22, 0);
  });
  it('is green and still once it is saved', () => {
    const go = played(playDriving(nx));
    go(typed('ramp_angular', 1, 0.5, 1.5), 3);
    const shot = go(typed('ramp_angular', 1, 0.5, 1.5), 3, true);
    expect(isGreen(shot)).toBe(true);
    expect(shot.picture.mower!.built).toBeUndefined();
  });
});

describe('the sizes of a model', () => {
  const sizes: BodyShown['sizes'] = {robot_width: 0.42, robot_front: 0.43, robot_rear: 0.16, mower_width: 0.18, blade_ahead: 0.185, blade_offset: 0};
  const shown = (more: Partial<BodyShown> = {}): BodyShown => ({model: 'yf-nx-series', sizes, examples: {}, field: 'robot_width', ...more});

  it('measures the mower itself, and turns it to light with another size', () => {
    const go = played(playBody(nx));
    const real = go(shown(), 3);
    expect(real.picture.mower!.built).toBeUndefined();
    expect(real.picture.things).toEqual([]);
    expect(real.words.map((w) => parseFloat(w))).toEqual([42]);
    const other = go(shown({model: null, sizes: {...sizes, robot_width: 0.47}}), 3);
    expect(other.picture.mower).toBeNull();
    expect(other.picture.things.some((t) => t.mesh === 'body')).toBe(true);
    expect(go(shown(), 3).picture.mower!.built).toBeUndefined();
  });
  it('is glass for the blade only', () => {
    const go = played(playBody(nx));
    expect(go(shown({field: 'blade_ahead'}), 3).picture.mower!.glass).toBeDefined();
    expect(go(shown(), 3).picture.mower!.glass).toBeUndefined();
  });
});
