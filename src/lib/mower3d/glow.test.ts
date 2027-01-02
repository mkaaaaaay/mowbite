import {describe, expect, it} from 'vitest';
import {EMERGENCY_BITS} from '../reasonTexts';
import {glowLights, glowOf, stopParts} from './glow';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {sizesOf} from './places';
import {LAMPS} from './shaders';
import {loaded} from './testModels';

const temp = (key: string, warn = true) => ({key, label: key, value: '96 °C', warn});
const known = {live: true, stopped: false, reasons: null, temps: []};

describe('what glows', () => {
  it('the parts an emergency stop came from, all of them', () => {
    const parts = (...reasons: string[]) => glowOf(MOWERS.tron, {...known, stopped: true, reasons});
    expect(parts('STOP')).toEqual({why: 'stop', parts: ['stop']});
    expect(parts('LATCH', 'LIFT_MULTIPLE', 'LIFT', 'COLLISION')).toEqual({why: 'stop', parts: ['wheels', 'bumper']});
    // dark all the same without a part to it
    expect(parts('TILT')).toEqual({why: 'stop', parts: []});
    expect(glowOf(MOWERS.tron, {...known, stopped: true})).toEqual({why: 'stop', parts: []});
  });

  it('knows the reasons that are at a part by their names', () => {
    expect(EMERGENCY_BITS.filter((r) => r && stopParts([r]).length)).toEqual(['STOP', 'LIFT', 'LIFT_MULTIPLE', 'COLLISION', 'COLLISION_MULTIPLE']);
  });

  it('what is too warm and has a place, never beside an emergency stop', () => {
    const temps = [temp('om_mow_motor_temp'), temp('om_left_esc_temp', false), temp('om_mow_esc_temp'), temp('sys_temp')];
    expect(glowOf(MOWERS.tron, {...known, temps})).toEqual({why: 'heat', parts: ['blade']});
    expect(glowOf(MOWERS.nx, {...known, temps})).toEqual({why: 'heat', parts: ['blade', 'om_mow_esc_temp']});
    expect(glowOf(MOWERS.tron, {...known, temps: [temp('sys_temp')]})).toBeNull();
    expect(glowOf(MOWERS.tron, {...known, temps, stopped: true, reasons: ['STOP']})).toEqual({why: 'stop', parts: ['stop']});
  });

  it('nothing without fresh data', () => {
    expect(glowOf(MOWERS.tron, {...known, live: false, stopped: true, reasons: ['STOP'], temps: [temp('battery_temp')]})).toBeNull();
  });
});

describe('the light of a glow', () => {
  for (const key of Object.keys(MOWERS) as MowerKey[])
    it(`${key}: is at the mower, in both sizes, and the lawn takes all of it at once`, async () => {
      const {front, rear, width} = sizesOf(MOWERS[key]);
      for (const size of ['large', 'small'] as const) {
        const lights = Object.fromEntries(Object.entries(glowLights(MOWERS[key], await loaded(key, size))).map(([part, light]) => [part, light()]));
        for (const [part, {halos, lamps}] of Object.entries(lights)) {
          expect(halos.length, part).toBeGreaterThan(0);
          for (const [x, y] of [...halos, ...lamps].map((l) => l.at)) {
            expect(x, part).toBeGreaterThan(-rear - 0.05);
            expect(x, part).toBeLessThan(front + 0.05);
            expect(Math.abs(y), part).toBeLessThan(width / 2 + 0.1);
          }
        }
        const [left, right, frontLeft, frontRight] = lights.wheels.halos.map((l) => l.at);
        for (const [a, b] of [[left, right], [frontLeft, frontRight]]) [a[0] - b[0], a[1] + b[1], a[2] - b[2]].forEach((off) => expect(Math.abs(off)).toBeLessThan(0.015));
        for (const together of [['stop', 'bumper', 'wheels'], ['blade', 'battery', 'left', 'right']]) expect(together.flatMap((part) => lights[part].lamps).length).toBeLessThanOrEqual(LAMPS);
      }
    });
});
