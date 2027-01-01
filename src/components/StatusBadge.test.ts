import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {ChargeConfirmed} from '@/lib/events';
import {chargeOf, headline} from '@/lib/status';

type State = {current_state: string; current_sub_state?: string; emergency: number; is_charging: number; battery_percentage: number};
const idle: State = {current_state: 'IDLE', emergency: 0, is_charging: 0, battery_percentage: 0.8};
const now = vi.hoisted(() => ({
  link: {} as Record<string, unknown>,
  sensors: {} as Record<string, string>,
  why: null as string[] | null,
  asked: false,
  // what's asked for: the battery level, the last runs
  level: false,
  runs: false,
  hardwareOff: false,
  api: 0,
  confirmed: undefined as ChargeConfirmed | undefined,
}));
vi.mock('@/hooks/useMowerState', () => ({
  useMowerState: () => now.link,
  isLive: (l: {connected: boolean; stale: boolean}) => l.connected && !l.stale,
}));
vi.mock('@/hooks/useMowerSensors', () => ({useSensorValue: (id: string, select: (v?: string) => unknown) => select(now.sensors[id])}));
vi.mock('@/hooks/useBatteryLevel', () => ({useBatteryLevel: (wanted = true) => void (now.level = wanted)}));
vi.mock('@/hooks/useRecentRuns', () => ({useRecentRuns: (_: unknown, enabled = true) => ((now.runs = enabled), null)}));
vi.mock('@/hooks/useChargeConfirmed', () => ({useChargeConfirmed: () => now.confirmed}));
vi.mock('@/hooks/useEmergencyReasons', () => ({useEmergencyReasons: (active: boolean) => ((now.asked = active), active ? now.why : null)}));
vi.mock('@/lib/hostOs', () => ({useHardwareOff: () => now.hardwareOff}));
vi.mock('@/lib/mowerOs', () => ({useMowbiteOs: () => now.api > 0, useOsApi: () => now.api}));
vi.mock('next/link', () => ({default: (p: Record<string, unknown>) => createElement('a', p)}));

const {default: StatusBadge} = await import('./StatusBadge');
const html = (props: {reason?: boolean; still?: boolean} = {}) => renderToStaticMarkup(createElement(StatusBadge, props));
const is = (state: Partial<State>, link: Record<string, unknown> = {}) =>
  (now.link = {state: {...idle, ...state}, connected: true, stale: false, resuming: false, silent: false, lastAt: 1793754213000, ...link});

beforeEach(() => {
  Object.assign(now, {link: {state: null, connected: false}, sensors: {}, why: null, asked: false, hardwareOff: false, api: 0, confirmed: undefined});
});

