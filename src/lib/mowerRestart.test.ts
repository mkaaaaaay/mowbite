import {beforeEach, describe, expect, it, vi} from 'vitest';
import {clock} from './dates';
import {parseHost, type HostStatus} from './hostOs';
import {mowerRestart, rebootError, rebootMower, rebootWay, settled, type MowerRestart} from './mowerRestart';
import {RPC} from './openmower';
import type {UpdateStatus} from './osUpdate';
import {RpcError} from './rpc';

const sent: string[] = [];
let answer: () => Promise<unknown> = () => Promise.resolve({rebooting: true});
let late: ((a: unknown) => void) | undefined;
vi.mock('./rpc', async (original) => ({
  ...(await original<typeof import('./rpc')>()),
  callCommand: (method: string, _: object, __: number, l?: (a: unknown) => void) => {
    sent.push(method);
    late = l;
    return answer();
  },
}));

const TIMES = {expected_s: 60, guide_after_s: 180, battery_after_s: 1080};
const os = (state: string) => ({os: {state, reason: null, since: 1, restarts: 0, last_crash: null, revision: 'abc'}});
const host = (more: object = {}): HostStatus =>
  parseHost(
    JSON.stringify({schema: 1, online: true, methods: [RPC.hostRestartOs, RPC.hostReboot], ...os('running'), boot_id: 'a', reboot_times: TIMES, reboot_failed: null, ...more}),
  );
const IDLE = {live: true, state: 'IDLE', emergency: false};
const update = (more: Partial<UpdateStatus>) => ({phase: 'idle', components: [], ...more}) as unknown as UpdateStatus;

