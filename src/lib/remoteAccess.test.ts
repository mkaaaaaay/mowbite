import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {AwayAddress} from './away';
import type {RemoteAccess} from './remoteAccess';

// what the mower keeps on mowbite/host/remote and answers, and what goes out to it
let hear: (r: Partial<RemoteAccess>) => void;
let sent: [string, object, number][];
let answer: (method: string) => unknown;
let opened: unknown[][];
let connected: boolean;
// what was held back for a page being drawn
let pass: () => void;
const off = {available: true, enabled: false, state: 'off', reason: null, name: null, address: null, expires: null, port: 9002} as const;
const waits = {...off, enabled: true, state: 'needs_login'} as const;
const NOW = 1_800_000_000;
const on = {...off, enabled: true, state: 'on', name: 'mowbite.tail1234.ts.net', address: '100.101.102.103', expires: NOW + 180 * 86400} as const;
const PAGE = 'https://login.tailscale.com/a/1b2c3d';

class Unanswered extends Error {
  code = 'timeout';
}

async function load() {
  vi.resetModules();
  vi.doMock('./rpc', () => ({
    callCommand: async (method: string, params: object, ms: number) => {
      sent.push([method, params, ms]);
      return answer(method);
    },
    RpcError: Unanswered,
  }));
  vi.doMock('./mqttClient', async () => {
    const {topicStore} = await vi.importActual<typeof import('./mqttClient')>('./mqttClient');
    return {
      getMqttClient: () => ({connected}),
      passMessages: () => pass(),
      topicStore: (topic: string, initial: unknown, parse: (p: Buffer, prev: unknown, t: string) => unknown) => {
        const store = topicStore(topic, initial, parse);
        hear = (r) => store.set(parse(Buffer.from(JSON.stringify(r)), store.get(), topic));
        return store;
      },
    };
  });
  return import('./remoteAccess');
}

beforeEach(() => {
  vi.useFakeTimers({now: NOW * 1000});
  sent = [];
  opened = [];
  connected = true;
  pass = () => {};
  answer = () => ({...waits, url: PAGE});
  vi.stubGlobal('window', {open: (...a: unknown[]) => void opened.push(a)});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.doUnmock('./rpc');
  vi.doUnmock('./mqttClient');
});

describe('mowbite/host/remote', () => {
  it('is read as the mower keeps it, nothing from what is not that', async () => {
    const {parseRemote} = await load();
    expect(parseRemote(on)).toEqual(on);
    expect(parseRemote({...on, url: PAGE})).toEqual(on);
    expect(parseRemote({...off, available: false, reason: 'NO_TUN'})).toMatchObject({available: false, reason: 'NO_TUN'});
    for (const bad of [null, 'x', {}, {...on, state: 'later'}, {...on, port: '9002'}]) expect(parseRemote(bad)).toBeNull();
  });
  it('tells the end of the sign-in from 14 days on, renewed from 30 on', async () => {
    const {endsIn, canRenew} = await load();
    const at = (days: number) => [endsIn({...on, expires: NOW + days * 86400}), canRenew({...on, expires: NOW + days * 86400})];
    expect([at(180), at(30), at(29.9), at(14.1), at(14), at(1.5), at(0.5), at(-1)]).toEqual([[null, false], [null, false], [null, true], [null, true], [14, true], [1, true], [0, true], [0, true]]);
    // an account without an end
    expect([endsIn({...on, expires: null}), canRenew({...on, expires: null}), canRenew(waits)]).toEqual([null, false, false]);
  });
});