describe('StatusBadge', () => {
  it('is not there before the mower said what it does', () => {
    expect(html()).toBe('');
  });

  const tone = () => html().match(/data-status="(\w+)"/)?.[1];
  it("says each state in the overview's words and its colour", () => {
    const said = (state: Partial<State>) => {
      is(state);
      return [tone(), html().match(/<span>(.*?)<\/span>/)?.[1]];
    };
    expect(said({current_state: 'MOWING'})).toEqual(['live', 'Mowing']);
    expect(said({current_state: 'MOWING', current_sub_state: 'PLANNING'})).toEqual(['live', 'The planner is working out the lanes']);
    expect(said({current_state: 'DOCKING'})).toEqual(['live', 'Heading home']);
    expect(said({current_state: 'UNDOCKING'})).toEqual(['live', 'Leaving the dock']);
    expect(said({current_state: 'MANUAL_MOWING'})).toEqual(['live', 'Mowing by hand']);
    expect(said({current_state: 'AREA_RECORDING'})).toEqual(['live', 'Recording an area']);
    expect(said({current_state: 'IDLE', current_sub_state: 'CALIBRATING'})).toEqual(['live', 'Calibration drive running']);
    expect(said({current_state: 'IDLE', current_sub_state: 'ALIGNING'})).toEqual(['live', 'Finding its heading']);
    expect(said({current_state: 'IDLE', current_sub_state: 'SETUP'})).toEqual(['live', 'Setup step running']);
    expect(said({current_state: 'IDLE'})).toEqual(['warn', 'Waiting on the lawn']);
    expect(said({current_state: 'PAUSED'})).toEqual(['warn', 'Paused']);
    expect(said({current_state: 'SETUP'})).toEqual(['warn', 'setup']);
    expect(said({current_state: 'SETUP', current_sub_state: 'PLATFORM'})).toEqual(['warn', 'Choose the mower']);
    expect(said({current_state: 'IDLE', is_charging: 1})).toEqual(['good', 'Charging in the dock']);
    expect(said({current_state: 'MOWING', emergency: 1})).toEqual(['error', 'Emergency']);
    expect(said({current_state: 'SOMETHING_NEW'})).toEqual(['neutral', 'something new']);
  });

  it('has the colour of the overview in every state', () => {
    const states = ['IDLE', 'MOWING', 'DOCKING', 'UNDOCKING', 'PAUSED', 'AREA_RECORDING', 'MANUAL_MOWING', 'SETUP', 'SOMETHING_NEW'];
    now.api = 4;
    for (const current_state of states)
      for (const current_sub_state of ['', 'PLANNING', 'CALIBRATING', 'ALIGNING', 'SETUP', 'DRIVING', 'PLATFORM'])
        for (const emergency of [0, 1])
          for (const is_charging of [0, 1])
            for (const confirmed of [undefined, null, true, false, 'slow'] as const)
              for (const charger of ['Fast Charge', 'Done', 'Not Charging', 'Fault', 'Unknown']) {
                const state = {current_state, current_sub_state, emergency, is_charging};
                is(state);
                now.confirmed = confirmed;
                now.sensors = {om_charge_state: charger};
                const docked = !!is_charging && current_state === 'IDLE';
                const head = headline(state, docked, !!is_charging, chargeOf(charger), undefined, confirmed);
                expect(tone(), JSON.stringify([state, confirmed, charger])).toBe(head.tone);
              }
  });

  it('warns in the dock when MowBite OS saw no charge there', () => {
    is({is_charging: 1});
    now.api = 4;
    now.confirmed = false;
    expect(html()).toContain('data-status="warn"');
    expect(html()).toContain('In the dock, not charging');
  });

  it('asks for the battery level only where the charger tells no state', () => {
    is({is_charging: 1});
    const asks = (state?: string) => {
      now.sensors = state === undefined ? {} : {om_charge_state: state};
      html();
      return now.level;
    };
    expect([asks(), asks('N/A'), asks('Done')]).toEqual([true, true, false]);
  });

  it('asks for the runs only on MowBite OS, idle or for the reason of an emergency stop', () => {
    const asks = (state: Partial<State>, api: number, props = {}) => {
      is(state);
      now.api = api;
      html(props);
      return now.runs;
    };
    expect(asks({}, 4)).toBe(true);
    expect(asks({}, 0)).toBe(false);
    expect(asks({current_state: 'MOWING'}, 4, {reason: true})).toBe(false);
    expect(asks({current_state: 'MOWING', emergency: 1}, 4)).toBe(false);
    expect(asks({current_state: 'MOWING', emergency: 1}, 4, {reason: true})).toBe(true);
  });

  it('goes to the overview and says so', () => {
    is({current_state: 'MOWING'});
    expect(html()).toContain('href="/"');
    expect(html()).toContain('aria-label="Mowing, To the dashboard"');
  });

  it('is no link on a page that drives the mower', () => {
    is({current_state: 'AREA_RECORDING'});
    expect(html({still: true})).toContain('Recording an area');
    expect(html({still: true})).not.toMatch(/<a |href|To the dashboard/);
  });

  it('gives the reason of an emergency stop only where it is asked for', () => {
    is({emergency: 1});
    now.why = ['LIFT'];
    expect(html()).toContain('<span>Emergency</span>');
    expect(now.asked).toBe(false);
    expect(html({reason: true})).toMatch(/<span>Emergency: .+<\/span>/);
  });

  it("isn't an emergency stop while the hardware is off", () => {
    is({emergency: 1});
    now.why = ['LIFT'];
    now.hardwareOff = true;
    expect(html({reason: true})).toContain('<span>Hardware off</span>');
    expect(html()).toContain('data-status="warn"');
  });

  it('is greyed out with an old state, and says since when', () => {
    is({current_state: 'MOWING'});
    expect(html()).not.toContain('stale');
    is({current_state: 'MOWING'}, {connected: false});
    expect(html()).toMatch(/class="[^"]*stale/);
    expect(html()).toMatch(/aria-label="Mowing \(Connection lost, last data at .+\), To the dashboard"/);
    is({current_state: 'MOWING'}, {stale: true});
    expect(html()).toMatch(/class="[^"]*stale/);
    // just back from the background: old, but not lost
    is({current_state: 'MOWING'}, {connected: false, resuming: true});
    expect(html()).toMatch(/class="[^"]*stale/);
    expect(html()).toContain('aria-label="Mowing, To the dashboard"');
  });
});
