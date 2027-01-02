import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {sha256} from '@noble/hashes/sha2.js';
import {fromB64url, toB64url} from '../base64';
import {boxKeys, mowerMac, open, seal} from './box';
import srpVectors from './srp_vectors.json';

// each test loads the modules again, on a busy computer that alone can take seconds
vi.setConfig({testTimeout: 30_000});

// the app's half of the login against a mower that answers with the vectors of MowBite OS (first vector: its a, B, m1, m2, K)
const v = srpVectors.ok[0];
const num = (b64: string) => BigInt('0x' + Buffer.from(fromB64url(b64)).toString('hex'));

type Call = {topic: string; method: string; params: Record<string, unknown>; id: string; client: string};
let calls: Call[];
let answer: (c: Call) => {result?: unknown; error?: unknown} | null;
let stored: Map<string, unknown>;
let reconnects: number;
// the access the next connection over the second address was given
let proved: unknown[];
let heard: typeof status | null;
const handlers = new Map<string, (p: Buffer, t?: string, retained?: boolean) => void>();
// where the accesses for the address are kept
const KEPT = 'mowbite.auth.ws://mower:9001|';
const status = {
  mower_id: 'm1',
  state: 'set' as 'set' | 'open' | 'unset',
  busy: null,
  request: null,
  window: null as {until: number; proof: string; commit: string | null} | null,
  retry_at: null,
  failure: null,
  clients: null,
  confirm: [] as string[],
};

// the broker: open lets this client read what it sends to auth/request. sent: what went out in which order
let brokerOpen: boolean;
let sent: string[];
const subscribed = new Set<string>();
const listeners = new Map<string, Set<(...a: unknown[]) => void>>();
const emit = (event: string, ...a: unknown[]) => [...(listeners.get(event) ?? [])].forEach((l) => l(...a));
const client = {
  connected: true,
  options: {clientId: 'mb_me'},
  on(event: string, l: (...a: unknown[]) => void) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(l);
  },
  off: (event: string, l: (...a: unknown[]) => void) => void listeners.get(event)?.delete(l),
  subscribe(topic: string, done: () => void) {
    subscribed.add(topic);
    queueMicrotask(done);
  },
  unsubscribe: (topic: string) => void subscribed.delete(topic),
  publish(topic: string, payload: string) {
    const c = {topic, ...JSON.parse(payload)} as Call;
    if (!c.method) {
      sent.push(`probe ${topic}`);
      if (brokerOpen && subscribed.has(topic)) setTimeout(() => emit('message', topic, Buffer.from(payload)), 10);
      return;
    }
    sent.push(c.method);
    calls.push(c);
    const a = answer(c);
    if (a) queueMicrotask(() => handlers.get(`mowbite/auth/response/${c.client}`)?.(Buffer.from(JSON.stringify({jsonrpc: '2.0', id: c.id, ...a}))));
  },
};

const load = async () => {
  vi.resetModules();
  vi.doMock('../mqttClient', () => ({
    getMqttClient: () => client,
    withPrefix: (t: string) => t,
    brokerKey: () => 'ws://mower:9001|',
    connectAgain: () => reconnects++,
    connectProved: (a: unknown) => proved.push(a),
    onTopic: (t: string, h: (p: Buffer, t?: string, retained?: boolean) => void) => (handlers.set(t, h), () => {}),
    topicStore: () => ({get: () => heard, start: () => {}}),
  }));
  vi.doMock('../mowers', () => ({readStored: (k: string) => stored.get(k) ?? null, writeStored: (k: string, val: unknown) => (val === null ? stored.delete(k) : stored.set(k, val))}));
  vi.doMock('./srp', async (orig) => ({...(await orig<typeof import('./srp')>()), newClient: () => ({a: num(v.a), A: v.A})}));
  return import('./login');
};

// the mower's side of auth.start / auth.finish and of a confirmation, from the vector
const mower = (over: Partial<Record<string, (c: Call) => {result?: unknown; error?: unknown}>> = {}) => (c: Call) => {
  if (over[c.method]) return over[c.method]!(c);
  if (c.method === 'auth.start' || c.method === 'auth.confirm_start') return {result: {session: 'q7Hn2xW0aZ', salt: v.salt, b: v.B, kdf: v.kdf, expires: 0}};
  if (c.method === 'auth.finish') return c.params.m1 === v.m1 ? {result: {m2: v.m2, user: 'd-abcde12345', device_id: 'abcde12345'}} : {error: {code: -32001, message: 'no', data: {reason: 'AUTH_FAILED'}}};
  if (c.method === 'auth.confirm_finish') return {result: {m2: v.m2, until: Date.now() / 1000 + 300}};
  return null;
};

beforeEach(() => {
  calls = [];
  sent = [];
  brokerOpen = false;
  subscribed.clear();
  listeners.clear();
  stored = new Map();
  reconnects = 0;
  proved = [];
  heard = status;
  handlers.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('../mqttClient');
  vi.doUnmock('../mowers');
  vi.doUnmock('./srp');
});

