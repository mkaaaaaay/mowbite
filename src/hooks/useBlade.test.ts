import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

type Handler = (payload: Buffer, topic: string, retained: boolean) => void;
const mower = vi.hoisted(() => ({
  live: true,
  connected: true,
  info: undefined as undefined | null | {name: string},
  kept: null as boolean | null,
  sent: [] as [string, string][],
  topics: {} as Record<string, unknown>,
  // who listens, in order
  asked: [] as string[],
  // answers while the off is still being sent, like the demo mower
  answer: null as (() => void) | null,
  hidden: false,
}));
vi.mock('@/lib/mqttClient', () => ({
  onTopic: (topic: string, handler: unknown) => {
    mower.asked.push(topic);
    mower.topics[topic] = handler;
    return () => {};
  },
  withPrefix: (t: string) => `om/${t}`,
  getMqttClient: () => ({
    get connected() {
      return mower.connected;
    },
    publish: (topic: string, payload: string) => {
      mower.sent.push([topic, payload]);
      if (mower.sent.length < 50) mower.answer?.();
    },
  }),
}));
const PAGES = vi.hoisted(() => "the pages' store");
vi.mock('@/hooks/useMowerActions', () => ({keepActions: () => void mower.asked.push(PAGES)}));
vi.mock('@/hooks/useMowerState', () => ({
  liveNow: () => mower.live,
  stateFrom: (text: string) => JSON.parse(text),
}));
vi.mock('@/lib/mowerOs', () => ({knownSystemInfo: () => mower.info, isMowbiteOs: (i: {name: string} | null | undefined) => i?.name === 'MowBite OS'}));
vi.mock('@/lib/mowers', () => ({keptOs: () => mower.kept, mowerKey: (k: string) => `${k} m1`}));

const OFF = 'mower_logic:area_recording/stop_manual_mowing';
const say = (topic: string, text: string, retained = false) => (mower.topics[topic] as Handler)(Buffer.from(text), topic, retained);
const list = (enabled: 0 | 1 | null, retained = false) =>
  say('actions/json', JSON.stringify(enabled === null ? [] : [{action_id: OFF, action_name: 'Stop', enabled}]), retained);
// what went to the mower itself
const actions = () => mower.sent.filter(([t]) => t === 'om/action');
const state = (emergency: 0 | 1, mode = 'AREA_RECORDING', retained = false) =>
  say('robot_state/json', JSON.stringify({current_state: mode, emergency, pose: {}}), retained);

let session: Record<string, string>;
let blade: typeof import('./useBlade');
let keepOf: typeof import('@/lib/bladeKeep').bladeKeep;
async function open() {
  // (a page that's gone sends nothing any more)
  vi.clearAllTimers();
  vi.resetModules();
  mower.topics = {};
  mower.asked = [];
  blade = await import('./useBlade');
  keepOf = (await import('@/lib/bladeKeep')).bladeKeep;
  blade.watchBlade();
}

