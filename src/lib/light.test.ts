import {describe, expect, it} from 'vitest';
import {quietState} from './demo/quiet';
import {QUIET_DEFAULT} from './demo/light';
import {colorsUsed, fitted, fittedQuiet, statesOf, type Lights} from './light';
import {quietProblem} from './quiet';

const limits = {colors: 4, min_period: 0.2, max_period: 20, max_preview: 10};

describe('the lights', () => {
  it('give an effect the colors it uses, at least one where it shows any', () => {
    expect(colorsUsed('solid', 4)).toBe(1);
    expect(colorsUsed('blink', 4)).toBe(2);
    expect(colorsUsed('gradient', 4)).toBe(4);
    expect(colorsUsed('sparkle', 3)).toBe(3);
    expect(fitted({effect: 'solid', colors: ['#ff0000', '#00ff00']}, limits).colors).toEqual(['#ff0000']);
    expect(fitted({effect: 'pulse', colors: []}, limits).colors).toEqual(['#ffffff']);
    expect(fitted({effect: 'off', colors: ['#ff0000']}, limits).colors).toEqual([]);
    expect(fitted({effect: 'rainbow', colors: ['#ff0000']}, limits).colors).toEqual([]);
    expect(colorsUsed('comet', 4)).toBe(2);
  });

  it('keep the period and the brightness within what the mower takes, a gradient, a rainbow and a level may stand still', () => {
    expect(fitted({effect: 'blink', colors: ['#ffffff'], period: 0.05}, limits)).toEqual({effect: 'blink', colors: ['#ffffff'], period: 0.2, brightness: 1});
    expect(fitted({effect: 'gradient', colors: ['#ffffff', '#000000'], period: 0}, limits).period).toBe(0);
    expect(fitted({effect: 'solid', colors: ['#ffffff'], period: 0}, limits).period).toBe(0.2);
    expect(fitted({effect: 'rainbow', period: 0}, limits).period).toBe(0);
    expect(fitted({effect: 'level', colors: ['#ffffff'], period: 0}, limits).period).toBe(0);
    expect(fitted({effect: 'chase', colors: ['#ffffff'], period: 99, brightness: 1.5}, limits)).toMatchObject({period: 20, brightness: 1});
  });

  it("show every state, one the mower's list doesn't have after the others", () => {
    const l = {states: ['IDLE', 'MOWING'], profile: {MOWING: {effect: 'solid'}, NEW: {effect: 'off'}}} as unknown as Lights;
    expect(statesOf(l)).toEqual(['IDLE', 'MOWING', 'NEW']);
  });
});

describe('the quiet time', () => {
  const q = {...QUIET_DEFAULT, mode: 'time' as const};
  it('needs two times as HH:MM that differ, only at set hours', () => {
    expect(quietProblem(q)).toBeNull();
    expect(quietProblem({...q, to: '22:00'})).toBe('same');
    expect(quietProblem({...q, from: ''})).toBe('time');
    expect(quietProblem({...q, from: '24:00'})).toBe('time');
    expect(quietProblem({...q, mode: 'dark', from: '', to: ''})).toBeNull();
  });

  it('keeps the brightness a whole number from 1 to 100', () => {
    expect(fittedQuiet({...q, brightness: 0}).brightness).toBe(1);
    expect(fittedQuiet({...q, brightness: 33.6}).brightness).toBe(34);
    expect(fittedQuiet({...q, brightness: 250}).brightness).toBe(100);
  });

  it('in the demo, is quiet across midnight and names the next change', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m);
    const night = quietState(q, at(23));
    expect(night.quiet_now).toBe(true);
    expect(new Date(night.quiet_next! * 1000)).toEqual(new Date(2026, 11, 6, 7, 0));
    const day = quietState(q, at(12));
    expect(day.quiet_now).toBe(false);
    expect(new Date(day.quiet_next! * 1000)).toEqual(new Date(2026, 11, 5, 22, 0));
    expect(quietState({...q, from: '01:00', to: '05:00'}, at(3)).quiet_now).toBe(true);
    expect(quietState({...q, mode: 'never'}, at(23))).toEqual({quiet: {...q, mode: 'never'}, quiet_now: false, quiet_next: null});
  });
});
