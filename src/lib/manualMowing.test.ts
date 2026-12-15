import {describe, expect, it} from 'vitest';
import {bladeLease, MANUAL_MOWING, manualBlade} from './manualMowing';

describe('mowing by hand as the mower reports it', () => {
  it('is none in every other state, whatever it says of a blade', () => {
    for (const s of ['IDLE', 'AREA_RECORDING', 'MOWING']) expect(manualBlade({current_state: s, blade_running: 1})).toBeNull();
    expect(manualBlade(null)).toBeNull();
  });

  it('has its blade off only when the mower says off', () => {
    expect(manualBlade({current_state: MANUAL_MOWING, blade_running: 0})).toBe(false);
    expect(manualBlade({current_state: MANUAL_MOWING, blade_running: 1})).toBe(true);
    expect(manualBlade({current_state: MANUAL_MOWING})).toBe(true);
    // anything else than the mower's 0 is no word that it is off
    expect(manualBlade({current_state: MANUAL_MOWING, blade_running: false as unknown as number})).toBe(true);
  });
});

describe('the lease of a blade on', () => {
  const ok = {token: 'abc', lease_s: 2, idle_s: 30, max_forward: 0.3, max_reverse: 0.12};

  it('takes an answer with all of its parts', () => {
    expect(bladeLease({...ok, more: 1})).toEqual(ok);
  });

  it('is none without a token or with a part that is missing, no number or not above 0', () => {
    expect(bladeLease(null)).toBeNull();
    expect(bladeLease({...ok, token: ''})).toBeNull();
    for (const k of ['lease_s', 'idle_s', 'max_forward', 'max_reverse'] as const) {
      expect(bladeLease({...ok, [k]: undefined})).toBeNull();
      expect(bladeLease({...ok, [k]: '2'})).toBeNull();
      expect(bladeLease({...ok, [k]: 0})).toBeNull();
      expect(bladeLease({...ok, [k]: NaN})).toBeNull();
    }
  });
});
