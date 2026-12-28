import {EventEmitter} from 'node:events';
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {AwayAddress} from './away';

// stands in for mqtt.js: which address each try takes and with what, what went out and what was asked for
class FakeMqtt extends EventEmitter {
  connected = false;
  sent: [string, string][] = [];
  subscribed: string[] = [];
  destroyed = 0;
  stream = {destroy: () => this.destroyed++, socket: Object.assign(new EventTarget(), {readyState: 0})};
  constructor(
    public url: string,
    public options: {protocolVersion?: number; clientId?: string; username?: string; password?: string; connectTimeout?: number; transformWsUrl: (url: string) => string},
  ) {
    super();
    this.options.clientId = 'mb_x';
  }
  subscribe(t: string | string[]) {
    this.subscribed.push(...[t].flat());
  }
  publish(t: string, m: string) {
    this.sent.push([t, m]);
  }
  // the address the next try goes to
  at() {
    return this.options.transformWsUrl(this.url);
  }
  reach() {
    this.stream.socket.dispatchEvent(new Event('open'));
  }
  open() {
    this.reach();
    this.connected = true;
    this.emit('connect');
  }
  // a try that failed, or the connection dropped, and the next try beginning
  close() {
    this.connected = false;
    this.emit('close');
    this.stream.socket = Object.assign(new EventTarget(), {readyState: 0});
    this.emit('reconnect');
    return Promise.resolve();
  }
  says(topic: string, v: unknown) {
    this.emit('message', topic, Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)), {retain: true});
  }
}

const access = {user: 'd-abcdefghij', key: 'secret'};
const kept = {...access, mower_id: 'm1', device_id: 'abcdefghij'};
const HOME = 'ws://192.168.2.170:9001';
const load = async (away?: AwayAddress, page?: {hostname: string; config?: object}) => {
  vi.resetModules();
  let made: FakeMqtt | null = null;
  vi.doMock('mqtt', () => ({default: {connect: (url: string, o: FakeMqtt['options']) => (made = new FakeMqtt(url, {...o}))}}));
  vi.doMock('./mowers', () => ({isDemo: () => false, selectedMower: () => (page ? null : {id: 'a', name: '', host: '192.168.2.170', away}), knownMower: () => null, noteMower() {}, expectedMower: () => ({id: null, plain: false}), WS_PORT: 9001, writeStored: () => {}}));
  vi.doMock('./auth/access', () => ({connectAccess: () => access, accessConnected() {}, accessTurnedDown() {}, awaitKey() {}, dropAllAccess() {}}));
  vi.stubGlobal('window', {location: {hostname: page?.hostname ?? 'localhost'}, __MOWER_CONFIG__: page?.config});
  vi.stubGlobal('document', {visibilityState: 'visible', addEventListener() {}});
  vi.stubGlobal('localStorage', {getItem: () => null, setItem() {}, removeItem() {}});
  const m = await import('./mqttClient');
  const {awayStore, allowRelease} = await import('./away');
  const got: string[] = [];
  m.onTopic('robot_state/json', (p) => got.push(p.toString()));
  m.onTopic('rpc/response', (p) => got.push(p.toString()));
  const c = made! as FakeMqtt;
  return {m, c, got, allowRelease, awayStore, who: () => awayStore.get()?.who ?? null};
};
const call = (method: string) => JSON.stringify({method, id: '1'});
const OS: AwayAddress = {host: '100.101.102.103', wsPort: 9002, mowerId: 'm1'};
const OM: AwayAddress = {host: '10.8.0.5', wsPort: 9001, mine: true};

