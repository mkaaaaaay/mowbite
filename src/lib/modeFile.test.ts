import {beforeEach, describe, expect, it, vi} from 'vitest';
import {MODE_SHORT, modeState, writeMode} from './modeFile';

type Status = Record<string, string> | null;
// the updater: its status and how it takes a mode, each answered when the test says so
const updater = vi.hoisted(() => ({
  load: (() => Promise.resolve(null)) as () => Promise<{status: Record<string, string>} | null>,
  take: (() => Promise.resolve()) as (mode: number) => Promise<void>,
}));
vi.mock('./autoUpdate', async (real) => ({
  ...(await real<typeof import('./autoUpdate')>()),
  loadUpdate: () => updater.load(),
  requestMode: (mode: number) => updater.take(mode),
}));

const state = (status: Status, more: Partial<Parameters<typeof modeState>[0]> = {}) => modeState({status, sent: null, running: 0, kept: false, ...more});
const sent = {before: 'written 100'};
// no updater, one that doesn't say what the file has, and a file that doesn't tell
const UNKNOWN: Status[] = [null, {}, {mode_value: ''}, {mode_value: '-'}, {mode_value: 'other'}];
const BY_HAND = 'After a restart, the mode from mower_params.yaml applies again. Change it there as well: automatic_mode: 2 under mower_logic.';
const BY_HAND_KEPT = 'Right after a restart, the mode from mower_params.yaml applies first. Change it there as well: automatic_mode: 2 under mower_logic.';

describe("OpenMower's mode in mower_params.yaml", () => {
  it('says nothing while the file has the mode it runs in, or nobody changed one', () => {
    expect(state({mode_value: '0'})).toBeNull();
    // (OpenMower starts by hand without one there)
    expect(state({mode_value: 'none'})).toBeNull();
    expect(state({mode_value: '2'}, {running: 2})).toBeNull();
    for (const s of UNKNOWN) expect(state(s)).toBeNull();
  });

  it('says that the file has another one, to be written with a tap', () => {
    for (const [i, mode] of MODE_SHORT.entries())
      expect(state({mode_value: String(i)}, {running: (i + 1) % 3})).toEqual({
        what: 'differs',
        text: `With the current mower_params.yaml, a different mode applies after a restart: ${mode}.`,
      });
    expect(state({mode_value: 'none'}, {running: 1})).toMatchObject({what: 'differs', text: expect.stringContaining('starts by hand')});
    // (written by somebody else since)
    expect(state({mode: 'written 200', mode_value: '1'}, {sent, running: 2})).toMatchObject({what: 'differs'});
  });

  it('says where the change has to go without an updater that writes it', () => {
    for (const s of UNKNOWN) expect(state(s, {sent: {}, running: 2})).toEqual({what: 'byHand', text: BY_HAND});
  });

  it('says that the file only comes first while the app keeps the mode', () => {
    const kept = {running: 2, kept: true};
    expect(state({mode_value: '0'}, kept)).toEqual({
      what: 'differs',
      text: 'With the current mower_params.yaml, a different mode applies first after a restart: starts by hand.',
    });
    for (const s of UNKNOWN) expect(state(s, {...kept, sent: {}})).toEqual({what: 'byHand', text: BY_HAND_KEPT});
    expect(state({mode: 'refused 200 stopped', mode_value: '0'}, {...kept, sent})).toMatchObject({what: 'refused', text: expect.stringContaining(BY_HAND_KEPT)});
    expect(state({mode_value: '2'}, kept)).toBeNull();
  });

  it('waits for the answer to its own request', () => {
    for (const mode of ['written 100', undefined])
      expect(state({...(mode && {mode}), mode_value: '0'}, {sent: {before: mode ?? ''}, running: 2})).toMatchObject({what: 'asked'});
    for (const said of ['written 200', 'same 200'])
      expect(state({mode: said, mode_value: '2'}, {sent, running: 2})).toEqual({what: 'written', text: 'Also saved in mower_params.yaml, so it stays that way after a restart.'});
  });

  it('says why nothing was written, and what to do then', () => {
    expect(state({mode: 'refused 200 not_a_number_now_automatic_mode', mode_value: 'other'}, {sent, running: 2})).toEqual({
      what: 'refused',
      text: `The updater wrote nothing: not a number now automatic mode. ${BY_HAND}`,
    });
    // (put right in the file since)
    expect(state({mode: 'refused 200 stopped', mode_value: '2'}, {sent, running: 2})).toBeNull();
  });

  it('says that the updater did not take it, and what to do then', () => {
    const failed = `Not saved: the updater didn't accept the change. If MowBite or the updater on the mower is older than this app, update it first. ${BY_HAND}`;
    expect(state({mode_value: '0'}, {sent: {failed: true}, running: 2})).toEqual({what: 'refused', text: failed});
    // (put right in the file since)
    expect(state({mode_value: '2'}, {sent: {failed: true}, running: 2})).toBeNull();
  });
});

describe('writing it there', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let status: Status;
  let loads: ((s: {status: Record<string, string>} | null) => void)[];
  const take = vi.fn<(mode: number) => Promise<void>>(async () => {});
  const taken = () => take.mock.calls.map(([mode]) => mode);
  const answer = async () => {
    await tick();
    loads.shift()?.(status && {status});
    await tick();
  };
  beforeEach(() => {
    status = {mode_value: '0'};
    loads = [];
    take.mockReset();
    updater.load = () => new Promise((r) => loads.push(r));
    updater.take = take;
  });

  it('is asked with the line before, only of an updater that says what the file has', async () => {
    status = {mode_value: '0', mode: 'same 100'};
    const asked = writeMode(2);
    await answer();
    expect(await asked).toEqual({before: 'same 100'});
    expect(taken()).toEqual([2]);
    for (status of [null, {}, {mode: 'same 100'}] as Status[]) {
      const none = writeMode(1);
      await answer();
      expect(await none).toEqual({});
    }
    expect(taken()).toEqual([2]);
  });

  it('keeps the order: of two chosen quickly the last one goes there, never the first after it', async () => {
    const first = writeMode(2);
    await tick();
    const second = writeMode(0);
    await answer();
    await answer();
    expect(await first).toEqual({});
    expect(await second).toEqual({before: ''});
    expect(taken()).toEqual([0]);
    // one on its way already: the next after it
    let done = () => {};
    take.mockImplementationOnce(() => new Promise((r) => (done = r)));
    const third = writeMode(1);
    await answer();
    const fourth = writeMode(2);
    await answer();
    expect(taken()).toEqual([0, 1]);
    done();
    await third;
    await answer();
    await fourth;
    expect(taken()).toEqual([0, 1, 2]);
  });

  it('tells when it was not taken, and goes on with the next', async () => {
    take.mockRejectedValueOnce(new Error('failed'));
    const failed = writeMode(2);
    await answer();
    expect(await failed).toEqual({failed: true});
    const next = writeMode(1);
    await answer();
    expect(await next).toEqual({before: ''});
  });
});