describe('logging in to MowBite OS', () => {
  it('proves the password, keeps the access and connects with it', async () => {
    answer = mower();
    const {logIn, accessHere, authView} = await load();
    expect(authView(status)).toBe('login');
    await expect(logIn(status, v.password, 'Telefon')).resolves.toBeNull();
    const finish = calls.find((c) => c.method === 'auth.finish')!;
    expect(finish.topic).toBe('mowbite/auth/request');
    expect(finish.client).toBe('mb_me');
    expect(JSON.stringify(calls)).not.toContain(v.password);
    const a = accessHere(status)!;
    expect(a).toMatchObject({mower_id: 'm1', user: 'd-abcde12345', device_id: 'abcde12345'});
    expect(stored.get(KEPT)).toEqual({last: 'm1', list: [a]});
    expect(reconnects).toBe(1);
    expect(authView(status)).toBe('in');
    expect(accessHere({...status, mower_id: 'other'})).toBeNull();
  });
  it('keeps nothing when the mower answers with an m2 that does not fit', async () => {
    answer = mower({'auth.finish': () => ({result: {m2: v.m1, user: 'd-abcde12345', device_id: 'abcde12345'}})});
    const {logIn, NotTheMower, accessHere} = await load();
    await expect(logIn(status, v.password, 'Telefon')).rejects.toBeInstanceOf(NotTheMower);
    expect(accessHere(status)).toBeNull();
    expect(reconnects).toBe(0);
  });
  it('says a wrong password as the mower does', async () => {
    answer = mower();
    const {logIn, reason} = await load();
    expect(await logIn(status, 'not the password', 'Telefon').catch(reason)).toBe('AUTH_FAILED');
  });
  it('hands out the list when the mower is full, then replaces one', async () => {
    let full = true;
    answer = mower({
      'auth.finish': (c) =>
        full
          ? ((full = false), {error: {code: -32001, message: 'full', data: {reason: 'AUTH_FULL', m2: v.m2, devices: [{id: 'oldphone01', kind: 'device', name: 'Alt', created: 1}]}}})
          : (({replace}) => ({result: {m2: v.m2, user: `d-${replace}`, device_id: replace}}))(JSON.parse(atob(String(c.params.grant).replace(/-/g, '+').replace(/_/g, '/')))),
    });
    const {logIn, accessHere} = await load();
    expect(await logIn(status, v.password, 'Telefon')).toEqual({full: [{id: 'oldphone01', kind: 'device', name: 'Alt', created: 1}]});
    expect(await logIn(status, v.password, 'Telefon', 'oldphone01')).toBeNull();
    expect(accessHere(status)?.device_id).toBe('oldphone01');
  });
  it('keeps nothing when the account it names is none of the contract: it becomes a topic and the MQTT user', async () => {
    for (const named of [
      {user: 'd-abcde12345/#', device_id: 'abcde12345'},
      {user: 'ha-abcde12345', device_id: 'abcde12345'},
      {user: 'd-abcde12345', device_id: 'ABCDE12345'},
      {user: 'd-abcde12345'},
    ]) {
      answer = mower({'auth.finish': () => ({result: {m2: v.m2, ...named}})});
      const {logIn, accessHere} = await load();
      await expect(logIn(status, v.password, 'Telefon')).rejects.toThrow();
      expect(accessHere(status)).toBeNull();
    }
    expect(reconnects).toBe(0);
  });
  it('takes no password shorter than 10 characters', async () => {
    answer = () => ({result: {state: 'set'}});
    const {setPassword} = await load();
    await expect(setPassword('neun12345')).rejects.toThrow();
    expect(calls).toEqual([]);
  });
  it('sets a password without sending it', async () => {
    answer = taking;
    const l = await load();
    expect(l.passwordOk('kurz')).toBe(false);
    expect(l.passwordOk('ＭＯＷ ２０２６ x')).toBe(true);
    await mineOpen(l);
    await l.setPassword(v.password);
    const p = calls[1].params;
    expect(JSON.stringify(calls)).not.toContain(v.password);
    expect(p.kdf).toEqual({name: 'scrypt', n: 32768, r: 8, p: 1});
    expect(fromB64url(p.verifier as string)).toHaveLength(256);
  });
  it('sends no verifier while the mower is open or before its state came: anyone on the network would read it', async () => {
    answer = () => ({result: {state: 'set'}});
    const {setPassword, reason} = await load();
    for (const s of [{...status, state: 'open' as const}, null]) {
      heard = s;
      await setPassword(v.password).then(
        () => expect.unreachable(),
        (e) => expect(reason(e)).toBe('AUTH_NOT_ARMED'),
      );
    }
    expect(calls).toEqual([]);
  });
});