describe('the page to sign the mower in', () => {
  // a sign-in that ends soon, and its renewal waiting for the owner: needs_login with the address, without them the mower goes
  // back to the sign-in from before (MowBite OS's test_a_renewal_left_alone_ends_by_itself)
  const soon = {...on, expires: NOW + 9 * 86400};
  const renewing = {...soon, state: 'needs_login'} as const;
  it('opens in the browser on a press, and is gone once the mower goes on', async () => {
    const {askSignIn, openSignIn, signInPage, remoteAccess} = await load();
    openSignIn();
    expect(opened).toEqual([]);
    await askSignIn();
    expect(sent).toEqual([['host.remote_login', {}, 35000]]);
    expect([signInPage(), remoteAccess()]).toEqual(['ready', waits]);
    openSignIn();
    expect(opened).toEqual([[PAGE, '_blank', 'noopener,noreferrer']]);
    hear(waits);
    hear({...waits, state: 'connecting'});
    expect(signInPage()).toBe('opened');
    hear(on);
    expect(signInPage()).toBeNull();
    openSignIn();
    expect(opened).toHaveLength(1);
  });
  it('is in nothing the app keeps or shows', async () => {
    const {askSignIn, remoteAccess, signInPage} = await load();
    await expect(askSignIn()).resolves.toBeUndefined();
    expect(JSON.stringify([remoteAccess(), signInPage()])).not.toContain('login.tailscale.com');
  });
  it.each(['needs_approval', 'held', 'off'] as const)('is gone with %s', async (state) => {
    const {askSignIn, signInPage} = await load();
    await askSignIn();
    hear({...waits, state});
    expect(signInPage()).toBeNull();
  });
  it('is gone after 10 minutes, a new one is asked for', async () => {
    const {askSignIn, signInPage} = await load();
    await askSignIn();
    vi.advanceTimersByTime(599_000);
    expect(signInPage()).toBe('ready');
    vi.advanceTimersByTime(1000);
    expect(signInPage()).toBeNull();
    await askSignIn();
    vi.advanceTimersByTime(599_000);
    expect(signInPage()).toBe('ready');
  });
  it('none for a mower that is signed in, or an address that is not the one to sign in at', async () => {
    const {askSignIn, signInPage, remoteAccess} = await load();
    for (const url of [null, undefined, 'https://login.tailscale.com.example.org/a/1', 'https://login.tailscale.com@example.org/', 'http://login.tailscale.com/a/1', 'javascript:alert(1)']) {
      answer = () => ({...on, url});
      await askSignIn();
      expect(signInPage()).toBeNull();
    }
    expect(remoteAccess()).toEqual(on);
  });
  it('a renewal keeps its page while the mower still says on, until the end is a later one', async () => {
    const {askSignIn, signInPage, cancelSignIn} = await load();
    hear(soon);
    answer = () => ({...soon, url: PAGE});
    await askSignIn();
    hear(soon);
    expect(signInPage()).toBe('ready');
    hear(on);
    expect(signInPage()).toBeNull();
    // the account took it for offline meanwhile, then it's back with the sign-in from before
    hear(soon);
    await askSignIn();
    hear(renewing);
    expect(signInPage()).toBe('ready');
    hear(soon);
    expect(signInPage()).toBeNull();
    // given up: the sign-in there is stays
    await askSignIn();
    sent = [];
    await cancelSignIn();
    expect([signInPage(), sent]).toEqual([null, []]);
  });
  it('a renewal given up never switches it off, however often it is asked for', async () => {
    const {askSignIn, cancelSignIn, signInPage, remoteAccess} = await load();
    hear(soon);
    answer = () => ({...renewing, url: PAGE});
    for (let i = 0; i < 3; i++) {
      await askSignIn();
      expect(signInPage()).toBe('ready');
      await cancelSignIn();
      expect([signInPage(), remoteAccess()]).toEqual([null, renewing]);
    }
    expect(sent.map(([method]) => method)).toEqual(Array(3).fill('host.remote_login'));
  });
  // (its tunnel starts, the mower knows nothing of the sign-in then)
  const starting = {...waits, state: 'connecting'} as const;
  it.each([
    ['on a second phone or opened anew meanwhile', renewing],
    ['asked for while its tunnel starts', starting],
    ['switched on again shortly before its end', off],
  ])('nor %s, also while the tunnel starts anew', async (_, before) => {
    const {askSignIn, cancelSignIn} = await load();
    hear(before);
    answer = () => ({...renewing, url: PAGE});
    await askSignIn();
    hear(starting);
    await cancelSignIn();
    expect(sent.map(([method]) => method)).toEqual(['host.remote_login']);
  });
  it('without a page there is nothing to give up', async () => {
    const {cancelSignIn} = await load();
    hear(starting);
    await cancelSignIn();
    expect(sent).toEqual([]);
  });
  it('given up before the first sign-in it goes off again', async () => {
    const {askSignIn, cancelSignIn, signInPage, remoteAccess} = await load();
    await askSignIn();
    sent = [];
    answer = () => off;
    await cancelSignIn();
    expect([signInPage(), sent, remoteAccess()]).toEqual([null, [['host.remote_set', {enabled: false}, 35000]], off]);
  });
  it('no page came: nothing is there and the call says why', async () => {
    const {askSignIn, signInPage} = await load();
    await askSignIn();
    answer = () => Promise.reject(new Error('NO_INTERNET'));
    await expect(askSignIn()).rejects.toThrow('NO_INTERNET');
    expect(signInPage()).toBeNull();
  });
  it('no page without the internet: said unless the mower is signed in and goes on trying by itself', async () => {
    const {askSignIn, signInPage} = await load();
    const refused = (reason: string) => () => Promise.reject(Object.assign(new Unanswered(reason), {code: -32600, data: {reason}}));
    answer = refused('NO_INTERNET');
    hear(waits);
    await expect(askSignIn()).rejects.toThrow('NO_INTERNET');
    hear({...on, state: 'connecting'});
    await expect(askSignIn()).resolves.toBeUndefined();
    expect(signInPage()).toBeNull();
    answer = refused('FAILED');
    await expect(askSignIn()).rejects.toThrow('FAILED');
  });
  it('no page without the internet: what the mower said of its state counts also while that is held back', async () => {
    const {askSignIn, remoteAccess} = await load();
    hear(off);
    answer = () => Promise.reject(Object.assign(new Unanswered('NO_INTERNET'), {code: -32600, data: {reason: 'NO_INTERNET'}}));
    pass = () => hear({...on, state: 'connecting'});
    await expect(askSignIn()).resolves.toBeUndefined();
    expect(remoteAccess()?.state).toBe('connecting');
  });
  it('switching off and signing out take it away', async () => {
    const {askSignIn, switchOffRemote, forgetRemote, signInPage} = await load();
    for (const end of [switchOffRemote, forgetRemote]) {
      answer = () => ({...waits, url: PAGE});
      await askSignIn();
      answer = () => off;
      await end();
      expect(signInPage()).toBeNull();
    }
  });
  it('says that the page is asked for, and whether it was on before', async () => {
    const {askSignIn} = await load();
    const asking = async () => {
      let during: string | null = null;
      let page: (v: unknown) => void = () => {};
      answer = () => new Promise((r) => (page = r));
      const {asked} = await import('./remoteAccess');
      const done = askSignIn();
      during = asked();
      // the mower waits already, its page comes later
      hear(waits);
      expect(asked()).toBe(during);
      page({...waits, url: PAGE});
      await done;
      expect(asked()).toBeNull();
      return during;
    };
    hear(off);
    expect(await asking()).toBe('on');
    hear(waits);
    expect(await asking()).toBe('again');
    answer = () => Promise.reject(new Error('NO_INTERNET'));
    await expect(askSignIn()).rejects.toThrow();
    expect((await import('./remoteAccess')).asked()).toBeNull();
  });
});

