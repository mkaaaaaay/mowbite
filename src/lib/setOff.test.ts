import {describe, expect, it} from 'vitest';
import type {MowerEvent} from './events';
import {setOffAt} from './setOff';

const ev = (type: string, more: Partial<MowerEvent> = {}): MowerEvent => ({id: '1', t: 0, type, ...more});
const stopped = (...bits: number[]) => setOffAt(ev('EMERGENCY', {emergency: true, reason: String(bits.reduce((sum, b) => sum + 2 ** b, 1))}));

describe('where on the mower a problem came from', () => {
  it('is the STOP button, the wheels or the bumper', () => {
    expect(stopped(2)).toEqual({parts: ['stop'], warn: false});
    for (const bit of [3, 4]) expect(stopped(bit)).toEqual({parts: ['wheels'], warn: false});
    for (const bit of [5, 9]) expect(stopped(bit)).toEqual({parts: ['bumper'], warn: false});
  });

  it('is the blade for what its motor or it set off', () => {
    for (const bit of [10, 11, 17]) expect(stopped(bit)).toEqual({parts: ['blade'], warn: false});
    // without an emergency stop it's no red
    expect(setOffAt(ev('MOW_MOTOR_SPINUP_FAILED'))).toEqual({parts: ['blade'], warn: true});
  });

  it('is every part that set it off, the one looked at first', () => {
    expect(stopped(2, 3, 4)).toEqual({parts: ['stop', 'wheels'], warn: false});
    expect(stopped(5, 10)).toEqual({parts: ['bumper', 'blade'], warn: false});
  });

  it('is none for what is not at a part, and for a stop that was let go', () => {
    for (const bit of [1, 6, 7, 13, 24]) expect(stopped(bit)).toBeNull();
    expect(setOffAt(ev('EMERGENCY', {emergency: false, reason: '0'}))).toBeNull();
    expect(setOffAt(ev('DOCKING_FAILED'))).toBeNull();
  });
});