afterEach(() => {
  for (const m of ['mqtt', './mowers', './auth/access']) vi.doUnmock(m);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('a mower with a second address', () => {
  it('without one every try goes home, with the time and the access as ever', async () => {
    const {c, who} = await load();
    expect(c.options.connectTimeout).toBeUndefined();
    await c.close();
    expect([c.at(), who(), c.options.password]).toEqual([HOME, null, 'secret']);
    c.open();
    c.publish('teleop', 'x');
    expect(c.sent).toEqual([['teleop', 'x']]);
  });

  it('tries home first, then in turns, and home first again after a connection', async () => {
    const {c} = await load(OS);
    expect(c.at()).toBe(HOME);
    await c.close();
    expect(c.at()).toBe('ws://100.101.102.103:9002');
    await c.close();
    expect(c.at()).toBe(HOME);
    await c.close();
    c.open();
    await c.close();
    expect(c.at()).toBe(HOME);
  });

  it('stays at home when the mower there answers but turns the login down', async () => {
    const {c} = await load(OS);
    c.reach();
    c.emit('error', Object.assign(new Error('refused'), {code: 5}));
    await c.close();
    expect(c.at()).toBe(HOME);
  });

  it("never takes this device's key to the second address, and MQTT 5 neither", async () => {
    const {c} = await load(OS);
    expect(c.options.password).toBe('secret');
    await c.close();
    expect([c.options.username, c.options.password, c.options.protocolVersion]).toEqual([undefined, undefined, 4]);
    await c.close();
    expect(c.options.password).toBe('secret');
  });

  it('goes straight back there with the key once the mower proved itself, for that one try', async () => {
    const {c, m, awayStore} = await load(OS);
    await c.close();
    c.open();
    // not before it's known which mower it is
    m.connectProved(kept);
    expect(c.destroyed).toBe(0);
    c.says('mowbite/auth/status', {mower_id: 'm1', state: 'set'});
    c.publish('mowbite/auth/session/d-abcdefghij', call('auth.devices'));
    c.publish('mowbite/auth/request', call('auth.start'));
    c.publish('mowbite/auth/request', call('auth.mower_proof'));
    expect(c.sent).toEqual([['mowbite/remote/auth/request', call('auth.mower_proof')]]);
    m.connectProved(kept);
    expect(c.destroyed).toBe(1);
    await c.close();
    expect([c.at(), c.options.username, c.options.password, c.options.protocolVersion]).toEqual(['ws://100.101.102.103:9002', 'd-abcdefghij', 'secret', 4]);
    c.subscribed = [];
    c.sent = [];
    c.open();
    expect(c.subscribed).toContain('rpc/remote/d-abcdefghij/response');
    c.publish('rpc/request', call('mowing.start'));
    expect(c.sent).toEqual([]);
    c.says('mowbite/auth/status', {mower_id: 'm1', state: 'set'});
    expect(awayStore.get()?.login).toBe('in');
    c.publish('rpc/request', call('mowing.start'));
    c.publish('mowbite/auth/session/d-abcdefghij', call('auth.devices'));
    c.publish('mowbite/auth/session/d-zzzzzzzzzz', call('auth.devices'));
    c.publish('teleop', 'x');
    expect(c.sent).toEqual([
      ['rpc/remote/d-abcdefghij/request', call('mowing.start')],
      ['mowbite/remote/auth/session/d-abcdefghij', call('auth.devices')],
    ]);
    // the next connection from away asks anew
    await c.close();
    expect(c.at()).toBe(HOME);
    await c.close();
    expect([c.at(), c.options.password, awayStore.get()?.login]).toEqual(['ws://100.101.102.103:9002', undefined, undefined]);
  });

  it('ended for a new connection at once it tries there first, then home', async () => {
    const {c, m} = await load(OS);
    await c.close();
    c.open();
    m.reconnectHere();
    await c.close();
    expect(c.at()).toBe('ws://100.101.102.103:9002');
    await c.close();
    expect(c.at()).toBe(HOME);
  });

  it('a proof is for a few seconds: a phone that slept in between asks again', async () => {
    vi.useFakeTimers();
    const {c, m} = await load(OS);
    await c.close();
    c.open();
    c.says('mowbite/auth/status', {mower_id: 'm1', state: 'set'});
    m.connectProved(kept);
    vi.advanceTimersByTime(10001);
    await c.close();
    expect([c.at(), c.options.password]).toEqual(['ws://100.101.102.103:9002', undefined]);
  });

  it('OpenMower at the second address never gets a key', async () => {
    const {c, m} = await load(OM);
    await c.close();
    c.open();
    m.connectProved(kept);
    expect(c.destroyed).toBe(0);
    await c.close();
    await c.close();
    expect([c.at(), c.options.password]).toEqual(['ws://10.8.0.5:9001', undefined]);
  });

  it('an address on the internet is never taken', async () => {
    const {c} = await load({...OS, host: '8.8.8.8'});
    await c.close();
    expect(c.at()).toBe(HOME);
  });

  it('MowBite OS: hands nothing on and lets no command out before the mower said which one it is', async () => {
    const {c, got, who} = await load(OS);
    await c.close();
    c.open();
    expect(c.subscribed[0]).toBe('mowbite/auth/status');
    expect(c.subscribed).toContain('rpc/remote/mb_x/response');
    c.says('robot_state/json', 'state');
    c.publish('rpc/request', call('mowing.start'));
    expect([got, c.sent, who()]).toEqual([[], [], 'unsure']);
    c.says('mowbite/auth/status', {mower_id: 'm1', state: 'open'});
    expect([got, who()]).toEqual([['state'], 'known']);
    c.publish('rpc/request', call('mowing.start'));
    c.publish('rpc/request', call('host.ssh'));
    c.publish('teleop', 'x');
    c.publish('action', 'mower_logic:idle/start_mowing');
    expect(c.sent).toEqual([['rpc/remote/mb_x/request', call('mowing.start')]]);
    c.says('rpc/remote/mb_x/response', 'answer');
    expect(got).toEqual(['state', 'answer']);
  });

  it('another mower at the address is left at once, nothing of it is shown', async () => {
    const {c, got, who} = await load(OS);
    await c.close();
    c.open();
    c.says('robot_state/json', 'state');
    c.says('mowbite/auth/status', {mower_id: 'm2', state: 'open'});
    c.says('robot_state/json', 'state');
    c.publish('mowbite/stop', '{}');
    expect([got, c.sent, c.destroyed, who()]).toEqual([[], [], 1, 'other']);
    await c.close();
    expect([c.at(), who()]).toEqual([HOME, null]);
  });

  it('what was held back of one connection never comes in the next', async () => {
    const {c, got} = await load(OS);
    await c.close();
    c.open();
    c.says('robot_state/json', 'old');
    await c.close();
    await c.close();
    c.open();
    c.says('mowbite/auth/status', {mower_id: 'm1'});
    expect(got).toEqual([]);
  });

  it('OpenMower: commands only once the owner said it is theirs', async () => {
    for (const mine of [true, undefined]) {
      const {c, got} = await load({...OM, mine});
      await c.close();
      c.open();
      c.says('robot_state/json', 'state');
      expect(got).toEqual(['state']);
      c.publish('action', 'mower_logic:idle/start_mowing');
      c.publish('teleop', 'x');
      c.publish('action', 'mower_logic/reset_emergency');
      expect(c.sent).toEqual(mine ? [['action', 'mower_logic:idle/start_mowing']] : []);
    }
  });

  it('an emergency is let go of only right after the question, once each time', async () => {
    vi.useFakeTimers();
    for (const [address, send, wire] of [
      [OS, ['rpc/request', call('emergency.reset')], 'rpc/remote/mb_x/request'],
      [OM, ['action', 'mower_logic/reset_emergency'], 'action'],
    ] as const) {
      const {c, allowRelease} = await load(address);
      await c.close();
      c.open();
      c.says('mowbite/auth/status', address === OS ? {mower_id: 'm1'} : '');
      c.publish(send[0], send[1]);
      expect(c.sent).toEqual([]);
      allowRelease();
      c.publish(send[0], send[1]);
      c.publish(send[0], send[1]);
      expect(c.sent).toEqual([[wire, send[1]]]);
      allowRelease();
      vi.advanceTimersByTime(3001);
      c.publish(send[0], send[1]);
      expect(c.sent).toHaveLength(1);
    }
  });

  it('looks for home while connected from away and goes there first once it answers', async () => {
    vi.useFakeTimers();
    const opened: {url: string; onopen?: () => void; onerror?: () => void; close(): void}[] = [];
    vi.stubGlobal('WebSocket', class {
      onopen?: () => void;
      onerror?: () => void;
      constructor(public url: string) {
        opened.push(this);
      }
      close() {}
    });
    const {c} = await load(OS);
    vi.advanceTimersByTime(60000);
    expect(opened).toHaveLength(0);
    await c.close();
    c.open();
    c.says('mowbite/auth/status', {mower_id: 'm1'});
    vi.advanceTimersByTime(60000);
    expect(opened.map((w) => w.url)).toEqual([HOME]);
    opened[0].onerror!();
    expect(c.destroyed).toBe(0);
    vi.advanceTimersByTime(60000);
    opened[1].onopen!();
    expect(c.destroyed).toBe(1);
    await c.close();
    expect(c.at()).toBe(HOME);
  });
});

describe('a page that came from the mower', () => {
  const load9001 = (hostname: string) => `ws://${hostname}:9001`;
  it('over Tailscale: MowBite OS from away all the time, without this device\'s key', async () => {
    vi.stubEnv('NEXT_PUBLIC_MOWER_MQTT_WS_URL', '');
    for (const hostname of ['mowbite.tail1234.ts.net', '100.101.102.103']) {
      const {c, who} = await load(undefined, {hostname});
      expect([c.at(), who(), c.options.password, c.options.protocolVersion]).toEqual([`ws://${hostname}:9002`, 'known', undefined, 4]);
      await c.close();
      expect([c.at(), who()]).toEqual([`ws://${hostname}:9002`, 'known']);
      c.open();
      c.publish('teleop', 'x');
      expect(c.sent).toEqual([]);
    }
  });
  it('by a name without a dot: home first, from away when that does not answer', async () => {
    vi.stubEnv('NEXT_PUBLIC_MOWER_MQTT_WS_URL', '');
    const {c, who} = await load(undefined, {hostname: 'mowbite'});
    expect([c.at(), who()]).toEqual([load9001('mowbite'), null]);
    await c.close();
    expect([c.at(), who()]).toEqual(['ws://mowbite:9002', 'known']);
  });
  it('from the container, whose config names the broker, or at home: never from away', async () => {
    vi.stubEnv('NEXT_PUBLIC_MOWER_MQTT_WS_URL', '');
    for (const page of [{hostname: 'mowbite.tail1234.ts.net', config: {mqttUrl: ''}}, {hostname: 'openmower', config: {mqttUrl: ''}}, {hostname: '192.168.2.170'}, {hostname: 'mower.local'}]) {
      const {c, who} = await load(undefined, page);
      await c.close();
      expect([c.at(), who()], page.hostname).toEqual([load9001(page.hostname), null]);
    }
  });
});