beforeEach(async () => {
  vi.useFakeTimers({now: 1_000_000});
  session = {};
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => session[k] ?? null,
    setItem: (k: string, v: string) => void (session[k] = v),
    removeItem: (k: string) => void delete session[k],
  });
  Object.assign(mower, {live: true, connected: true, info: null, kept: null, sent: [], answer: null, hidden: false});
  vi.stubGlobal('document', {
    get hidden() {
      return mower.hidden;
    },
  });
  await open();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('switching the blade off by itself', () => {
  it('goes out at once and again every 2 s between the states, only ever as off', () => {
    list(1);
    state(0);
    state(1);
    expect(mower.sent).toEqual([['om/action', OFF]]);
    vi.advanceTimersByTime(1990);
    expect(mower.sent).toHaveLength(1);
    vi.advanceTimersByTime(10);
    expect(mower.sent).toHaveLength(2);
    state(0);
    vi.advanceTimersByTime(4000);
    expect(mower.sent).toHaveLength(4);
    list(0);
    state(0);
    vi.advanceTimersByTime(10_000);
    expect(mower.sent).toEqual(Array(4).fill(['om/action', OFF]));
    expect(blade.bladeMust()).toBe(false);
  });

  it('waits for the connection and a fresh state, then goes on at once', () => {
    list(1);
    state(0);
    mower.live = false;
    state(1);
    vi.advanceTimersByTime(8000);
    expect(mower.sent).toEqual([]);
    mower.live = true;
    state(0);
    expect(mower.sent).toHaveLength(1);
  });

  it('a state the broker kept confirms nothing and is no sign of the mower', () => {
    list(1);
    state(1);
    list(0);
    state(1, 'AREA_RECORDING', true);
    for (let i = 0; i < 3; i++) state(0, 'IDLE', true);
    expect(blade.bladeMust()).toBe(true);
    state(1);
    expect(blade.bladeMust()).toBe(false);
  });

  it('goes out once to a mower that answers at once', () => {
    list(1);
    state(0);
    mower.answer = () => {
      list(0);
      state(1);
    };
    state(1);
    vi.advanceTimersByTime(10_000);
    expect(mower.sent).toHaveLength(1);
    expect(blade.bladeMust()).toBe(false);
  });

  it('a text that is no list or state changes nothing', () => {
    list(1);
    say('actions/json', '{"broken"');
    say('actions/json', '{}');
    say('robot_state/json', '{"broken"');
    state(1);
    expect(blade.bladeMust()).toBe(true);
    expect(mower.sent).toHaveLength(1);
  });

  it('also while the mower has not said what it runs', () => {
    mower.info = undefined;
    list(1);
    state(1);
    expect(mower.sent).toHaveLength(1);
  });

  it('never on MowBite OS, known now or from the last time', () => {
    mower.info = {name: 'MowBite OS'};
    list(1);
    state(1);
    mower.info = undefined;
    mower.kept = true;
    state(1);
    vi.advanceTimersByTime(5000);
    expect(mower.sent).toEqual([]);
    expect(blade.bladeMust()).toBe(false);
  });

  it("not on MowBite OS with its own names either, before it has said what it runs", () => {
    mower.info = undefined;
    say('actions/json', JSON.stringify([{action_id: 'recording.ring_start', action_name: 'Start', enabled: 1}]));
    state(1);
    expect(mower.sent).toEqual([]);
  });

  it('a mower that turns out to run MowBite OS gets no more of them', () => {
    mower.info = undefined;
    list(null);
    state(1);
    expect(mower.sent).toHaveLength(1);
    mower.info = {name: 'MowBite OS'};
    vi.advanceTimersByTime(10_000);
    expect(mower.sent).toHaveLength(1);
    expect(blade.bladeMust()).toBe(false);
  });
});

describe('the list of actions', () => {
  it("is kept for the pages before the watch listens for it, the broker's kept one comes once", () => {
    const pages = mower.asked.indexOf(PAGES);
    expect(pages).toBeGreaterThanOrEqual(0);
    expect(pages).toBeLessThan(mower.asked.indexOf('actions/json'));
  });
});

describe('the page that switched the blade on', () => {
  const mowing = () => {
    list(0);
    state(0);
    blade.bladeStart(() => {});
    list(1);
    state(0);
  };

  it('switches it off once it is back after more than 6 s, not before', () => {
    mowing();
    vi.advanceTimersByTime(6000);
    state(0);
    expect(actions()).toEqual([]);
    vi.advanceTimersByTime(6001);
    state(0);
    expect(actions()).toEqual([['om/action', OFF]]);
  });

  it('stays that page when it is loaded again, another one is not', async () => {
    mowing();
    await open();
    vi.advanceTimersByTime(7000);
    list(1, true);
    state(0);
    expect(actions()).toHaveLength(1);

    mower.sent = [];
    session = {};
    await open();
    list(1, true);
    state(0);
    vi.advanceTimersByTime(7000);
    state(0);
    expect(actions()).toEqual([]);
  });

  it('is not told by a start that was held back', () => {
    list(0);
    state(0);
    mower.live = false;
    blade.bladeStart(() => {});
    mower.live = true;
    list(1);
    vi.advanceTimersByTime(7000);
    state(0);
    expect(actions()).toEqual([]);
  });

  it('works without storage', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    await open();
    mowing();
    vi.advanceTimersByTime(6001);
    state(0);
    expect(actions()).toHaveLength(1);
  });
});

