import {EventEmitter} from 'node:events';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {AwayAddress} from './away';
import type {OtherMower} from './settings';

const ADDRESS = '100.101.102.103';
const ID = 'm1';
const own = (host = ADDRESS, mowerId = ID): AwayAddress => ({host, wsPort: 9002, mowerId, auto: true});
const byHand: AwayAddress = {host: '10.8.0.5', wsPort: 9002, mowerId: ID};
const remote = {available: true, enabled: true, state: 'on', reason: null, name: 'MowBite.tail1234.ts.net', address: ADDRESS as string | null, expires: null, port: 9002};

const stored = new Map<string, string>();
let client: EventEmitter;
let says: Record<'mowbite/auth/status' | 'mowbite/host/remote', (v: unknown) => void>;
let app: boolean;

async function load(mower: Partial<OtherMower> = {}, looked = 'a') {
  vi.resetModules();
  client = new EventEmitter();
  stored.clear();
  stored.set('mower', looked);
  stored.set('appMowers', JSON.stringify([{id: 'a', name: 'Garden', host: '192.168.2.170', ...mower}, {id: 'b', name: 'Other', host: '192.168.2.171'}]));
  vi.doMock('./native', () => ({isApp: () => app}));
  says = {} as typeof says;
  const keeps = (topic: keyof typeof says) => {
    let now: unknown = null;
    const ls = new Set<() => void>();
    says[topic] = (v) => {
      now = v;
      ls.forEach((l) => l());
    };
    return {get: () => now, subscribe: (l: () => void) => (ls.add(l), () => void ls.delete(l))};
  };
  const status = keeps('mowbite/auth/status');
  const told = keeps('mowbite/host/remote');
  vi.doMock('./mqttClient', () => ({getMqttClient: () => client}));
  vi.doMock('./auth/login', () => ({authStatus: status, startAuthStatus() {}}));
  vi.doMock('./remoteAccess', () => ({remoteAccess: told.get, onRemoteAccess: told.subscribe, forgetRemote: async () => {}}));
  return {...(await import('./remoteAddress')), ...(await import('./mowers')), ...(await import('./away'))};
}
const kept = () => {
  const {away, noAway} = (JSON.parse(stored.get('appMowers')!) as OtherMower[])[0];
  return {away: away ?? null, noAway: noAway ?? null};
};
const hears = (r: Partial<typeof remote> = {}, mower_id = ID) => {
  says['mowbite/auth/status']({mower_id});
  says['mowbite/host/remote']({...remote, ...r});
};

beforeEach(() => {
  app = true;
  vi.stubGlobal('localStorage', {getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k)});
  vi.stubGlobal('window', {location: {hostname: 'localhost'}});
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const m of ['./native', './mqttClient', './auth/login', './remoteAccess']) vi.doUnmock(m);
});

it('enters the address the mower tells at home, for the next connection too', async () => {
  const m = await load();
  m.startRemoteAddress();
  says['mowbite/host/remote'](remote);
  // whose it is comes with the id
  expect(kept().away).toBeNull();
  says['mowbite/auth/status']({mower_id: ID});
  expect(kept()).toEqual({away: own(), noAway: null});
  expect(m.selectedMower()?.away).toEqual(own());
  expect(JSON.parse(stored.get('appMowers')!)[1]).toEqual({id: 'b', name: 'Other', host: '192.168.2.171'});
  // a new one replaces its own
  hears({address: '100.64.0.7'});
  expect(kept().away).toEqual(own('100.64.0.7'));
  hears({address: '100.64.0.7'}, 'm2');
  expect(kept().away).toEqual(own('100.64.0.7', 'm2'));
});

it.each<[string, Partial<typeof remote>]>([
  ['none yet', {address: null}],
  ['a public one', {address: '8.8.8.8'}],
  ['one at home', {address: '192.168.2.170'}],
  ['a different port', {port: 9001}],
])('leaves out %s', async (_, r) => {
  (await load()).startRemoteAddress();
  hears(r);
  expect(kept().away).toBeNull();
});

it("leaves the entry alone while another mower answers at home, and takes the new one's address once the owner says it's this one", async () => {
  const {startRemoteAddress, confirmMower, knownMower} = await load({away: own()});
  const {homeConnected, homeSaid} = await import('./homeMower');
  startRemoteAddress();
  homeConnected({id: knownMower(), plain: false});
  homeSaid({id: knownMower(), plain: false}, 'm2');
  hears({address: '100.99.98.97'}, 'm2');
  expect(kept().away).toEqual(own());
  confirmMower();
  expect(kept().away).toEqual(own('100.99.98.97', 'm2'));
  expect(knownMower()).toBe('m2');
});

it('takes nothing from away, nor an id of the connection before', async () => {
  const m = await load();
  m.startRemoteAddress();
  m.setAway({address: byHand, who: 'known'});
  hears();
  expect(kept().away).toBeNull();
  m.setAway(null);
  says['mowbite/auth/status']({mower_id: ID});
  client.emit('close');
  says['mowbite/host/remote'](remote);
  expect(kept().away).toBeNull();
});

it('leaves one entered by hand, and what the owner took out', async () => {
  let m = await load({away: byHand});
  m.startRemoteAddress();
  hears();
  expect(kept().away).toEqual(byHand);
  // taken out, that one stays out, a new one of the mower goes in
  m = await load({away: own()});
  m.startRemoteAddress();
  m.enterAway('a', undefined);
  expect(kept()).toEqual({away: null, noAway: ADDRESS});
  hears();
  expect(kept().away).toBeNull();
  hears({address: '100.64.0.7'});
  expect(kept()).toEqual({away: own('100.64.0.7'), noAway: null});
});

it('goes with the sign-in, one entered by hand stays', async () => {
  let m = await load({away: own()});
  await m.signOutRemote();
  expect(kept()).toEqual({away: null, noAway: null});
  m = await load({away: byHand});
  await m.signOutRemote();
  expect(kept().away).toEqual(byHand);
});

it('only in the app, not in the demo', async () => {
  app = false;
  let m = await load();
  m.startRemoteAddress();
  hears();
  expect(kept().away).toBeNull();
  app = true;
  m = await load({}, 'demo');
  m.startRemoteAddress();
  hears();
  expect(kept().away).toBeNull();
});

it('knows its address by the number and the name', async () => {
  const {isRemoteAddress} = await load();
  const at = (host: string) => isRemoteAddress({host, wsPort: 9002}, remote as never);
  expect([at(ADDRESS), at('mowbite.tail1234.ts.net'), at('10.8.0.5'), isRemoteAddress(undefined, remote as never)]).toEqual([true, true, false, false]);
  expect(isRemoteAddress({host: 'null', wsPort: 9002}, {...remote, name: null, address: null} as never)).toBe(false);
});