describe('the restart of the whole mower', () => {
  it('is offered only where the host lists it', () => {
    expect(rebootWay(host(), IDLE, undefined, false)).toBe('open');
    expect(rebootWay(host({methods: [RPC.hostRestartOs]}), IDLE, undefined, false)).toBeNull();
    expect(rebootWay(host({online: false}), IDLE, undefined, false)).toBeNull();
    expect(rebootWay(undefined, IDLE, undefined, false)).toBeNull();
  });

  it('is locked while the mower works or holds an emergency stop, not with MowBite OS off', () => {
    expect(rebootWay(host(), {...IDLE, state: 'MOWING'}, undefined, false)).toBe('locked');
    expect(rebootWay(host(), {...IDLE, emergency: true}, undefined, false)).toBe('locked');
    expect(rebootWay(host(), {...IDLE, live: false}, undefined, false)).toBeNull();
    for (const state of ['stopped', 'down', 'halted']) expect(rebootWay(host(os(state)), {live: false, state: 'MOWING', emergency: true}, undefined, false)).toBe('open');
    for (const state of ['starting', 'updating']) expect(rebootWay(host(os(state)), IDLE, undefined, false)).toBeNull();
  });

  it('goes before an update that waits for its time, not during one, a trial or a firmware', () => {
    const way = (more: Partial<UpdateStatus>) => rebootWay(host(), IDLE, update(more), false);
    expect([way({}), way({phase: 'waiting_gate'})]).toEqual(['open', 'open']);
    for (const phase of ['verifying', 'unpacking', 'switching', 'checking'] as const) expect(way({phase})).toBeNull();
    expect([way({base_trial_hold: true}), way({kernel_trial_hold: true})]).toEqual([null, null]);
    expect(rebootWay(host({trial: true}), IDLE, undefined, false)).toBeNull();
    expect(rebootWay(host(), IDLE, undefined, true)).toBeNull();
  });

  it('turned down is told with its reason', () => {
    const refused = (reason: string, more: object = {}) =>
      rebootError(new RpcError(RPC.hostReboot, -32600, reason, {event: 'UPDATE_REFUSED', reason, message: reason, ...more}));
    const testing = "Not restarted: the mower is still testing a new system. Wait until it's done.";
    for (const state of ['INSTALL_TRIAL', 'BASE_TRIAL', 'KERNEL_TRIAL']) expect(refused('BUSY', {state})).toBe(testing);
    const busy = "Not restarted: the mower is working or MowBite OS is starting, wait until it's idle";
    expect([refused('BUSY', {state: 'MOWING'}), refused('BUSY')]).toEqual([busy, busy]);
    expect(refused('HOLD')).toBe("Not restarted: an update is switching over right now, wait until it's done");
    expect(refused('NO_HOLD')).toBe("Not restarted: MowBite OS couldn't stop the mower, try again in a moment");
    expect(refused('EMERGENCY')).toBe('Not restarted: emergency stop, reset it first');
    expect(refused('SCHEDULED_START', {at: 1793700000})).toBe(`Not restarted: the schedule starts mowing at ${clock(1793700000)}`);
    expect(refused('UNFINISHED')).toBe("Not restarted: an earlier update didn't finish");
    expect(refused('FIRMWARE_LOCKED')).toMatch(/^Not restarted: the new firmware isn't fully tested yet/);
    expect(refused('KERNEL_CRASH')).toBe('Not restarted: the kernel crashed. Restart MowBite OS first.');
    expect(rebootError(new RpcError(RPC.hostReboot, 'timeout', ''))).toBe('The mower did not answer.');
  });
});

describe('what became of it', () => {
  const r: MowerRestart = {boot: 'a', heard: 1_000_000, times: TIMES, failed: null};
  const after = (h: HostStatus, s: number, more: Partial<MowerRestart> = {}) => settled({...r, ...more}, h, r.heard + s);
  const end = (h: HostStatus, s: number, more?: Partial<MowerRestart>) => after(h, s, more)?.end;

  it('is on its way without a word of the host, whatever the time', () => {
    expect(after(host({online: false}), 5000)).toEqual(r);
  });

  it('is back with another start of the mower, once MowBite OS runs or stays off', () => {
    expect(end(host({boot_id: 'b', ...os('starting')}), 50)).toBeUndefined();
    for (const state of ['running', 'stopped', 'down', 'halted']) expect(end(host({boot_id: 'b', ...os(state)}), 60)).toBe('back');
  });

  it('is over for good once it is back: MowBite OS started by hand later is no restart of the mower', () => {
    expect(end(host({boot_id: 'b', ...os('starting')}), 2000, {end: 'back'})).toBe('back');
    expect(end(host({online: false}), 2000, {end: 'back'})).toBe('back');
  });

  it("didn't happen while the same start answers after its time, until another one does", () => {
    expect([end(host(), 2), end(host(), 179), end(host(), 180)]).toEqual([undefined, undefined, 'stayed']);
    // without the connection too, it doesn't wait again
    expect(end(host({online: false}), 5000, {end: 'stayed'})).toBe('stayed');
    expect(end(host({boot_id: 'b'}), 5000, {end: 'stayed'})).toBe('back');
  });

  it('is told as failed by the host itself', () => {
    const failed = {reboot_failed: {t: 7, error: 'exit code 1'}};
    expect(after(host(failed), 3)).toBeNull();
    // the one before, still in the status that came last
    expect(end(host(failed), 3, {failed: 7})).toBeUndefined();
    expect(after(host(failed), 3, {failed: 7})).not.toBeNull();
  });
});

describe('sent from here', () => {
  beforeEach(() => {
    sent.length = 0;
    mowerRestart.set(null);
    answer = () => Promise.resolve({rebooting: true});
  });

  it('is kept once the mower took it, with its start and times', async () => {
    await rebootMower(host({reboot_failed: {t: 7, error: 'x'}}));
    expect(sent).toEqual([RPC.hostReboot]);
    expect(mowerRestart.get()).toEqual({boot: 'a', heard: expect.any(Number), times: TIMES, failed: 7});
  });

  it('is not kept when turned down or without an answer, one that comes late still counts', async () => {
    const no = new RpcError(RPC.hostReboot, 'timeout', '');
    answer = () => Promise.reject(no);
    await expect(rebootMower(host())).rejects.toBe(no);
    expect(mowerRestart.get()).toBeNull();
    late!(new RpcError(RPC.hostReboot, -32600, 'no', {reason: 'BUSY'}));
    expect(mowerRestart.get()).toBeNull();
    late!({rebooting: true});
    expect(mowerRestart.get()).toMatchObject({boot: 'a'});
  });
});
