import type {AddressInfo} from 'node:net';
import {Duplex} from 'node:stream';
import {generate, parser, type Packet} from 'mqtt-packet';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createWebSocketStream, WebSocketServer, type WebSocket} from 'ws';
import {mowerMac} from './auth/box';
import {toB64url} from './base64';
import {NO_ID_MS, PLAIN_MS, SILENT_MS} from './homeMower';

// The app's connection with the real mqtt.js to a mower in a few lines: its broker lets a client without a login only stop,
// read the status and use the login's own topic, as MowBite OS's does once the login is set
const KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
const mine = {mower_id: 'm1', user: 'd-abcde12345', key: KEY, device_id: 'abcde12345'};
interface Mower {
  id: string | null;
  state: 'open' | 'set';
  // the key it knows for this device, and whether it has the call that shows it
  key: string | null;
  proof: boolean;
  // its status comes that much later (ms), of that schema. no state, no PUBACK
  late?: number;
  schema?: number;
  quiet?: boolean;
  deaf?: boolean;
}
let mower: Mower;
let server: WebSocketServer;
let sockets: WebSocket[];
// the passwords of the connections and what was taken from clients: topic, method
let passwords: (string | null)[];
let took: string[];
const stored = new Map<string, string>();
let drop: () => void;

function serve(ws: WebSocket) {
  sockets.push(ws);
  const s: Duplex = createWebSocketStream(ws);
  s.on('error', () => {});
  const p = parser();
  const say = (k: Packet) => !s.destroyed && s.write(generate(k));
  const tell = (topic: string, v: unknown, retain = false) => say({cmd: 'publish', topic, payload: JSON.stringify(v), qos: 0, dup: false, retain});
  let inNow = false;
  let client = '';
  p.on('packet', (k: Packet) => {
    if (k.cmd === 'connect') {
      const password = k.password ? k.password.toString() : null;
      passwords.push(password);
      client = k.clientId;
      inNow = mower.state === 'open' || (!!password && password === mower.key);
      say({cmd: 'connack', returnCode: password && !inNow ? 5 : 0, sessionPresent: false});
    } else if (k.cmd === 'pingreq') say({cmd: 'pingresp'});
    else if (k.cmd === 'subscribe') {
      say({cmd: 'suback', messageId: k.messageId!, granted: k.subscriptions.map(() => 0)});
      for (const {topic} of k.subscriptions) {
        const {id, state, schema = 1, late} = mower;
        if (topic === 'mowbite/auth/status' && id) setTimeout(() => tell(topic, {schema, mower_id: id, state}, true), late);
        if (topic === 'robot_state/json' && inNow && !mower.quiet) tell(topic, {current_state: 'IDLE'});
      }
    } else if (k.cmd === 'publish') {
      const body = k.payload.toString();
      const call = body.startsWith('{') ? (JSON.parse(body) as {method?: string; id?: string; params?: Record<string, string>}) : {};
      if (k.qos && !mower.deaf) say({cmd: 'puback', messageId: k.messageId!});
      if (!inNow && k.topic !== 'mowbite/stop' && k.topic !== 'mowbite/auth/request') return;
      took.push([k.topic, call.method].filter(Boolean).join(' '));
      if (call.method === 'auth.mower_proof') {
        const salt = new Uint8Array(12).fill(7);
        const {user, nonce} = call.params!;
        const answer = mower.proof
          ? {result: {salt: toB64url(salt), rounds: 1, proof: mowerMac(mower.key ?? toB64url(new Uint8Array(32)), salt, mower.id!, user, nonce)}}
          : {error: {code: -32601, message: 'not found'}};
        tell(`mowbite/auth/response/${client}`, {id: call.id, ...answer});
      } else if (k.topic === 'mowbite/stop') setTimeout(() => tell(`mowbite/stop/response/${client}`, {stopped: true}), 60);
      else if (k.topic === 'rpc/request') tell('rpc/response', {id: call.id, result: call.method === 'rpc.methods' ? ['rpc.methods', 'system.info', 'mowing.start'] : {ok: true}});
    }
  });
  s.on('data', (d) => p.parse(d));
}

