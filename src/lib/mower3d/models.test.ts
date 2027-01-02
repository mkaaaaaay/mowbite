import {describe, expect, it} from 'vitest';
import type {ModelSize, Part} from './models';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {bytes, loaded} from './testModels';

const KEYS = Object.keys(MOWERS) as MowerKey[];

describe('the models', () => {
  for (const key of KEYS)
    for (const size of ['large', 'small'] as const)
      it(`${key}, ${size}: every part is in its file, in reach of the mower and of known materials`, async () => {
        const {parts, station} = await loaded(key, size);
        for (const p of [...(Object.values(parts) as Part[]), ...station]) {
          expect(p.materials.every((m) => m?.color.length === 3)).toBe(true);
          expect(p.order.length % 3).toBe(0);
          expect(p.order.every((i) => i < p.points)).toBe(true);
          expect(p.material.every((i) => i < p.materials.length)).toBe(true);
          expect(p.place).toHaveLength(16);
          for (let i = 0; i < p.points; i += 97) {
            expect(Math.hypot(...p.normal(i))).toBeCloseTo(1, 1);
            expect(Math.hypot(...p.at(i))).toBeLessThan(1.5);
          }
        }
      });

  it.each(['large', 'small'] as const)("the Tron's new wheels, %s, are where its old ones are and as big, all else is the same", async (size) => {
    const [old, now] = [await loaded('tron', size), await loaded('tron2', size)];
    expect([old.wheelSets, now.wheelSets!.new.parts.left]).toEqual([undefined, now.parts.left]);
    const reach = (p: Part) => Math.max(...Array.from({length: p.points}, (_, i) => Math.hypot(p.at(i)[0], p.at(i)[2])));
    for (const name of ['left', 'right', 'frontLeft', 'frontRight'] as const) {
      expect(now.parts[name].place.slice(12, 15)).toEqual(old.parts[name].place.slice(12, 15));
      expect(now.parts[name].points).not.toBe(old.parts[name].points);
      expect(now.wheelSets!.old.parts[name].points).toBe(old.parts[name].points);
    }
    for (const name of ['left', 'right'] as const) expect(Math.abs(reach(now.parts[name]) - reach(old.parts[name]))).toBeLessThan(0.006);
    expect(now.rollers.frontLeft.map((r) => r.part).sort()).toEqual([...Array(6).fill('roller'), ...Array(6).fill('roller2')]);
    for (const name of ['body', 'bumper', 'blade', 'stop', 'lights', 'logo'] as const) expect(now.parts[name]!.order).toEqual(old.parts[name]!.order);
  });

  it('the shadow is a square', () => {
    for (const {files} of Object.values(MOWERS)) expect(Number.isInteger(Math.sqrt(bytes(files.shadow).byteLength))).toBe(true);
  });

  it('only the black NX has the antenna, the skull and the caps', async () => {
    const of = async (key: MowerKey) => Object.keys((await loaded(key)).parts).filter((p) => ['antenna', 'skull', 'capLeft', 'capRight'].includes(p));
    expect(await of('nx')).toEqual([]);
    expect(await of('punisher')).toEqual(['antenna', 'skull', 'capLeft', 'capRight']);
  });

  it('each look of a Tango has the parts of its own, in both sizes', async () => {
    const own = ['panel', 'panel2', 'bar', 'logo', 'logo2'];
    const of = async (key: MowerKey, size: ModelSize) => Object.keys((await loaded(key, size)).parts).filter((p) => own.includes(p)).sort();
    for (const size of ['large', 'small'] as const) {
      expect(await of('tango', size)).toEqual(['logo', 'panel']);
      expect(await of('mowit', size)).toEqual(['logo2', 'panel']);
      expect(await of('mowit2', size)).toEqual(['bar', 'logo2', 'panel2']);
    }
  });

  it('only the Tron has lights, the others casters', async () => {
    const [tron, nx, classic, sa650, tango] = [await loaded('tron'), await loaded('nx'), await loaded('classic'), await loaded('sa650'), await loaded('tango')];
    expect([!!tron.parts.lights, tron.trail]).toEqual([true, undefined]);
    expect([!!nx.parts.lights, nx.trail]).toEqual([false, 0.035]);
    expect([!!classic.parts.lights, classic.trail]).toEqual([false, 0.031]);
    expect([!!sa650.parts.lights, sa650.trail]).toEqual([false, 0.025]);
    expect([!!tango.parts.lights, tango.trail]).toEqual([false, 0.028]);
  });

  it('only the black NX has the skull on its station', async () => {
    const parts = [];
    for (const key of KEYS) parts.push([key, (await loaded(key)).station.length]);
    expect(parts).toEqual([['tron', 1], ['tron2', 1], ['nx', 1], ['punisher', 2], ['classic', 1], ['sa650', 1], ['tango', 1], ['mowit', 1], ['mowit2', 1]]);
  });

  it('all but the black NX have their logo, in both sizes', async () => {
    const having = [];
    for (const key of KEYS) {
      const [large, small] = [await loaded(key, 'large'), await loaded(key, 'small')].map((m) => !!(m.parts.logo ?? m.parts.logo2));
      expect([key, large, small]).toEqual([key, !!MOWERS[key].logo, !!MOWERS[key].logo]);
      if (large) having.push(key);
    }
    expect(having).toEqual(['tron', 'tron2', 'nx', 'classic', 'sa650', 'tango', 'mowit', 'mowit2']);
  });
});