describe('ending it from away', () => {
  const at = async (away: object | null) => {
    const remote = await load();
    const {setAway} = await import('./away');
    setAway(away && {address: away as AwayAddress, who: 'known'});
    hear(on);
    answer = () => Promise.reject(new Unanswered('timeout'));
    return remote;
  };
  const HERE = {host: '100.101.102.103', wsPort: 9002};
  it('ends the connection too, no answer is the answer then', async () => {
    const {switchOffRemote, forgetRemote} = await at(HERE);
    for (const end of [switchOffRemote, forgetRemote]) {
      connected = true;
      const done = end();
      connected = false;
      await expect(done).resolves.toBeUndefined();
    }
  });
  it('still connected that way, or at home, no answer is one', async () => {
    const away = await at(HERE);
    await expect(away.switchOffRemote()).rejects.toThrow('timeout');
    const home = await at(null);
    const done = home.switchOffRemote();
    connected = false;
    await expect(done).rejects.toThrow('timeout');
  });
  it('turned down it says why', async () => {
    const {forgetRemote} = await at(HERE);
    answer = () => Promise.reject(new Error('BUSY'));
    const done = forgetRemote();
    connected = false;
    await expect(done).rejects.toThrow('BUSY');
  });
});

describe('what the settings show', () => {
  it('goes by the state, the page and the call for it', async () => {
    const {remoteView} = await load();
    const soon = {...on, expires: NOW + 9 * 86400};
    expect([off, {...off, available: false, reason: 'NO_TUN'}, waits, {...soon, state: 'needs_login'}, {...waits, state: 'needs_approval'}, {...on, state: 'connecting'}, {...waits, state: 'held', reason: 'FAILED'}, on].map((r) => remoteView(r as RemoteAccess, null, false))).toEqual([
      'off',
      'unavailable',
      'signed-out',
      'renewing',
      'approval',
      'connecting',
      'held',
      'on',
    ]);
    // a renewal shows its page while the sign-in from before still counts
    for (const r of [waits, soon, {...soon, state: 'needs_login'} as const]) expect([remoteView(r, 'ready', false), remoteView(r, 'opened', false), remoteView(r, null, true)]).toEqual(['sign-in', 'waiting', 'asking']);
  });
});