// the app with one mower in its list, access: what this device kept for its address, known: the id kept for the entry
async function app({access, known}: {access?: object; known?: string} = {}) {
  vi.resetModules();
  const port = (server.address() as AddressInfo).port;
  stored.set('mower', 'a');
  stored.set('appMowers', JSON.stringify([{id: 'a', name: 'Garden', host: '127.0.0.1', wsPort: port}]));
  if (known) stored.set('mowerId a', JSON.stringify(known));
  const broker = `mowbite.auth.ws://127.0.0.1:${port}|`;
  if (access) stored.set(broker, JSON.stringify({last: 'm1', list: [access]}));
  vi.doMock('./native', () => ({isApp: () => true}));
  const m = await import('./mqttClient');
  const {homeStore} = await import('./homeMower');
  const mowers = await import('./mowers');
  const rpc = await import('./rpc');
  const login = await import('./auth/login');
  login.startAuthStatus();
  const c = m.getMqttClient();
  m.onTopic('robot_state/json', () => {});
  drop = () => void c.end(true);
  const kept = () => (JSON.parse(stored.get(broker) ?? '{"list":[]}') as {list: {key: string; proves?: boolean}[]}).list;
  return {m, c, rpc, login, homeStore, kept, ...mowers, who: () => homeStore.get().who};
}
// every connection ends and this mower answers from now on
const drops = async (a: {c: {connected: boolean}}, next: Partial<Mower> = {}) => {
  Object.assign(mower, next);
  sockets.forEach((s) => s.terminate());
  await soon(() => expect(a.c.connected).toBe(false));
};
const soon = (f: () => void) => vi.waitFor(f, {interval: 10, timeout: 4000});
const pause = (ms = 80) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  mower = {id: 'm1', state: 'open', key: null, proof: true};
  [sockets, passwords, took] = [[], [], []];
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });
  vi.stubGlobal('window', {location: {hostname: 'localhost'}});
  vi.stubGlobal('document', {visibilityState: 'visible', addEventListener() {}});
  // (how long an id is waited for, in a tenth of it)
  const timeout = setTimeout;
  vi.stubGlobal('setTimeout', (f: () => void, ms?: number) => timeout(f, ms === NO_ID_MS || ms === SILENT_MS || ms === PLAIN_MS ? ms / 10 : ms));
  server = new WebSocketServer({port: 0, host: '127.0.0.1'});
  server.on('connection', serve);
  await new Promise((r) => server.once('listening', r));
});
afterEach(async () => {
  drop();
  sockets.forEach((s) => s.terminate());
  await new Promise((r) => server.close(r));
  vi.doUnmock('./native');
  vi.unstubAllGlobals();
});