describe('a confirmation', () => {
  const K = fromB64url(v.K);
  it('sends what carries a secret only in the box and opens the answer', async () => {
    const keys = boxKeys(K);
    answer = mower({
      'auth.confirmed': (c) => {
        const {session, n, box} = c.params as {session: string; n: number; box: string};
        const call = open(keys.call, 'call', session, n, box) as {method: string; params: unknown};
        return {result: {box: seal(keys.result, 'result', session, n, {result: {got: call.method, params: call.params}})}};
      },
    });
    const {logIn, confirm, confirmed, confirmedUntil, reason} = await load();
    await logIn(status, v.password, 'Telefon');
    expect(await confirmed('host.ssh', {}).catch(reason)).toBe('AUTH_CONFIRM_NEEDED');
    await confirm(v.password);
    expect(confirmedUntil()).not.toBeNull();
    await expect(confirmed('host.ssh', {enabled: true, password: 'Pferd-Batterie 7'})).resolves.toEqual({got: 'host.ssh', params: {enabled: true, password: 'Pferd-Batterie 7'}});
    const boxedCalls = calls.filter((c) => c.method === 'auth.confirmed');
    expect(boxedCalls[0].topic).toBe('mowbite/auth/session/d-abcde12345');
    expect(JSON.stringify(calls)).not.toContain('Pferd');
    await confirmed('ntrip.set', {});
    expect(calls.filter((c) => c.method === 'auth.confirmed').map((c) => c.params.n)).toEqual([1, 2]);
  });
  it('is gone from memory once it runs out, not only unused', async () => {
    answer = mower({'auth.confirm_finish': () => ({result: {m2: v.m2, until: Date.now() / 1000 + 0.3}})});
    const {logIn, confirm, confirmationStore} = await load();
    await logIn(status, v.password, 'Telefon');
    let ended = 0;
    confirmationStore.subscribe(() => void (confirmationStore.until() === null && ended++));
    await confirm(v.password);
    expect(confirmationStore.until()).not.toBeNull();
    await new Promise((r) => setTimeout(r, 600));
    expect(confirmationStore.until()).toBeNull();
    expect(ended).toBe(1);
  });
  it('asks again once the mower forgot it', async () => {
    answer = mower({'auth.confirmed': () => ({error: {code: -32001, message: 'expired', data: {reason: 'AUTH_EXPIRED'}}})});
    const {logIn, confirm, confirmed, confirmedUntil, reason} = await load();
    await logIn(status, v.password, 'Telefon');
    await confirm(v.password);
    expect(await confirmed('host.ssh', {}).catch(reason)).toBe('AUTH_CONFIRM_NEEDED');
    expect(confirmedUntil()).toBeNull();
  });
  it('takes no answer from a box that does not open', async () => {
    answer = mower({'auth.confirmed': () => ({result: {box: seal(boxKeys(K).call, 'result', 'q7Hn2xW0aZ', 1, {result: 1})}})});
    const {logIn, confirm, confirmed} = await load();
    await logIn(status, v.password, 'Telefon');
    await confirm(v.password);
    await expect(confirmed('host.ssh', {})).rejects.toThrow();
  });
});

