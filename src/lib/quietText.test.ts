import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {setLangChoice} from './i18n';
import {QUIET_HOURS, type QuietStatus, type QuietTime} from './quiet';
import {quietOffText, quietShown} from './quietText';

const SET: QuietTime = {...QUIET_HOURS, mode: 'time'};
// 22:00 of the day the clock stands at
const at22 = (days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(22, 0, 0, 0);
  return d.getTime() / 1000;
};

describe('quietShown', () => {
  beforeEach(() => {
    vi.stubGlobal('document', {documentElement: {lang: 'en'}});
    vi.useFakeTimers({toFake: ['Date']});
    vi.setSystemTime(new Date(2026, 11, 5, 20));
  });
  afterEach(() => {
    setLangChoice('en');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is nothing without a quiet time or with never', () => {
    expect(quietShown({})).toBeNull();
    expect(quietShown({quiet: QUIET_HOURS, quiet_now: false, quiet_next: null})).toBeNull();
    expect(quietShown({quiet: QUIET_HOURS, quiet_off_reason: 'no_datum'})).toBeNull();
  });

  it('tells until when while it is quiet, from when otherwise', () => {
    expect(quietShown({quiet: SET, quiet_now: true, quiet_next: at22()})).toEqual({
      state: 'now',
      chip: 'Now · until 22:00',
      hint: 'Quiet time now, until 22:00',
    });
    expect(quietShown({quiet: SET, quiet_now: false, quiet_next: at22()})).toEqual({
      state: 'next',
      chip: 'From 22:00',
      hint: 'Quiet time from 22:00',
    });
    setLangChoice('de');
    expect(quietShown({quiet: SET, quiet_now: false, quiet_next: at22()})?.hint).toBe('Ruhezeit ab 22:00');
    expect(quietShown({quiet: SET, quiet_now: false, quiet_next: at22(1)})?.hint).toMatch(/^Ruhezeit ab .+, 22:00$/);
  });

  it('without the next change only says it is quiet now', () => {
    expect(quietShown({quiet: SET, quiet_now: true, quiet_next: null})).toEqual({state: 'now', chip: 'Now', hint: 'Quiet time now'});
    expect(quietShown({quiet: SET, quiet_now: false, quiet_next: null})).toBeNull();
  });

  it('says it is not working before anything else, for either reason', () => {
    for (const reason of ['no_datum', 'clock_unsafe'] as const) {
      const s: QuietStatus<QuietTime> = {quiet: {...SET, mode: 'dark'}, quiet_now: true, quiet_next: at22(), quiet_off_reason: reason};
      expect(quietShown(s)).toEqual({state: 'off', chip: 'Not in effect right now', hint: 'Quiet time not in effect right now'});
    }
  });
});

describe('quietOffText', () => {
  beforeEach(() => vi.stubGlobal('document', {documentElement: {lang: 'en'}}));
  afterEach(() => {
    setLangChoice('en');
    vi.unstubAllGlobals();
  });

  it('gives the reason and what the lights or the sounds do meanwhile', () => {
    expect(quietOffText('no_datum', 'light')).toBe(
      "Not in effect right now: the mower doesn't know where it is yet, so it has no sunset times either. Until then it shines as usual.",
    );
    expect(quietOffText('clock_unsafe', 'light')).toBe("Not in effect right now: the mower's clock isn't set reliably yet. Until then it shines as usual.");
    expect(quietOffText('no_datum', 'sound')).toBe(
      "Not in effect right now: the mower doesn't know where it is yet, so it has no sunset times either. Until then it plays as usual.",
    );
    expect(quietOffText('clock_unsafe', 'sound')).toBe("Not in effect right now: the mower's clock isn't set reliably yet. Until then it plays as usual.");
  });

  it('in german', () => {
    setLangChoice('de');
    expect(quietOffText('no_datum', 'light')).toBe(
      'Gerade nicht aktiv: Der Mäher kennt seinen Standort noch nicht und kann daher keine Sonnenzeiten berechnen. Bis dahin leuchtet er normal.',
    );
    expect(quietOffText('clock_unsafe', 'sound')).toBe('Gerade nicht aktiv, weil die Uhr des Mähers noch nicht zuverlässig eingestellt ist. Bis dahin spielt er normal.');
  });
});
