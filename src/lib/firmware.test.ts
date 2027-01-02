import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {demoUpdates} from './demo/update';
import {firmwareSteps, heldFor, lockWays, offers, parseFirmware, type BoardFirmware, type Firmware, type FirmwareJob} from './firmware';
import {RPC, TOPIC} from './openmower';

const board = (id: string, more: Partial<BoardFirmware> = {}): BoardFirmware => ({board: id, running: '1.0.0', offered: null, missing: false, ...more});
const job = (more: Partial<FirmwareJob>): FirmwareJob => ({board: 'cutter', to: '2.1.0', phase: 'write', percent: null, round: null, reason: null, ends_at: null, ...more});
const told = (more: object) => JSON.stringify({boards: [], job: null, locked: null, last: null, ...more});

describe('what the mower says', () => {
  it('lists the boards as drive, blade, GPS, then the ones it does not know', () => {
    const f = parseFirmware(told({boards: ['new', 'rtk', 'cutter', 'chassis'].map((b) => board(b))}));
    expect(f.boards.map((b) => b.board)).toEqual(['chassis', 'cutter', 'rtk', 'new']);
  });
  it('is held by any lock, whatever is in it', () => {
    expect(parseFirmware(told({locked: {}})).locked).toEqual({board: null, reason: null});
    expect(parseFirmware(told({locked: true})).locked).toEqual({board: null, reason: null});
    expect(parseFirmware(told({})).locked).toBeNull();
  });
  it('tells one called off from one refused', () => {
    const last = (reason: string) => parseFirmware(told({last: {board: 'cutter', from: '1.0.0', to: '2.0.0', result: 'refused', reason, t: 5}})).last;
    expect(last('ABORTED')).toEqual({board: 'cutter', result: 'aborted', reason: 'ABORTED', t: 5});
    expect(last('NOT_CHARGING')).toEqual({board: 'cutter', result: 'refused', reason: 'NOT_CHARGING', t: 5});
    expect(parseFirmware(told({last: {result: 'new', t: 5}})).last).toBeNull();
  });
  it('without boards is none', () => expect(() => parseFirmware('{}')).toThrow());
  it('has a step for each phase of the contract', () => {
    const api = JSON.parse(readFileSync(join(__dirname, 'os-api.schema.json'), 'utf8'));
    const phases: string[] = api.$defs['firmware.get.result'].properties.job.properties.phase.enum;
    const at = Object.fromEntries(
      phases.map((phase) => {
        const {steps, now} = firmwareSteps(job({phase}));
        return [phase, steps[now]];
      }),
    );
    expect(at).toEqual({
      gate: 'gate', stopping: 'write', connect: 'write', write: 'write', verify: 'write',
      start: 'restart', wait: 'restart', starting: 'restart', stop_test: 'stop', check: 'check',
    });
  });
});

describe('the steps', () => {
  const steps = (more: Partial<FirmwareJob>) => firmwareSteps(job(more)).steps;
  it('test STOP after the drive and the blade, positions after the GPS', () => {
    expect(steps({})).toEqual(['gate', 'write', 'restart', 'stop', 'check']);
    expect(steps({board: 'rtk'})).toEqual(['gate', 'write', 'restart', 'positions', 'check']);
  });
  it('write nothing when only the test runs, both tests where the board is not known', () => {
    for (const phase of ['stopping', 'connect', 'starting']) expect(firmwareSteps(job({board: null, to: null, phase}))).toEqual({steps: ['restart', 'stop', 'positions', 'check'], now: 0});
    expect(steps({to: null, phase: 'stop_test'})).toEqual(['restart', 'stop', 'check']);
  });
  it('have the test the mower asks for, also one not expected for the board', () => {
    expect(firmwareSteps(job({phase: 'check', reason: 'NO_POSITION'}))).toEqual({steps: ['gate', 'write', 'restart', 'stop', 'positions', 'check'], now: 4});
    expect(firmwareSteps(job({board: 'rtk', phase: 'stop_test'})).steps).toContain('stop');
  });
});

