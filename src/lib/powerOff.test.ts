import {describe, expect, it} from 'vitest';
import {parseHost, type HostStatus} from './hostOs';
import {followed, maybeInDock, powerOffFailed, powerOffStage, powerOffWay, type PowerOff} from './powerOff';

const TIMES = {expected_s: 60, guide_after_s: 180, battery_after_s: 1080};
const status = (more: object = {}) =>
  parseHost(JSON.stringify({online: true, methods: ['host.reboot', 'host.power_off'], boot_id: 'a', reboot_times: TIMES, os: {state: 'running', reason: null, since: 1, restarts: 0, last_crash: null, revision: 'r'}, ...more}));
const kept = (more: Partial<PowerOff> = {}): PowerOff => ({boot: 'a', step: 'off', drove: false, ...more});

describe('the mower switching itself off', () => {
  it('is followed from the host, and that it drove out stays known', () => {
    const leaving = followed(null, status({power_off: {step: 'leaving', since: 1}}));
    expect(leaving).toEqual({boot: 'a', step: 'leaving', drove: true});
    expect(followed(leaving, status({power_off: {step: 'leaving', since: 1}}))).toBe(leaving);
    expect(followed(leaving, status({power_off: {step: 'off', since: 2}}))).toEqual({boot: 'a', step: 'off', drove: true});
    expect(followed(null, status({power_off: {step: 'off', since: 2}}))).toEqual({boot: 'a', step: 'off', drove: false});
  });

  it('is over with another start, called off or gone wrong', () => {
    expect(followed(kept(), status({boot_id: 'b'}))).toBeNull();
    expect(followed(kept(), parseHost('{"online": false}'))).toEqual(kept());
    const failed = (reason: string | null) => status({power_off_failed: {t: 5, error: 'x', reason}});
    expect(followed(kept({step: 'leaving'}), failed('STOPPED'))?.end).toBe('canceled');
    expect(followed(kept(), failed(null))?.end).toBe('failed');
    expect(followed(null, failed('STOPPED'))).toBeNull();
    // the next try starts anew
    expect(followed(kept({end: 'failed', drove: true}), status({power_off: {step: 'off', since: 9}}))).toEqual(kept());
  });

  it('is called off only where it was seen to go off and is gone since', () => {
    const on = {connected: true, unreachable: false};
    const lost = {connected: false, unreachable: false};
    expect(powerOffStage(kept({step: 'leaving'}), status(), on)).toBe('leaving');
    expect(powerOffStage(kept({step: 'leaving'}), status(), lost)).toBeNull();
    expect(powerOffStage(kept(), status(), on)).toBe('stopping');
    expect(powerOffStage(kept(), status(), lost)).toBe('off');
    expect(powerOffStage(kept(), parseHost('{"online": false}'), on)).toBe('off');
    // opened anew: not before the mower counts as unreachable
    expect(powerOffStage(kept(), undefined, lost)).toBeNull();
    expect(powerOffStage(kept(), undefined, {connected: false, unreachable: true})).toBe('off');
    expect(powerOffStage(kept({end: 'failed'}), status(), lost)).toBeNull();
  });
});

describe('how switching off is offered', () => {
  const mower = {live: true, state: 'IDLE', emergency: false, charging: false};
  const way = (h: HostStatus, m = {}, methods: string[] = []) => powerOffWay(h, new Set(methods), {...mower, ...m}, undefined, false);
  it('only by a host that has it, idle and without an emergency stop', () => {
    expect(way(status({methods: ['host.reboot']}))).toBeNull();
    expect(way(status())).toBe('open');
    expect(way(status(), {state: 'MOWING'})).toBe('locked');
    expect(way(status(), {emergency: true})).toBe('locked');
    expect(way(status({os: {state: 'stopped', reason: null, since: 1, restarts: 0, last_crash: null, revision: 'r'}}))).toBe('stopped');
  });
  it('in the dock only where it drives out first', () => {
    expect(way(status(), {charging: true})).toBe('dock');
    expect(way(status(), {charging: true}, ['undocking.start'])).toBe('open');
  });
});

it('warns of a dock without power near it or without a position', () => {
  const dock = {x: 1, y: 1};
  expect(maybeInDock(true, dock, dock)).toBe(false);
  expect(maybeInDock(false, {x: 1.2, y: 1}, dock)).toBe(true);
  expect(maybeInDock(false, {x: 2, y: 1}, dock)).toBe(false);
  expect(maybeInDock(false, null, dock)).toBe(true);
  expect(maybeInDock(false, {x: 9, y: 9}, undefined)).toBe(true);
});

it('says why it stays on, without a known reason nothing', () => {
  expect(powerOffFailed({reason: 'NOT_RUNNING'})).toBe("Couldn't turn off: MowBite OS isn't running. Restart it first.");
  expect(powerOffFailed({reason: 'EMERGENCY'})).toMatch(/^Couldn't turn off: ./);
  expect(powerOffFailed({reason: null})).toBeNull();
  expect(powerOffFailed({reason: 'SOMETHING_NEW'})).toBeNull();
});