describe('which mower answers at home', () => {
  it('keeps the id of the first one seen and goes on as ever with it', async () => {
    const a = await app();
    await soon(() => expect(a.knownMower()).toBe('m1'));
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    await soon(() => expect(took).toContain('action'));
    expect(a.who()).toBe('known');
  });

  it('sends another one nothing but the stop and what reads, until the owner says it is this one', async () => {
    mower.id = 'm2';
    const a = await app({known: 'm1'});
    const fetched = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetched);
    await soon(() => expect(a.who()).toBe('other'));
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    a.c.publish('teleop', '{}');
    a.c.publish('mowbite/stop', '{"client":"x"}', {qos: 1});
    await expect(a.rpc.callCommand('mowing.start', {}, 500)).rejects.toMatchObject({code: 'held', message: 'another mower'});
    await expect(a.rpc.callRpc('system.info')).resolves.toEqual({ok: true});
    await expect(a.mowerFetch('/cgi-bin/schedule', {method: 'POST', body: '{}'})).rejects.toThrow('another mower');
    await a.mowerFetch('/cgi-bin/schedule');
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(took.filter((t) => !t.startsWith('rpc/request rpc.methods'))).toEqual(['mowbite/stop', 'rpc/request system.info']);
    expect(a.knownMower()).toBe('m1');

    a.confirmMower();
    expect([a.who(), a.knownMower()]).toEqual(['known', 'm2']);
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    await soon(() => expect(took).toContain('action'));
  });

  it('lets nothing out before the mower said which one it is, and asks about one that says no id', async () => {
    mower.id = null;
    const a = await app({known: 'm1'});
    await soon(() => expect(a.c.connected).toBe(true));
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    await pause();
    expect([a.who(), took]).toEqual(['unsure', []]);
    await soon(() => expect(a.homeStore.get()).toEqual({who: 'other', said: null}));
    // its own id comes late, the host was still starting: nothing to confirm
    mower.id = 'm1';
    a.c.subscribe('mowbite/auth/status');
    await soon(() => expect(a.who()).toBe('known'));
  });

  it('confirmed without an id both are this one, a third still is not', async () => {
    mower.id = null;
    const a = await app({known: 'm1'});
    await soon(() => expect(a.homeStore.get()).toEqual({who: 'other', said: null}));
    a.confirmMower();
    expect([a.who(), a.knownMower()]).toEqual(['known', 'm1']);
    const seen = new Set<string>();
    a.homeStore.subscribe(() => seen.add(a.c.connected ? a.who() : 'gone'));
    const again = async () => {
      sockets.forEach((s) => s.terminate());
      await soon(() => expect(a.c.connected).toBe(false));
      await soon(() => expect(a.c.connected).toBe(true));
      await pause(200);
    };
    mower.id = 'm1';
    await again();
    mower.id = null;
    await again();
    expect([a.who(), seen.has('other')]).toEqual(['known', false]);
    // (nothing goes to a third either before it says who it is)
    mower.id = 'm2';
    mower.late = 60;
    await drops(a);
    a.c.once('connect', () => a.c.publish('action', 'mower_logic:idle/start_mowing'));
    await soon(() => expect(a.who()).toBe('other'));
    expect(took).toEqual([]);
    // and stays that on the next connection until it says who it is
    mower.late = 300;
    await again();
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    await pause(400);
    expect([a.who(), took]).toEqual(['other', []]);
    mower.id = null;
    await again();
    await soon(() => expect(a.who()).toBe('known'));
  }, 15000);

  it('one that says nothing at all is asked about too', async () => {
    Object.assign(mower, {id: null, quiet: true});
    const a = await app({known: 'm1'});
    await soon(() => expect(a.c.connected).toBe(true));
    await pause(1200);
    expect(a.who()).toBe('unsure');
    await soon(() => expect(a.homeStore.get()).toEqual({who: 'other', said: null}));
  });

  it('gets nothing but the stop while mqtt.js sends that one again, before it says it is connected', async () => {
    const a = await app({known: 'm1'});
    await soon(() => expect(a.who()).toBe('known'));
    await a.rpc.callRpc('rpc.methods');
    mower.deaf = true;
    const {sendStop} = await import('./remoteStop');
    void sendStop();
    await soon(() => expect(took).toContain('mowbite/stop'));
    await drops(a, {id: 'm2'});
    took = [];
    let said = false;
    a.c.once('connect', () => (said = true));
    await soon(() => expect(took).toEqual(['mowbite/stop']));
    expect([a.c.connected, said]).toEqual([true, false]);
    a.c.publish('teleop', '{}');
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    await expect(a.rpc.callCommand('mowing.start', {}, 500)).rejects.toMatchObject({message: 'offline'});
    const saves = a.rpc.callRpc('map.area_properties.set', {}, 3000).catch((e: Error) => e.message);
    mower.deaf = false;
    sockets.forEach((s) => s.terminate());
    await soon(() => expect(a.who()).toBe('other'));
    expect(await saves).not.toEqual({ok: true});
    expect(took.filter((t) => !t.includes('stop') && !t.includes('rpc.methods'))).toEqual([]);
  });

  it('a call that only ends something waits until its mower said who it is', async () => {
    mower.late = 400;
    const a = await app({known: 'm1'});
    await soon(() => expect(a.c.connected).toBe(true));
    expect(a.who()).toBe('unsure');
    await expect(a.rpc.callStop('manual_mowing.blade_off', {}, 2000)).resolves.toEqual({ok: true});
    await drops(a, {id: 'm2'});
    await soon(() => expect(a.c.connected).toBe(true));
    took = [];
    await expect(a.rpc.callStop('manual_mowing.blade_off', {}, 2000)).rejects.toMatchObject({message: 'another mower'});
    expect(took).toEqual([]);
    // its own back again
    await drops(a, {id: 'm1'});
    await soon(() => expect(a.c.connected).toBe(true));
    await expect(a.rpc.callStop('manual_mowing.blade_off', {}, 2000)).resolves.toEqual({ok: true});
  });

  it('a change over http waits for that too', async () => {
    mower.late = 300;
    const a = await app({known: 'm1'});
    const asked = vi.fn(async () => new Response('ok'));
    vi.stubGlobal('fetch', asked);
    await soon(() => expect(a.c.connected).toBe(true));
    const saved = a.mowerFetch('http://127.0.0.1/cgi-bin/schedule', {method: 'POST'});
    await pause(50);
    expect(asked).not.toHaveBeenCalled();
    await saved;
    expect(asked).toHaveBeenCalledTimes(1);
    await drops(a, {id: 'm2'});
    await soon(() => expect(a.c.connected).toBe(true));
    await expect(a.mowerFetch('http://127.0.0.1/cgi-bin/schedule', {method: 'POST'})).rejects.toThrow('another mower');
    await a.mowerFetch('http://127.0.0.1/cgi-bin/schedule');
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('OpenMower, whose entry never had an id, is as ever', async () => {
    mower.id = null;
    const a = await app();
    await soon(() => expect(a.c.connected).toBe(true));
    a.c.publish('action', 'mower_logic:idle/start_mowing');
    await soon(() => expect(took).toEqual(['action']));
    expect(a.who()).toBe('known');
  });

  it('stays another one over a reconnect, until its own is back', async () => {
    mower.id = 'm2';
    const a = await app({known: 'm1'});
    await soon(() => expect(a.who()).toBe('other'));
    mower.id = 'm1';
    sockets.forEach((s) => s.terminate());
    await soon(() => expect(a.who()).toBe('known'));
  });
});

describe("this device's key at home", () => {
  beforeEach(() => Object.assign(mower, {state: 'set', key: KEY}));

  it('goes out only after the mower showed that it knows it, calls made meanwhile wait', async () => {
    const a = await app({access: {...mine, proves: true}});
    const info = a.rpc.callRpc('system.info');
    await expect(info).resolves.toEqual({ok: true});
    expect(passwords).toEqual([null, KEY]);
    expect(took.indexOf('mowbite/auth/request auth.mower_proof')).toBe(0);
    // and anew on the next connection
    sockets.forEach((s) => s.terminate());
    await soon(() => expect(passwords).toEqual([null, KEY, null, KEY]));
  });

  it("never reaches one that only says it's this mower: this device signs in there", async () => {
    mower.key = null;
    const a = await app({access: {...mine, proves: true}});
    const status = {mower_id: 'm1', state: 'set'} as Parameters<typeof a.login.authView>[0];
    await soon(() => expect(a.login.authView(status)).toBe('login'));
    sockets.forEach((s) => s.terminate());
    await soon(() => expect(passwords.length).toBe(2));
    await pause();
    expect(passwords).toEqual([null, null]);
    expect(a.kept()).toEqual([{...mine, proves: true}]);
  });

  it('nor one that says it has no such call, once the mower had it', async () => {
    mower.proof = false;
    const a = await app({access: {...mine, proves: true}});
    const status = {mower_id: 'm1', state: 'set'} as Parameters<typeof a.login.authView>[0];
    await soon(() => expect(a.login.authView(status)).toBe('login'));
    expect(passwords).toEqual([null]);
  });

  it('goes to an older MowBite OS as ever, and is asked for once one can', async () => {
    mower.proof = false;
    const a = await app({access: mine});
    await soon(() => expect(took).toContain('mowbite/auth/request auth.mower_proof'));
    await pause();
    expect([passwords, a.kept()]).toEqual([[KEY], [mine]]);
    mower.proof = true;
    sockets.forEach((s) => s.terminate());
    await soon(() => expect(a.kept()).toEqual([{...mine, proves: true}]));
    expect(passwords).toEqual([KEY, KEY]);
  });

  it('with the login turned off meanwhile the waiting calls go out without it', async () => {
    mower.state = 'open';
    const a = await app({access: {...mine, proves: true}});
    await expect(a.rpc.callRpc('system.info')).resolves.toEqual({ok: true});
    expect([passwords, a.kept()]).toEqual([[null], []]);
  });

  it('a call that waits for it still goes out when the connection drops meanwhile, for longer than the wait', async () => {
    mower.late = 60000;
    const a = await app({access: {...mine, proves: true}});
    const {keyAwaited} = await import('./auth/access');
    await soon(() => expect(keyAwaited()).toBe(true));
    const off = a.rpc.callStop('manual_mowing.blade_off', {}, 9000);
    server.off('connection', serve);
    const refuse = (ws: WebSocket) => ws.terminate();
    server.on('connection', refuse);
    await drops(a, {late: 0});
    expect(keyAwaited()).toBe(false);
    await pause(3200);
    server.off('connection', refuse);
    server.on('connection', serve);
    await expect(off).resolves.toEqual({ok: true});
  }, 15000);

  it('goes to one with a newer status as well, after its proof', async () => {
    mower.schema = 2;
    await app({access: {...mine, proves: true}});
    await soon(() => expect(passwords).toEqual([null, KEY]));
  });

  it('a stop pressed while it is asked for gets its answer before the connection ends', async () => {
    mower.late = 150;
    const a = await app({access: {...mine, proves: true}});
    const {sendStop} = await import('./remoteStop');
    // (as the mower is asked for its proof, its answer to the stop takes longer)
    await new Promise<void>((r) => a.c.on('packetsend', (p) => p.cmd === 'publish' && p.payload.toString().includes('mower_proof') && r()));
    expect(passwords).toEqual([null]);
    await expect(sendStop()).resolves.toBe('stopped');
    await soon(() => expect(passwords).toEqual([null, KEY]));
  });

  it('a command never waits for it', async () => {
    mower.late = 150;
    const a = await app({access: {...mine, proves: true}});
    const {keyAwaited} = await import('./auth/access');
    await soon(() => expect(keyAwaited()).toBe(true));
    await expect(a.rpc.callCommand('mowing.start', {}, 2000)).rejects.toMatchObject({message: 'offline'});
    // (what reads does)
    await expect(a.rpc.callRpc('system.info', [], 1500)).resolves.toEqual({ok: true});
    await soon(() => expect(passwords).toEqual([null, KEY]));
    await pause();
    expect(took).not.toContain('rpc/request mowing.start');
  });
});
