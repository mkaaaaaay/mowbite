import {describe, expect, it} from 'vitest';
import {afterBladeStop, keptAfter, keptKind} from './useBladeStop';

describe('an emergency stop that came with the blade turning', () => {
  it('is kept while the stop lasts, also once the blade is off and on a page loaded again, and goes with the stop', () => {
    // turning now, or as last seen without a stop (its off confirmed along with the stop)
    expect(keptAfter({kept: null, stopped: true, before: null, turning: 'recording'})).toBe('recording');
    expect(keptAfter({kept: null, stopped: true, before: 'recording', turning: null})).toBe('recording');
    // kept from before the page was loaded again, the blade off since
    expect(keptAfter({kept: 'recording', stopped: true, before: null, turning: null})).toBe('recording');
    // a stop without the blade
    expect(keptAfter({kept: null, stopped: true, before: null, turning: null})).toBe(null);
    // the stop gone
    expect(keptAfter({kept: 'recording', stopped: false, before: 'recording', turning: 'recording'})).toBe(null);
  });

  it("knows the blade of the mower's own mode from recording mode's, which comes first", () => {
    expect(keptAfter({kept: null, stopped: true, before: 'manual', turning: null})).toBe('manual');
    expect(keptAfter({kept: null, stopped: true, before: null, turning: 'manual'})).toBe('manual');
    expect(keptAfter({kept: 'manual', stopped: true, before: null, turning: null})).toBe('manual');
    expect(keptAfter({kept: 'manual', stopped: false, before: 'manual', turning: 'manual'})).toBe(null);
    expect(keptAfter({kept: 'manual', stopped: true, before: null, turning: 'recording'})).toBe('recording');
    expect(keptAfter({kept: 'recording', stopped: true, before: 'manual', turning: 'manual'})).toBe('recording');
  });

  it("reads what a page kept, a plain true as recording mode's, anything else as nothing", () => {
    expect(keptKind('manual')).toBe('manual');
    expect(keptKind('recording')).toBe('recording');
    expect(keptKind(true)).toBe('recording');
    for (const v of [null, undefined, false, 'os', 1, {}]) expect(keptKind(v)).toBe(null);
  });

  it("says not to reset only for recording mode's blade", () => {
    expect(afterBladeStop('recording')).toMatch(/don't reset it, turn the mower off completely first/);
    expect(afterBladeStop('manual')).toMatch(/the blade stays off, even after the reset/);
    expect(afterBladeStop('manual')).not.toMatch(/don't reset/);
  });
});