describe('an access per mower on one address', () => {
  const B = 'ws://mower:9001|';
  // logged in to m1 and then to m2 under the same address, what the status says through parseStatus
  async function two() {
    answer = mower();
    const login = await load();
    const access = await import('./access');
    const said = (s: object) => login.parseStatus(Buffer.from(JSON.stringify({schema: 1, mower_id: 'm1', state: 'set', ...s})));
    await login.logIn(status, v.password, 'Telefon');
    const m2 = {...status, mower_id: 'm2'};
    said({mower_id: 'm2'});
    expect(login.authView(m2)).toBe('login');
    await login.logIn(m2, v.password, 'Telefon');
    return {...login, access, said, m2, k1: access.accessOf(B, 'm1')!.key, k2: access.accessOf(B, 'm2')!.key};
  }

  it("signing in to another mower on the address leaves the first one's access, a connection takes the one it showed last", async () => {
    const {access, accessHere, said, m2, k1, k2} = await two();
    expect(k1).not.toBe(k2);
    expect(accessHere(status)?.key).toBe(k1);
    expect(accessHere(m2)?.key).toBe(k2);
    expect(access.connectAccess(B)?.key).toBe(k2);
    said({});
    expect(access.connectAccess(B)?.key).toBe(k1);
  });
  it('connects again with the access of the mower the status names, at most once a minute', async () => {
    const {access, said, k1, k2} = await two();
    vi.useFakeTimers();
    access.accessConnected(k2);
    said({mower_id: 'm2'});
    const before = reconnects;
    said({});
    expect(reconnects).toBe(before + 1);
    // two mowers answering on the address in turn don't throw the connection back and forth
    for (const id of ['m2', 'm1', 'm2', 'm1']) said({mower_id: id});
    expect(reconnects).toBe(before + 1);
    vi.advanceTimersByTime(60000);
    expect(reconnects).toBe(before + 2);
    access.accessConnected(k1);
    said({});
    vi.advanceTimersByTime(600000);
    expect(reconnects).toBe(before + 2);
  });
  it('a key turned down: the sign-in page at once, tried once more a minute later, gone when turned down again', async () => {
    const {access, said, authView, k1} = await two();
    said({});
    vi.useFakeTimers();
    access.accessConnected(k1);
    access.accessTurnedDown(k1);
    expect(authView(status)).toBe('login');
    expect(access.connectAccess(B)).toBeNull();
    access.accessConnected(null);
    said({});
    expect(access.accessOf(B, 'm1')?.key).toBe(k1);
    expect(access.refusedBy(B, 'm1')).toBe(true);
    expect(authView(status)).toBe('login');
    expect(access.connectAccess(B)).toBeNull();
    const before = reconnects;
    said({});
    vi.advanceTimersByTime(access.RETRY_MS - 1000);
    expect(reconnects).toBe(before);
    vi.advanceTimersByTime(1000);
    expect(reconnects).toBe(before + 1);
    expect(access.connectAccess(B)?.key).toBe(k1);
    access.accessTurnedDown(k1);
    said({});
    expect(access.accessOf(B, 'm1')).toBeNull();
    expect(access.refusedBy(B, 'm1')).toBe(true);
    expect(access.accessOf(B, 'm2')).not.toBeNull();
    vi.advanceTimersByTime(10 * access.RETRY_MS);
    expect(reconnects).toBe(before + 1);
  });
  it('taken again on its one more try, the key is fine again; a new login takes its place', async () => {
    const {access, said, authView, logIn, k1} = await two();
    said({});
    vi.useFakeTimers();
    access.accessTurnedDown(k1);
    said({});
    vi.advanceTimersByTime(access.RETRY_MS);
    access.accessConnected(k1);
    said({});
    expect(access.accessOf(B, 'm1')).not.toHaveProperty('refused');
    expect(access.refusedBy(B, 'm1')).toBe(false);
    expect(authView(status)).toBe('in');
    access.accessTurnedDown(k1);
    said({});
    vi.useRealTimers();
    await logIn(status, v.password, 'Telefon');
    expect(access.accessOf(B, 'm1')?.key).not.toBe(k1);
    expect(access.refusedBy(B, 'm1')).toBe(false);
    expect(authView(status)).toBe('in');
  });
  it('turned down while the address shows another mower, it counts against neither', async () => {
    const {access, said, authView, m2, k1, k2} = await two();
    vi.useFakeTimers();
    access.accessTurnedDown(k2);
    said({});
    expect(access.refusedBy(B, 'm2')).toBe(false);
    expect(access.refusedBy(B, 'm1')).toBe(false);
    said({mower_id: 'm2'});
    expect(authView(m2)).toBe('in');
    expect(access.connectAccess(B)?.key).toBe(k2);
    expect(access.accessOf(B, 'm1')?.key).toBe(k1);
  });
  it("signing out of one mower or one turned off leaves the other one's access", async () => {
    const {access, said, logOut, k2} = await two();
    answer = mower({'auth.logout': () => ({result: {}})});
    heard = status;
    await logOut();
    expect(access.accessOf(B, 'm1')).toBeNull();
    expect(access.accessOf(B, 'm2')?.key).toBe(k2);
    said({mower_id: 'm2', state: 'open'});
    expect(stored.size).toBe(0);
  });
});

describe('seen by the mower', () => {
  const B = 'ws://mower:9001|';
  const tick = () => new Promise((r) => setTimeout(r));
  const shown = () => calls.filter((c) => c.method === 'auth.devices');
  // logged in to m1, what the status says through parseStatus
  async function signedIn() {
    answer = mower();
    const login = await load();
    const access = await import('./access');
    const said = (s: object = {}) => login.parseStatus(Buffer.from(JSON.stringify({schema: 1, mower_id: 'm1', state: 'set', ...s})));
    await login.logIn(status, v.password, 'Telefon');
    return {access, said, key: access.accessOf(B, 'm1')!.key};
  }

  it('one call on its session topic for each connection taken with its access', async () => {
    const {access, said, key} = await signedIn();
    // not over the connection the login went through: it has no key, the session topic is shut for it
    said();
    await tick();
    expect(shown()).toHaveLength(0);
    access.accessConnected(key);
    said();
    said({clients: 2});
    await tick();
    expect(shown()).toHaveLength(1);
    expect(shown()[0]).toMatchObject({topic: 'mowbite/auth/session/d-abcde12345', client: 'mb_me', params: {}});
    access.accessConnected(key);
    said();
    await tick();
    expect(shown()).toHaveLength(2);
  });
  it('none without the key on the connection, to another mower on the address or to one that is open', async () => {
    const {access, said, key} = await signedIn();
    access.accessConnected(null);
    said();
    access.accessConnected(key);
    said({mower_id: 'm2'});
    said({state: 'unset'});
    said({state: 'open'});
    await tick();
    expect(shown()).toHaveLength(0);
  });
  it('a call that cannot go out or gets no answer leaves the status as it is', async () => {
    const {access, said, key} = await signedIn();
    vi.useFakeTimers();
    client.options.clientId = '';
    try {
      access.accessConnected(key);
      expect(said()).toMatchObject({mower_id: 'm1', state: 'set'});
      await vi.advanceTimersByTimeAsync(0);
      expect(shown()).toHaveLength(0);
    } finally {
      client.options.clientId = 'mb_me';
    }
    access.accessConnected(key);
    expect(said()).toMatchObject({mower_id: 'm1', state: 'set'});
    await vi.advanceTimersByTimeAsync(60000);
    expect(shown()).toHaveLength(1);
  });
});