describe('the word of the page that switched the blade on (docker/bladewatch.awk)', () => {
  const ON = 'mower_logic:area_recording/start_manual_mowing';
  const start = () => blade.bladeStart(() => void mower.sent.push(['om/action', ON]));
  const words = () => mower.sent.filter(([t]) => t === 'om/mowbite/blade/keep').map(([, id]) => id);
  // seconds go by with a state each
  const seconds = (n: number, emergency: 0 | 1 = 0, mode = 'AREA_RECORDING') => {
    for (let i = 0; i < n; i++) {
      vi.advanceTimersByTime(1000);
      state(emergency, mode);
    }
  };
  beforeEach(() => {
    list(0);
    state(0);
  });

  it('goes out right before the start, right after it and every second', () => {
    start();
    const [[t1, id], second, [t3, after]] = mower.sent;
    expect([t1, second, t3, after]).toEqual(['om/mowbite/blade/keep', ['om/action', ON], 'om/mowbite/blade/keep', id]);
    list(1);
    seconds(10);
    expect(words()).toEqual(Array(12).fill(id));
    expect(mower.sent.filter(([t]) => t === 'om/action')).toHaveLength(1);
  });

  it('has a new id for each start', () => {
    start();
    list(1);
    list(0);
    start();
    expect(new Set(words()).size).toBe(2);
  });

  it('never from a page that did not switch it on, nor on MowBite OS or without a fresh state', () => {
    list(1);
    seconds(5);
    expect(words()).toEqual([]);
    mower.live = false;
    start();
    expect(words()).toEqual([]);
    mower.live = true;
    mower.info = {name: 'MowBite OS'};
    start();
    seconds(5);
    expect(words()).toEqual([]);
    // (the start itself goes out either way, what holds it back is told there)
    expect(mower.sent.filter(([, a]) => a === ON)).toHaveLength(2);
  });

  it.each([
    ['the page hidden', () => void (mower.hidden = true)],
    ['an emergency stop', () => state(1)],
    ['the off the mower tells', () => list(0)],
    ['its own off', () => keepOf.stop()],
  ])('is over for good with %s', (_, end) => {
    start();
    list(1);
    seconds(3);
    end();
    vi.advanceTimersByTime(1000);
    const n = words().length;
    mower.hidden = false;
    list(1);
    seconds(5);
    expect(words()).toHaveLength(n);
  });

  it('is over with the mode', () => {
    start();
    list(1);
    seconds(3);
    seconds(1, 0, 'IDLE');
    const n = words().length;
    seconds(10, 0, 'IDLE');
    seconds(3);
    expect(words()).toHaveLength(n);
  });

  it('pauses without a fresh state and goes on within 6 s, not later', () => {
    start();
    list(1);
    seconds(2);
    const n = words().length;
    mower.live = false;
    vi.advanceTimersByTime(4000);
    expect(words()).toHaveLength(n);
    mower.live = true;
    seconds(1);
    expect(words()).toHaveLength(n + 1);
    mower.live = false;
    vi.advanceTimersByTime(7000);
    mower.live = true;
    seconds(5);
    expect(words()).toHaveLength(n + 1);
  });

  it('knows the blade the container switched off by the id, only its own, until the next start', () => {
    const taken = (id: string) => say('mowbite/blade/off', JSON.stringify({id}), true);
    start();
    list(1);
    taken('someone-elses');
    expect(blade.bladeTaken()).toBe(false);
    taken(words()[0]);
    expect(blade.bladeTaken()).toBe(true);
    start();
    expect(blade.bladeTaken()).toBe(false);
  });

  it('also after the page was loaded again, not after it was left', async () => {
    start();
    const id = words()[0];
    await open();
    blade.watchTaken();
    say('mowbite/blade/off', JSON.stringify({id}), true);
    expect(blade.bladeTaken()).toBe(true);
    seconds(3);
    expect(words()).toHaveLength(2);
    blade.bladeLeft();
    expect(blade.bladeTaken()).toBe(false);
  });
});
