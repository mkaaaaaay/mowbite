import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

const sent = vi.hoisted(() => ({
  calls: [] as {method: string; params: Record<string, unknown>; timeout: number}[],
  answer: (() => Promise.resolve({})) as (method: string) => Promise<unknown>,
}));
const link = vi.hoisted(() => ({live: true, state: null as Record<string, unknown> | null}));

vi.mock('@/hooks/useMowerActions', () => ({COMMAND_MS: 10000}));
vi.mock('@/hooks/useMowerState', () => ({liveNow: () => link.live, stateNow: () => link.state}));
vi.mock('./rpc', async (real) => {
  const call = (method: string, params: Record<string, unknown>, timeout: number) => {
    sent.calls.push({method, params, timeout});
    return sent.answer(method);
  };
  return {...(await real<typeof import('./rpc')>()), callCommand: call, callStop: call};
});

const doc = Object.assign(new EventTarget(), {hidden: false});
const win = new EventTarget();
vi.stubGlobal('document', doc);
vi.stubGlobal('window', win);

const {RpcError} = await import('./rpc');
const {ALIVE_MS, bladeOff, heldBlade, holdBlade, letGoBlade, onHeldChange} = await import('./manualHold');
const {MANUAL, MANUAL_MOWING} = await import('./manualMowing');

const lease = (token = 't1') => ({token, lease_s: 2, idle_s: 30, max_forward: 0.3, max_reverse: 0.12});
const methods = () => sent.calls.map((c) => c.method);
const alives = () => sent.calls.filter((c) => c.method === MANUAL.alive).length;
const refused = (reason: string) => new RpcError(MANUAL.alive, -32600, reason, {event: 'MANUAL_MOWING_REFUSED', reason});

beforeEach(() => {
  vi.useFakeTimers();
  sent.calls = [];
  sent.answer = () => Promise.resolve({});
  link.live = true;
  link.state = {current_state: MANUAL_MOWING, emergency: 0};
  doc.hidden = false;
});

afterEach(() => {
  letGoBlade();
  vi.useRealTimers();
});

describe("this device's hold on the blade of mowing by hand", () => {
  it('says it is there at once and every half second, with the token and the lease as the wait', () => {
    holdBlade(lease());
    expect(sent.calls).toEqual([{method: MANUAL.alive, params: {client: 'app', token: 't1'}, timeout: 2000}]);
    vi.advanceTimersByTime(ALIVE_MS * 4);
    expect(alives()).toBe(5);
    expect(heldBlade()?.max_forward).toBe(0.3);
  });

  it('lets go and sends blade off the moment the page is hidden', () => {
    holdBlade(lease());
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(methods().at(-1)).toBe(MANUAL.bladeOff);
    expect(heldBlade()).toBeNull();
    vi.advanceTimersByTime(ALIVE_MS * 6);
    expect(alives()).toBe(1);
  });

  it('lets go and sends blade off when the page goes away', () => {
    holdBlade(lease());
    win.dispatchEvent(new Event('pagehide'));
    expect(methods()).toEqual([MANUAL.alive, MANUAL.bladeOff]);
    expect(heldBlade()).toBeNull();
  });

  it.each([
    ['the state is old', () => void (link.live = false)],
    ['the mower left the mode', () => void (link.state = {current_state: 'IDLE', emergency: 0})],
    ['an emergency stop', () => void (link.state = {current_state: MANUAL_MOWING, emergency: 1})],
    ['no state at all', () => void (link.state = null)],
  ])('lets go and sends blade off on %s instead of saying it is there', (_, change) => {
    holdBlade(lease());
    change();
    vi.advanceTimersByTime(ALIVE_MS);
    expect(methods()).toEqual([MANUAL.alive, MANUAL.bladeOff]);
    vi.advanceTimersByTime(ALIVE_MS * 6);
    expect(alives()).toBe(1);
  });

  it('never starts saying it is there on a hidden page', () => {
    doc.hidden = true;
    holdBlade(lease());
    expect(methods()).toEqual([MANUAL.bladeOff]);
    expect(heldBlade()).toBeNull();
  });

  it('stops without blade off when the mower turned alive down: the blade is off for this token already', async () => {
    sent.answer = (m) => (m === MANUAL.alive ? Promise.reject(refused('BLADE_TOKEN_EXPIRED')) : Promise.resolve({}));
    holdBlade(lease());
    await vi.advanceTimersByTimeAsync(0);
    expect(heldBlade()).toBeNull();
    await vi.advanceTimersByTimeAsync(ALIVE_MS * 6);
    expect(methods()).toEqual([MANUAL.alive]);
  });

  it('lets go and sends blade off on any other answer that is an error', async () => {
    sent.answer = (m) => (m === MANUAL.alive ? Promise.reject(new RpcError(MANUAL.alive, -32601, 'Method not found')) : Promise.resolve({}));
    holdBlade(lease());
    await vi.advanceTimersByTimeAsync(0);
    expect(heldBlade()).toBeNull();
    expect(methods()).toEqual([MANUAL.alive, MANUAL.bladeOff]);
  });

  it('goes on when one gets no answer in time: the mower decides', async () => {
    sent.answer = (m) => (m === MANUAL.alive ? Promise.reject(new RpcError(MANUAL.alive, 'timeout', 'timed out')) : Promise.resolve({}));
    holdBlade(lease());
    await vi.advanceTimersByTimeAsync(ALIVE_MS * 2);
    expect(heldBlade()?.token).toBe('t1');
    expect(alives()).toBe(3);
  });

  it("keeps a newer hold when an older token's alive is turned down", async () => {
    let refuse: (e: unknown) => void = () => {};
    sent.answer = (m) => (m === MANUAL.alive ? new Promise((_, no) => (refuse = no)) : Promise.resolve({}));
    holdBlade(lease('old'));
    const old = refuse;
    holdBlade(lease('new'));
    old(refused('BLADE_TOKEN_EXPIRED'));
    await vi.advanceTimersByTimeAsync(0);
    expect(heldBlade()?.token).toBe('new');
  });

  it('holds once: a second blade on takes the place of the first', () => {
    holdBlade(lease('a'));
    holdBlade(lease('b'));
    sent.calls = [];
    vi.advanceTimersByTime(ALIVE_MS);
    expect(sent.calls.map((c) => c.params.token)).toEqual(['b']);
  });

  it('blade off from this device ends its hold before it goes out', () => {
    holdBlade(lease());
    void bladeOff();
    expect(methods()).toEqual([MANUAL.alive, MANUAL.bladeOff]);
    expect(heldBlade()).toBeNull();
    vi.advanceTimersByTime(ALIVE_MS * 6);
    expect(alives()).toBe(1);
  });

  it('letting go without a hold sends nothing', () => {
    letGoBlade();
    expect(sent.calls).toEqual([]);
  });

  it('tells who listens when it holds and when it lets go', () => {
    const heard = vi.fn();
    const stop = onHeldChange(heard);
    holdBlade(lease());
    letGoBlade();
    stop();
    holdBlade(lease());
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