describe('which calls go in the box', () => {
  const access = {mower_id: 'm1', user: 'd-abcde12345', key: 'k', device_id: 'abcde12345'};
  it('those with secrets once the login is set, or while the state is unknown and this device has an access', async () => {
    const {boxNeeded} = await load();
    expect(boxNeeded('host.wifi_set')).toBe(true);
    expect(boxNeeded('map.replace')).toBe(false);
    heard = {...status, state: 'open'};
    expect(boxNeeded('host.wifi_set')).toBe(false);
    heard = null;
    expect(boxNeeded('host.wifi_set')).toBe(false);
    stored.set(KEPT, {last: 'another', list: [access]});
    expect(boxNeeded('host.wifi_set')).toBe(true);
    heard = {...status, state: 'unset'};
    expect(boxNeeded('ntrip.set')).toBe(true);
    // open as today, also with an access kept from before it was turned off
    heard = {...status, state: 'open'};
    expect(boxNeeded('ntrip.set')).toBe(false);
  });
  it("also those the mower's status names, never fewer than the app's own", async () => {
    const {parseStatus, boxNeeded} = await load();
    const said = (s: object) => parseStatus(Buffer.from(JSON.stringify({schema: 1, mower_id: 'm1', state: 'set', ...s})));
    expect(said({confirm: ['host.later', 3, null]})?.confirm).toEqual(['host.later']);
    expect(said({})?.confirm).toEqual([]);
    heard = {...status, confirm: ['host.later']};
    expect(boxNeeded('host.later')).toBe(true);
    expect(boxNeeded('host.wifi_set')).toBe(true);
    expect(boxNeeded('map.replace')).toBe(false);
    heard = {...status, state: 'open', confirm: ['host.later']};
    expect(boxNeeded('host.later')).toBe(false);
  });
  it("the alarm's code and Telegram's token only where the host's status names them, held otherwise", async () => {
    const {boxMissing, boxNeeded} = await load();
    for (const m of ['alarm.code.set', 'notify.telegram_begin', 'notify.telegram_remove']) {
      heard = {...status, confirm: [m]};
      expect([boxNeeded(m), boxMissing(m)]).toEqual([true, false]);
      // an older host, and while its status isn't known yet but this device has an access
      heard = {...status, confirm: ['ntrip.set']};
      expect([boxNeeded(m), boxMissing(m)]).toEqual([false, true]);
      heard = null;
      stored.set(KEPT, {last: 'another', list: [access]});
      expect(boxMissing(m)).toBe(true);
      stored.delete(KEPT);
      expect(boxMissing(m)).toBe(false);
      heard = {...status, state: 'open'};
      expect([boxNeeded(m), boxMissing(m)]).toEqual([false, false]);
    }
    heard = {...status, confirm: []};
    expect(boxMissing('ntrip.set')).toBe(false);
  });
  it("reads how the last window ended, nothing from a mower that doesn't say", async () => {
    const {parseStatus} = await load();
    const said = (s: object) => parseStatus(Buffer.from(JSON.stringify({schema: 1, mower_id: 'm1', state: 'unset', ...s})))!;
    for (const reason of ['key', 'moved', 'expired', 'used']) expect(said({closed: {reason, t: 5}}).closed).toEqual({reason, t: 5});
    expect(said({closed: null}).closed).toBeNull();
    // one this app can't read counts as without a reason
    for (const closed of [{reason: 'later', t: 5}, {reason: 'key'}, {t: 5}, 'key', 1, []]) expect(said({closed}).closed).toBeNull();
    expect('closed' in said({})).toBe(false);
  });
  it('those with secrets too while the status is there but not understood: a newer login', async () => {
    const {parseStatus, boxNeeded, authView} = await load();
    heard = null;
    for (const payload of [JSON.stringify({schema: 2, mower_id: 'm1', state: 'set'}), JSON.stringify({schema: 1, mower_id: 'm1', state: 'locked'}), '{"schema":']) {
      expect(parseStatus(Buffer.from(payload))).toBeNull();
      expect(boxNeeded('host.wifi_set')).toBe(true);
      expect(authView(null)).toBe('newer');
    }
    // no login there: as today
    parseStatus(Buffer.alloc(0));
    expect(boxNeeded('host.wifi_set')).toBe(false);
    expect(authView(null)).toBe('none');
  });
  it('forgets the access once its own mower is open: turned off, also from another device', async () => {
    const {parseStatus} = await load();
    const said = (s: object) => parseStatus(Buffer.from(JSON.stringify({schema: 1, ...s})));
    stored.set(KEPT, {last: 'm1', list: [access]});
    said({mower_id: 'm1', state: 'set'});
    said({mower_id: 'another', state: 'open'});
    expect(stored.size).toBe(1);
    said({mower_id: 'm1', state: 'open'});
    expect(stored.size).toBe(0);
  });
  it('one after the other, numbered as sent', async () => {
    const keys = boxKeys(fromB64url(v.K));
    const seen: number[] = [];
    answer = mower({
      'auth.confirmed': (c) => {
        const {session, n} = c.params as {session: string; n: number};
        seen.push(n);
        return {result: {box: seal(keys.result, 'result', session, n, {result: n})}};
      },
    });
    const {logIn, confirm, confirmed} = await load();
    await logIn(status, v.password, 'Telefon');
    await confirm(v.password);
    expect(await Promise.all([confirmed('host.ssh', {}), confirmed('ntrip.set', {}), confirmed('notify.set', {})])).toEqual([1, 2, 3]);
    expect(seen).toEqual([1, 2, 3]);
  });
});

