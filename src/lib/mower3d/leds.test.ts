import {describe, expect, it} from 'vitest';
import type {MowerState} from '@/hooks/useMowerState';
import type {Lights} from '../light';
import {ledColors, lightNow} from './leds';

const RED = '#ff0000';
const BLUE = '#0000ff';
const red = [1, 0, 0];
const blue = [0, 0, 1];
const dark = [0, 0, 0];

describe('the effects of the lights', () => {
  it('knows every one and stays between dark and full', () => {
    for (const effect of ['off', 'solid', 'blink', 'pulse', 'chase', 'gradient', 'fade', 'comet', 'scanner', 'rainbow', 'sparkle', 'flash', 'level'])
      for (const time of [0, 0.3, 1.7, 1000.01])
        for (const c of ledColors({effect, colors: [RED, BLUE], period: 2}, 14, time, 0.5).flat()) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
  });

  it('shows what it is called', () => {
    expect(ledColors({effect: 'off', colors: [RED]}, 2, 0)).toEqual([dark, dark]);
    expect(ledColors({effect: 'solid', colors: [RED], brightness: 0.5}, 1, 0)).toEqual([[0.5, 0, 0]]);
    expect(ledColors({effect: 'blink', colors: [RED, BLUE], period: 2}, 1, 0.5)).toEqual([red]);
    expect(ledColors({effect: 'blink', colors: [RED, BLUE], period: 2}, 1, 1.5)).toEqual([blue]);
    // half full
    expect(ledColors({effect: 'level', colors: [RED, BLUE], period: 0}, 4, 0, 0.5)).toEqual([red, red, blue, blue]);
    expect(ledColors({effect: 'level', colors: [RED], period: 0}, 4, 0, 0)).toEqual([dark, dark, dark, dark]);
  });

  it('stands still with a period of 0', () => {
    const e = {effect: 'gradient', colors: [RED, BLUE], period: 0};
    expect(ledColors(e, 14, 5)).toEqual(ledColors(e, 14, 9));
  });
});

const effect = (color: string) => ({effect: 'solid', colors: [color], brightness: 0.8});
const lights = (more: Partial<Lights> = {}): Lights => ({
  states: [],
  effects: [],
  profile: {IDLE: effect('#000001'), MOWING: effect('#000002'), PAUSED: effect('#000003'), CHARGING: effect('#000004'), CHARGED: effect('#000005'), SCHEDULE_START: effect('#000006')},
  defaults: {SCHEDULE_START: effect('#000007')},
  emergency: effect(RED),
  limits: {colors: 3, min_period: 0.5, max_period: 20, max_preview: 10},
  leds: 28,
  ...more,
});
const state = (current_state: string, more: Partial<MowerState> = {}) => ({current_state, current_sub_state: '', emergency: 0, ...more}) as MowerState;
const color = (...args: Parameters<typeof lightNow>) => lightNow(...args)?.colors?.[0];

describe('what the lights show', () => {
  it('goes by what the mower does', () => {
    expect(color(lights(), state('MOWING'), null)).toBe('#000002');
    expect(color(lights(), state('IDLE'), null)).toBe('#000001');
    expect(color(lights(), state('IDLE'), 'charging')).toBe('#000004');
    expect(color(lights(), state('IDLE'), 'full')).toBe('#000005');
  });

  it('shows an emergency and an announced drive before anything else', () => {
    expect(color(lights(), state('MOWING', {emergency: 1}), null)).toBe(RED);
    const announced = (by: 'schedule' | 'remote') => state('IDLE', {announced: {by, command: 'mowing.start', seconds_left: 5}} as Partial<MowerState>);
    expect(color(lights(), announced('schedule'), 'full')).toBe('#000006');
    expect(color(lights(), announced('remote'), 'full')).toBe('#000007');
  });

  it('is out or dimmed in the quiet time, an emergency never', () => {
    const quiet = (more: object) => lights({quiet_now: true, quiet: {scope: 'always', effect: 'dim', brightness: 50, ...more}} as unknown as Partial<Lights>);
    expect(lightNow(quiet({}), state('MOWING'), null)?.brightness).toBeCloseTo(0.4);
    expect(lightNow(quiet({effect: 'off'}), state('IDLE'), null)?.effect).toBe('off');
    expect(lightNow(quiet({scope: 'standing', effect: 'off'}), state('MOWING'), null)?.effect).toBe('solid');
    expect(lightNow(quiet({scope: 'standing', effect: 'off'}), state('PAUSED'), null)?.effect).toBe('off');
    expect(color(quiet({effect: 'off'}), state('IDLE', {emergency: 1}), null)).toBe(RED);
  });
});
