import {describe, expect, it} from 'vitest';
import {keptAfter} from './useBladeStop';

describe('an emergency stop that came with the blade turning', () => {
  it('is kept while the stop lasts, also once the blade is off and on a page loaded again, and goes with the stop', () => {
    // turning now, or as last seen without a stop (its off confirmed along with the stop)
    expect(keptAfter({kept: false, stopped: true, before: false, turning: true})).toBe(true);
    expect(keptAfter({kept: false, stopped: true, before: true, turning: false})).toBe(true);
    // kept from before the page was loaded again, the blade off since
    expect(keptAfter({kept: true, stopped: true, before: false, turning: false})).toBe(true);
    // a stop without the blade
    expect(keptAfter({kept: false, stopped: true, before: false, turning: false})).toBe(false);
    // the stop gone
    expect(keptAfter({kept: true, stopped: false, before: true, turning: true})).toBe(false);
  });
});