// the mower's side of the window: takes the request and the password
const taking = (c: Call) => (c.method === 'auth.request_window' ? {result: {request: {until: Date.now() / 1000 + 120, commit: c.params.commit}}} : c.method === 'auth.set_password' ? {result: {state: 'set'}} : null);
// asked for the window and the mower shows it open for this device, on without a password
async function mineOpen(l: Awaited<ReturnType<typeof load>>, commit?: string) {
  await l.requestWindow();
  heard = {...status, state: 'unset', window: {until: Date.now() / 1000 + 600, proof: 'button', commit: commit ?? l.windowCommit()}};
}
const COMMIT = /^[A-Za-z0-9_-]{43}$/;

describe('the window at the mower belongs to the device that asked', () => {
  it('asks with the hash of a secret it keeps to itself, the same one until the steps are over', async () => {
    answer = taking;
    const l = await load();
    expect(l.windowCommit()).toBeNull();
    await l.requestWindow();
    const commit = calls[0].params.commit as string;
    expect(calls[0].params).toEqual({commit});
    expect(commit).toMatch(COMMIT);
    expect(l.windowCommit()).toBe(commit);
    await l.requestWindow();
    expect(calls[1].params.commit).toBe(commit);
    l.forgetWindow();
    expect(l.windowCommit()).toBeNull();
    await l.requestWindow();
    expect(calls[2].params.commit).toMatch(COMMIT);
    expect(calls[2].params.commit).not.toBe(commit);
    expect(stored.size).toBe(0);
  });

  it('sends the secret with the password, after listening whether the broker is shut, and forgets it then', async () => {
    answer = taking;
    const l = await load();
    await mineOpen(l);
    const commit = l.windowCommit();
    const t0 = Date.now();
    await l.setPassword(v.password);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(l.PROBE_MS - 50);
    expect(sent).toEqual(['auth.request_window', 'probe mowbite/auth/request', 'auth.set_password']);
    const s = calls[1].params.s as string;
    expect(s).toHaveLength(43);
    expect(toB64url(sha256(fromB64url(s)))).toBe(commit);
    expect(l.windowCommit()).toBeNull();
    expect(subscribed.size).toBe(0);
    expect(listeners.get('message')?.size ?? 0).toBe(0);
    expect(stored.size).toBe(0);
  });

  it('sends nothing into a window of another device or without a request of its own', async () => {
    answer = taking;
    const l = await load();
    heard = {...status, state: 'unset', window: {until: Date.now() / 1000 + 600, proof: 'button', commit: 'x'.repeat(43)}};
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe('AUTH_NOT_YOURS');
    await mineOpen(l, 'x'.repeat(43));
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe('AUTH_NOT_YOURS');
    heard = {...status, state: 'unset', window: {until: Date.now() / 1000 + 600, proof: 'button', commit: null}};
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe('AUTH_NOT_YOURS');
    heard = {...status, state: 'unset'};
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe('AUTH_NOT_YOURS');
    expect(sent).toEqual(['auth.request_window']);
  });

  it('sends neither secret nor verifier when the broker lets it read the requests: it is open whatever the status says', async () => {
    answer = taking;
    brokerOpen = true;
    const l = await load();
    await mineOpen(l);
    const commit = l.windowCommit();
    expect(commit).not.toBeNull();
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe(l.BROKER_OPEN);
    expect(sent).toEqual(['auth.request_window', 'probe mowbite/auth/request']);
    expect(subscribed.size).toBe(0);
    // the secret didn't go out and stays: asking again is for the same window, not as another device
    expect(l.windowCommit()).toBe(commit);
    await l.requestWindow();
    expect(l.windowCommit()).toBe(commit);
  });

  it('sends nothing when the connection drops while it listens, or the window is gone by then', async () => {
    answer = taking;
    const l = await load();
    await mineOpen(l);
    const lost = l.setPassword(v.password).catch((e) => e.code);
    await vi.waitFor(() => expect(sent).toContain('probe mowbite/auth/request'), {timeout: 4000});
    emit('close');
    expect(await lost).toBe('timeout');
    const gone = l.setPassword(v.password).catch(l.reason);
    await vi.waitFor(() => expect(sent.filter((x) => x.startsWith('probe'))).toHaveLength(2), {timeout: 4000});
    heard = {...status, state: 'unset'};
    expect(await gone).toBe('AUTH_NOT_YOURS');
    expect(sent).not.toContain('auth.set_password');
  });

  it('keeps the secret for another try when the mower was busy, drops it once the mower says the window is not its own', async () => {
    let turnDown = 'BUSY';
    answer = (c) => (c.method === 'auth.set_password' ? {error: {code: -32600, message: 'no', data: {reason: turnDown}}} : taking(c));
    const l = await load();
    await mineOpen(l);
    const commit = l.windowCommit();
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe('BUSY');
    expect(l.windowCommit()).toBe(commit);
    turnDown = 'AUTH_NOT_YOURS';
    await expect(l.setPassword(v.password).catch(l.reason)).resolves.toBe('AUTH_NOT_YOURS');
    expect(l.windowCommit()).toBeNull();
  });

  it('left without an end: the secret stays while its request or window is on the mower, then it goes', async () => {
    vi.useFakeTimers();
    answer = taking;
    const l = await load();
    await l.requestWindow();
    const commit = l.windowCommit();
    l.leaveWindow();
    expect(l.windowCommit()).toBe(commit);
    // pressed meanwhile: the window is this device's for its ten minutes
    heard = {...status, state: 'unset', window: {until: Date.now() / 1000 + 600, proof: 'button', commit}};
    await vi.advanceTimersByTimeAsync(125000);
    expect(l.windowCommit()).toBe(commit);
    await l.requestWindow();
    expect(calls[1].params.commit).toBe(commit);
    await vi.advanceTimersByTimeAsync(480000);
    expect(l.windowCommit()).toBeNull();
    // nothing of it on the mower: gone at once
    heard = status;
    answer = () => ({error: {code: -32600, message: 'no', data: {reason: 'AUTH_NOT_AT_REST'}}});
    await l.requestWindow().catch(() => undefined);
    expect(l.windowCommit()).not.toBeNull();
    l.leaveWindow();
    expect(l.windowCommit()).toBeNull();
  });

  it('reads whose request and window it is from the status, none from a mower that does not say', async () => {
    const {parseStatus} = await load();
    const read = (o: object) => parseStatus(Buffer.from(JSON.stringify({schema: 1, mower_id: 'm1', state: 'unset', ...o})));
    expect(read({request: {until: 5, commit: 'abc'}})?.request).toEqual({until: 5, commit: 'abc'});
    expect(read({window: {until: 9, proof: 'button', commit: 'abc'}})?.window).toEqual({until: 9, proof: 'button', commit: 'abc'});
    expect(read({request: {until: 5}, window: {until: 9, proof: 'button', commit: 7}})).toMatchObject({request: {until: 5, commit: null}, window: {commit: null}});
  });
});