describe('the ways on for a mower held', () => {
  const file = [board('chassis', {offered: '1.0.0'}), board('cutter', {offered: '2.1.0', running: null}), board('rtk', {offered: '5.1.0'})];
  const ways = (locked: Firmware['locked'], boards = file) => {
    const w = lockWays({boards, locked});
    return {...w, write: w.write?.board ?? null};
  };
  it('only the test again when that ran out of time, also where the board is not known', () => {
    for (const b of ['cutter', null])
      for (const reason of ['STOP_TEST', 'NO_POSITION']) expect(ways({board: b, reason})).toEqual({say: [reason], pick: false, test: true, write: null});
  });
  it('the board named written again for any other reason, one this app does not know too', () => {
    for (const reason of ['WRITE_FAILED', 'BOARD_SILENT', 'INTERNAL', 'NEW']) expect(ways({board: 'cutter', reason})).toEqual({say: [reason], pick: false, test: false, write: 'cutter'});
  });
  it('one picked where the board is not known, both ways without a reason', () => {
    expect(ways({board: null, reason: 'WRITE_FAILED'})).toEqual({say: [], pick: true, test: false, write: null});
    expect(ways({board: null, reason: null})).toEqual({say: ['FIRMWARE_LOCKED'], pick: true, test: true, write: null});
    expect(ways({board: 'cutter', reason: null})).toEqual({say: ['FIRMWARE_LOCKED'], pick: false, test: true, write: 'cutter'});
  });
  it('says when there is nothing to write', () => {
    expect(ways({board: 'cutter', reason: 'WRITE_FAILED'}, [board('cutter')])).toEqual({say: ['NO_FIRMWARE'], pick: false, test: false, write: null});
    expect(ways({board: null, reason: 'WRITE_FAILED'}, [board('cutter')])).toEqual({say: ['NO_FIRMWARE'], pick: true, test: false, write: null});
    expect(ways({board: 'cutter', reason: null}, [])).toEqual({say: ['FIRMWARE_LOCKED', 'NO_FIRMWARE'], pick: false, test: true, write: null});
  });
  it('is no update to install', () => {
    const f = {boards: file, job: null, locked: null, last: null};
    expect(offers(f)).toHaveLength(3);
    expect(offers({...f, locked: {board: null, reason: null}})).toEqual([]);
    expect(offers(null)).toEqual([]);
  });
});

it('says on the overview what the mower is held for', () => {
  const held = (j: Partial<FirmwareJob> | null, locked: Firmware['locked'] = {board: 'cutter', reason: null}) => heldFor({boards: [], job: j && job(j), locked, last: null});
  expect(held({phase: 'gate'}, null)).toBeNull();
  expect(held(null)).toBe('locked');
  expect(held({phase: 'write'})).toBe('busy');
  expect(held({phase: 'stop_test'})).toBe('stop');
  expect(held({phase: 'stop_test', reason: 'EMERGENCY'})).toBe('reset');
  expect(held({phase: 'check', reason: 'NO_POSITION'})).toBe('outdoors');
  expect(held({phase: 'check'})).toBe('busy');
});

describe('the demo mower', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const open = (flags: object) => {
    vi.stubGlobal('window', {...flags});
    let emergency = false;
    const said: Firmware[] = [];
    const demo = demoUpdates((topic, text) => topic === TOPIC.hostFirmware && said.push(parseFirmware(text)), {emergency: () => emergency, changed: () => {}});
    return {demo, said, now: () => said[said.length - 1], stop: (on: boolean) => void (emergency = on)};
  };
  it('writes a board, waits for the reset and for STOP, and lets go', () => {
    const {demo, now, stop} = open({mowbiteDemoBoardFirmware: true});
    expect(() => demo.methods[RPC.firmwareUpdate]({board: 'cutter'})).toThrow();
    stop(true);
    demo.methods[RPC.firmwareUpdate]({board: 'cutter', confirm: true});
    expect(() => demo.methods[RPC.updateStart]({component: 'os'})).toThrow('an update runs');
    vi.advanceTimersByTime(6000);
    expect(now().job).toMatchObject({phase: 'stop_test', reason: 'EMERGENCY'});
    // pressed before the reset doesn't count
    demo.firmware!.stopPressed();
    vi.advanceTimersByTime(3000);
    expect(now().job).toMatchObject({phase: 'stop_test'});
    stop(false);
    vi.advanceTimersByTime(600);
    demo.firmware!.stopPressed();
    vi.advanceTimersByTime(3000);
    expect(now()).toMatchObject({job: null, locked: null, last: {board: 'cutter', result: 'done'}});
    expect(now().boards.find((b) => b.board === 'cutter')).toMatchObject({running: '2.1.0', offered: null});
  });
  it('stays held when the test runs out, and is called off before the writing only', () => {
    const {demo, now} = open({mowbiteDemoBoardFirmware: true, mowbiteDemoBoardFirmwareFails: 'STOP_TEST'});
    demo.methods[RPC.firmwareUpdate]({board: 'cutter', confirm: true});
    vi.advanceTimersByTime(1000);
    expect(() => demo.methods[RPC.updateAbort]({})).toThrow();
    vi.advanceTimersByTime(6000);
    expect(now()).toMatchObject({job: null, locked: {board: 'cutter', reason: 'STOP_TEST'}, last: {result: 'failed'}});
    expect(demo.firmware!.held()).toBe(true);
  });
});
