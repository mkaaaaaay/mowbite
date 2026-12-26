import {describe, expect, it} from 'vitest';
import {clock} from './dates';
import {waitingText} from './waiting';

const NOW = 1_800_000_000;
const w = (what: string, from: number | null = null) => ({for: what, since: NOW - 60, from, until: NOW + 7200});

describe('what MowBite OS waits for', () => {
  it('says that it goes on by itself, in the dock only', () => {
    expect(waitingText(w('charge'), true, NOW)).toBe('Charging. Then it will continue mowing on its own.');
    expect(waitingText(w('rain'), true, NOW)).toBe("Waiting until it's dry. Then it will continue mowing on its own.");
    expect(waitingText(w('heat'), true, NOW)).toBe('Cooling down. Then it will continue mowing on its own.');
    expect(waitingText(w('charge'), false, NOW)).toBeNull();
  });
  it('names the earliest start while it is still ahead', () => {
    expect(waitingText(w('rain', NOW + 1800), true, NOW)).toBe(`Waiting until it's dry. Then it will continue mowing on its own. Not before ${clock(NOW + 1800)}.`);
    expect(waitingText(w('rain', NOW - 1), true, NOW)).toBe("Waiting until it's dry. Then it will continue mowing on its own.");
  });
  it('says when it drives home if nobody comes', () => {
    expect(waitingText(w('unattended', NOW + 600), false, NOW)).toBe(`If nobody comes, it will drive to the dock on its own after ${clock(NOW + 600)}.`);
    expect(waitingText(w('unattended'), false, NOW)).toBeNull();
  });
  it('says nothing without a wait or for one it does not know', () => {
    expect([waitingText(null, true, NOW), waitingText(undefined, true, NOW), waitingText(w('brand_new'), true, NOW)]).toEqual([null, null, null]);
  });
});