describe("the mower's clock", () => {
  it('counts what is left of a request by the clock of the mower', async () => {
    const mowerNow = Date.now() / 1000 - 3600;
    answer = (c) => (c.method === 'auth.request_window' ? {result: {request: {until: mowerNow + 120}, now: mowerNow}} : null);
    const {requestWindow, secondsLeft, startAuthStatus} = await load();
    const until = (await requestWindow()).request!.until;
    expect(secondsLeft(until)).toBe(120);
    startAuthStatus();
    handlers.get('mowbite/auth/status')!(Buffer.from(JSON.stringify({t: mowerNow + 3600})), 'mowbite/auth/status', true);
    expect(secondsLeft(until)).toBe(120);
    handlers.get('mowbite/auth/status')!(Buffer.from(JSON.stringify({t: mowerNow + 60})), 'mowbite/auth/status', false);
    expect(secondsLeft(until)).toBe(60);
  });
});

describe('the login over the second address', () => {
  const mine = {mower_id: 'm1', user: 'd-abcde12345', key: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8', device_id: 'abcde12345'};
  const address = {host: '100.101.102.103', wsPort: 9002, mowerId: 'm1'};
  const salt = new Uint8Array(12).fill(7);
  const says = (state: string, mower_id = 'm1') => Buffer.from(JSON.stringify({schema: 1, mower_id, state}));
  // the mower's answer to auth.mower_proof, made with this key
  const proves = (key: string, over: object = {}) => (c: Call) => (c.method === 'auth.mower_proof' ? {result: {salt: toB64url(salt), rounds: 1, proof: mowerMac(key, salt, 'm1', String(c.params.user), String(c.params.nonce)), ...over}} : null);
  const from = async (access: object | null = mine, where: object = address) => {
    if (access) stored.set(KEPT, {last: 'm1', list: [access]});
    const l = await load();
    const [{awayStore, setAway}, {accessConnected}] = [await import('../away'), await import('./access')];
    setAway({address: where as typeof address, who: 'known'});
    accessConnected(null);
    return {l, setAway, accessConnected, login: () => awayStore.get()?.login};
  };
  const methods = () => calls.map((c) => c.method);
  const settled = () => vi.waitFor(() => expect(calls.length).toBeGreaterThan(0)).then(() => new Promise((d) => setTimeout(d, 0)));

  it("this device's key goes there only after the mower showed that it knows it", async () => {
    answer = proves(mine.key);
    const {l, login} = await from();
    l.parseStatus(says('set'));
    expect([login(), proved]).toEqual(['asking', []]);
    await settled();
    expect(proved).toEqual([mine]);
    expect(calls[0]).toMatchObject({topic: 'mowbite/auth/request', method: 'auth.mower_proof', params: {user: mine.user}});
    expect(String(calls[0].params.nonce)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(calls)).not.toContain(mine.key);
  });
  it('one that does not know it is refused, and asked once on a connection', async () => {
    for (const answers of [proves('another key'), proves(mine.key, {rounds: 2}), proves(mine.key, {proof: 'AAAA'}), () => ({result: null})]) {
      calls = [];
      answer = answers;
      const {l, login} = await from();
      l.parseStatus(says('set'));
      await settled();
      l.parseStatus(says('set'));
      expect([login(), proved, methods()]).toEqual(['refused', [], ['auth.mower_proof']]);
    }
  });
  it('an older MowBite OS without the call is not asked again, one that did not answer is', async () => {
    answer = () => ({error: {code: -32601, message: 'not found', data: {reason: 'INVALID'}}});
    const old = await from();
    old.l.parseStatus(says('set'));
    await settled();
    expect([old.login(), proved, calls.length]).toEqual([undefined, [], 1]);
    vi.useFakeTimers();
    answer = () => null;
    calls = [];
    const {l, login} = await from();
    l.parseStatus(says('set'));
    await vi.advanceTimersByTimeAsync(10000);
    expect([login(), calls.length]).toEqual([undefined, 1]);
    await vi.advanceTimersByTimeAsync(15000);
    expect([login(), calls.length]).toEqual(['asking', 2]);
  });
  it('asks nothing with the login off, without an access, on OpenMower or of another mower', async () => {
    answer = proves(mine.key);
    for (const [access, state, where] of [
      [mine, 'open', address],
      [mine, 'unset', address],
      [null, 'set', address],
      [{...mine, mower_id: 'm2'}, 'set', address],
      [mine, 'set', {...address, wsPort: 9001}],
    ] as const) {
      stored.clear();
      const {l, login} = await from(access, where);
      l.parseStatus(says(state));
      expect([login(), calls]).toEqual([undefined, []]);
    }
  });
  it('a status from there never takes the access away', async () => {
    const {l} = await from();
    for (const [state, id] of [['open', 'm1'], ['unset', 'm1'], ['set', 'm2'], ['open', 'm2']]) l.parseStatus(says(state, id));
    expect(stored.get(KEPT)).toEqual({last: 'm1', list: [mine]});
    expect(reconnects).toBe(0);
  });
  it('an answer that comes after the connection changed counts for nothing', async () => {
    answer = proves(mine.key);
    const {l, accessConnected} = await from();
    l.parseStatus(says('set'));
    accessConnected(null);
    await settled();
    expect(proved).toEqual([]);
  });
  it('connected with its key the device shows up on the mower, and what goes only at home stays out of the box', async () => {
    answer = mower({'auth.devices': () => ({result: {devices: []}})});
    const {l, setAway, accessConnected} = await from();
    accessConnected(mine.key);
    setAway({address, who: 'known', login: 'in'});
    l.parseStatus(says('set'));
    await settled();
    expect(calls.map((c) => [c.topic, c.method])).toEqual([[`mowbite/auth/session/${mine.user}`, 'auth.devices']]);
    await l.confirm(v.password);
    calls = [];
    await expect(l.confirmed('host.ssh', {})).rejects.toMatchObject({code: -32600, data: {reason: 'HOME_ONLY'}});
    expect(calls).toEqual([]);
  });
});
