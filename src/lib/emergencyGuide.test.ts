import {describe, expect, it} from 'vitest';
import {emergencyGuide} from './emergencyGuide';
import type {MowerEvent} from './events';

const FREE = 'Free the mower, then reset the emergency stop so it can drive again.';
const CAREFUL = 'Careful: once reset, it may mow on by itself straight away, with the blade running.';
const RECORDING = "Emergency stop while mowing by hand: don't reset it, turn the mower off completely first, otherwise the blade can start again.";
const MANUAL =
  'Emergency stop while mowing by hand: the blade stays off, even after the reset. Free the mower, then reset the emergency stop. To go on mowing, turn the blade on again.';
const AT_MOWER = 'Or reset the emergency stop on the mower: leave STOP alone for 2 s, then hold it for at least 3 s and let go before 8 s.';
const TILTED = {ts: 1, type: 'EMERGENCY_RESET_REFUSED', reason: 'STILL_TILTED', angle: 34.4, limit: 26} as unknown as MowerEvent;
const release = {free_s: 2, hold_s: 3, max_hold_s: 8};
const plain = {live: true, refused: null, bladeStop: null, os: false, current: 'IDLE', stopRelease: null};

describe('what to do in an emergency stop', () => {
  it('says to free the mower, on OpenMower also that a job goes on with the reset', () => {
    expect(emergencyGuide(plain)).toEqual({refused: undefined, steps: [FREE], careful: undefined});
    for (const current of ['MOWING', 'PAUSED']) {
      expect(emergencyGuide({...plain, current})).toEqual({refused: undefined, steps: [FREE], careful: CAREFUL});
      expect(emergencyGuide({...plain, current, os: true}).careful).toBeUndefined();
    }
  });

  it("never how to reset one that came with recording mode's blade", () => {
    for (const current of ['MOWING', 'PAUSED', 'AREA_RECORDING'])
      expect(emergencyGuide({...plain, current, bladeStop: 'recording', stopRelease: release})).toEqual({refused: undefined, steps: [RECORDING], careful: undefined});
  });

  it("one that came with the mower's own hand mowing: its sentence, and the reset at the mower", () => {
    expect(emergencyGuide({...plain, os: true, bladeStop: 'manual', stopRelease: release}).steps).toEqual([MANUAL, AT_MOWER]);
  });

  it('a refused reset: why and what to do in place of the usual words', () => {
    const g = emergencyGuide({...plain, os: true, refused: TILTED, stopRelease: release});
    expect(g.refused).toMatch(/^Not reset: still tilted/);
    expect(g.steps).toEqual(['Stand it level, then reset it again.', AT_MOWER]);
    // also with a blade that turned
    expect(emergencyGuide({...plain, os: true, refused: TILTED, bladeStop: 'recording', stopRelease: release}).steps).toEqual([
      'Stand it level, then reset it again.',
      RECORDING,
    ]);
    expect(emergencyGuide({...plain, refused: TILTED, current: 'PAUSED'}).careful).toBeUndefined();
  });

  it('without the connection only that the reset was turned down', () => {
    expect(emergencyGuide({...plain, live: false, current: 'PAUSED', stopRelease: release})).toEqual({refused: undefined, steps: []});
    const g = emergencyGuide({...plain, live: false, refused: TILTED, bladeStop: 'recording'});
    expect(g.refused).toMatch(/^Not reset: still tilted/);
    expect(g.steps).toEqual([]);
    expect(g.careful).toBeUndefined();
  });
});
