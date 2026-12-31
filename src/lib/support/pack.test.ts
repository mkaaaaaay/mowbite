import {strFromU8, unzipSync} from 'fflate';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MowerMap} from '@/hooks/useMowerMap';
import {noteCall, noteLink} from '../callLog';
import {demoFetch} from '../demo/api';
import {demoMap, DEMO_PARAMS} from '../demo/garden';
import {createWorld, type World} from '../demo/world';
import {forget} from '../fresh';
import {defaultNotify, serializeNotify} from '../notify';
import {MOWER_MODELS, type MowerSizes} from '../mowerBody';
import {TOPIC} from '../openmower';
import {collect, type CollectInput} from './collect';
import {NEVER_READ, OS} from './fields';
import {buildParts, knownOf, MAX_ZIP, pack, withNote, type Built} from './pack';
import {Redactor, type KnownValues} from './redact';

// The whole package from the demo mower: what it asks and of whom, what comes out with values planted in every source,
// and what the final check and the limits do.

const fetched: string[] = [];
let plant = false;
let hang: string | null = null;
// the app's name of the mower and its sizes, with no values planted
let named: {name: string; sizes: MowerSizes} | null = null;
// more known values, as if the owner had named things with them
let extra: KnownValues['values'] = [];
// MowBite OS: no cgi at all, its methods with planted values (osAnswers below)
let osMode = false;
const called: string[] = [];

vi.mock('../mowers', async (orig) => ({
  ...(await orig<typeof import('../mowers')>()),
  apiBase: () => 'http://mower.test:8082',
  mowerFetch: async (url: string, init?: RequestInit) => {
    fetched.push(url);
    if (hang && url.includes(hang)) return new Promise<Response>(() => {});
    if (osMode) return new Response('', {status: 404});
    const res = await demoFetch(url, init);
    if (!plant) return res;
    const path = new URL(url).pathname;
    const add = PLANTED_HTTP[path];
    if (path === '/cgi-bin/notify') return new Response(PLANTED_NOTIFY, {headers: {'content-type': 'text/plain'}});
    if (path === '/cgi-bin/update' && res.ok) {
      const u = await res.json();
      return new Response(JSON.stringify({...u, status: {...u.status, os_env: `${C.envLat} ${C.envLon} 85.1`}}), {headers: res.headers});
    }
    return add ? new Response(((await res.text()) + '\n' + add).replace(/^net_ip .*$/m, `net_ip ${C.ip}`), {headers: res.headers}) : res;
  },
}));

type Answers = Record<string, (x: unknown) => unknown>;
const rpc = vi.hoisted(() => ({
  world: null as World | null,
  pending: new Map<string, (m: {result?: unknown; error?: {code: number; message: string}}) => void>(),
  n: 0,
  // MowBite OS: answers the demo hasn't, and each answer with the values planted
  os: null as {extra: Answers; planted: Answers; silent?: string} | null,
}));
vi.mock('../rpc', async (orig) => {
  const real = await orig<typeof import('../rpc')>();
  const call = <T,>(method: string, params: unknown = []): Promise<T> =>
    new Promise((resolve, reject) => {
      const id = String(++rpc.n);
      rpc.pending.set(id, (m) => (m.error ? reject(new real.RpcError(method, m.error.code, m.error.message)) : resolve(m.result as T)));
      rpc.world!.published('rpc/request', JSON.stringify({id, method, params}));
    });
  return {
    ...real,
    rpcMethods: async () => new Set([...(await call<string[]>('rpc.methods')), ...(rpc.os ? Object.keys(rpc.os.extra) : [])]),
    callRpc: async <T,>(method: string, params: unknown = []) => {
      called.push(method);
      if (rpc.os) {
        if (method === rpc.os.silent) throw new Error('timed out');
        const extra = rpc.os.extra[method];
        const result = extra ? extra(params) : await call<unknown>(method, params);
        return (plant ? (rpc.os.planted[method]?.(result) ?? result) : result) as T;
      }
      const result = await call<T>(method, params);
      // a line in the mower's log and an event as it may come, from a mower with planted values
      if (plant && method === 'logs.recent') return [...(result as object[]), ...PLANTED_RPC_LOG] as T;
      if (plant && method === 'events.history') return [...(result as object[]), ...PLANTED_EVENTS] as T;
      return result;
    },
  };
});

// what may not leave, planted in every source
const C = {
  ssid: 'CanaryNet',
  ip: '10.77.1.23',
  mac: 'aa:bb:cc:dd:ee:ff',
  email: 'canary@example.org',
  host: 'canary-mower',
  user: 'canaryuser',
  password: 'canarypw',
  mountpoint: 'CANARYMP',
  caster: 'caster.canary.de',
  lat: '52.123456',
  lon: '9.654321',
  area: 'Canary Garden',
  name: 'Canary Mower',
  push: 'push.canary-example.org',
  topic: 'canarytopic123',
  // the demo mower's own address in its network
  lan: '192.168.178.42',
  // an area renamed or gone since, only the events and logs have it
  oldArea: 'Kirschbaumwiese',
  // casters the ntrip client switched between, as MowBite OS logs it
  caster2: 'rtk2go.com',
  mountpoint2: 'MKAYBASE7',
  caster3: 'www.sapos-ntrip.de',
  mountpoint3: 'VRS_3_4G_NI',
  // the datum in OpenMower's .env, as the updater shows it
  envLat: '52.2734561',
  envLon: '9.7812345',
};
const PLANTED = Object.values(C);
const PLANTED_HTTP: Record<string, string> = {
  '/cgi-bin/roslog': [
    `${Date.now() / 1000 - 100} WARN /wifi: CTRL-EVENT-CONNECTED ssid="${C.ssid}" at ${C.ip} (${C.mac})`,
    `${Date.now() / 1000 - 90} ERROR /ntrip_client: http://${C.user}:${C.password}@${C.caster}:2101/${C.mountpoint} refused`,
    `${Date.now() / 1000 - 80} WARN /mower_logic: lat ${C.lat} lon ${C.lon} in ${C.area}`,
    `${Date.now() / 1000 - 75} WARN /mower_logic: skipped ${C.oldArea} at ${C.envLat} ${C.envLon}`,
  ].join('\n'),
  '/cgi-bin/plannerlog': [
    `${Date.now() / 1000 - 70} WARN reading /home/${C.user}/plans/x.json for ${C.area}`,
    `${Date.now() / 1000 - 60} INFO mail ${C.email} from ${C.host}.fritz.box`,
  ].join('\n'),
  '/cgi-bin/system': '',
};
const PLANTED_NOTIFY = serializeNotify({
  ...defaultNotify('en', `http://${C.host}.fritz.box:8082`, C.name),
  server: `https://${C.push}`,
  topic: C.topic,
});
const PLANTED_RPC_LOG = [
  {t: Date.now() / 1000 - 50, level: 'WARN', node: '/mower_comms', msg: `ssid=${C.ssid} psk=${C.password}`},
  {
    t: Date.now() / 1000 - 45,
    level: 'WARN',
    node: '/ntrip',
    msg: `Corrections: Corrections from another caster or mountpoint: positions may jump (${C.caster2}:2101/${C.mountpoint2} before, now ${C.caster3}:2101/${C.mountpoint3})`,
  },
];
const PLANTED_EVENTS = [
  {type: 'AREA_START', t: Date.now() / 1000 - 40, area_name: C.area, message: `in ${C.area} near ${C.lat}, ${C.lon}`},
  {type: 'AREA_START', t: Date.now() / 1000 - 30, area_name: C.oldArea, message: `Area ${C.oldArea} skipped`},
];
const PLANTED_PARAMS = {
  ...DEMO_PARAMS,
  '/ntrip_client/host': C.caster,
  '/ntrip_client/user': C.user,
  '/ntrip_client/password': C.password,
  '/ntrip_client/mountpoint': C.mountpoint,
  '/xbot_positioning/datum_lat': Number(C.lat),
  '/xbot_positioning/datum_long': Number(C.lon),
};

function plantedMap(): MowerMap {
  const m = demoMap();
  return {...m, areas: m.areas.map((a, i) => (i === 0 ? {...a, properties: {...a.properties, name: C.area}} : a))};
}

const DAY = 86400;

const withExtra = (k: KnownValues): KnownValues => ({...k, values: [...k.values, ...extra]});

async function make(c: Partial<CollectInput> = {}, params: Record<string, unknown> = DEMO_PARAMS, map: MowerMap | null = demoMap()): Promise<Built> {
  const to = Date.now() / 1000;
  const from = to - DAY;
  const os = c.os ?? false;
  const collected = await collect({from, to, os, ...c});
  const b = buildParts({
    c: collected,
    from,
    to,
    created: to,
    appVersion: '1.5.0-test',
    os,
    params,
    map,
    state: null,
    gpsLimit: 0.2,
    sizes: named?.sizes,
    // MowBite OS's wifi as its host tells it after a change (the sheet's useHost)
    known: withExtra(knownOf(collected, {params, map, mowers: plant ? [{name: C.name, host: `${C.host}.fritz.box`}] : named ? [{name: named.name, host: 'mowbite-qqxn.local'}] : [], ssid: plant && os ? [OS_SSID] : []})),
  });
  // a wifi name nothing knows can't be told from other words in a note: the preview is there for that
  return withNote(b, plant ? `it stopped in ${C.area} at ${C.ip}, mail ${C.email}` : 'it stopped');
}

const contents = (zip: Uint8Array) => Object.entries(unzipSync(zip)).map(([name, d]) => ({name, text: strFromU8(d)}));

// the words of a package as values the owner named something with: the filters replace them all, the final check finds none
async function neverBlocks(os: boolean) {
  const words = new Set<string>();
  const first = await pack(await make({os}));
  if (!first.ok) throw new Error('no package');
  // up to 150 different words of each part, spread over it
  for (const f of contents(first.zip)) {
    const all = [...new Set(f.text.match(/[A-Za-z0-9_.:-]{3,}/g) ?? [])];
    for (let i = 0; i < all.length; i += Math.max(1, Math.ceil(all.length / 150))) words.add(all[i]);
  }
  const kinds = ['mower', 'area', 'user', 'secret', 'ssid', 'ntrip'] as const;
  extra = [...words].map((value, i) => ({kind: kinds[i % kinds.length], value}));
  const p = await pack(await make({os}));
  extra = [];
  expect(p.ok ? [] : 'hits' in p ? p.hits : p).toEqual([]);
}

describe('a support package from the demo mower', () => {
  beforeEach(() => {
    // the event history the app keeps for a while
    forget('');
    fetched.length = 0;
    plant = false;
    hang = null;
    rpc.world = createWorld(
      (topic, text) => {
        if (topic !== TOPIC.rpcResponse) return;
        const m = JSON.parse(text);
        rpc.pending.get(m.id)?.(m);
      },
      {now: Date.now(), timer: false},
    );
  });
  afterEach(() => {
    rpc.world?.stop();
    vi.useRealTimers();
  });

  it('asks only the mower, never anyone else', async () => {
    const outside = vi.spyOn(globalThis, 'fetch');
    const b = await make();
    expect(outside).not.toHaveBeenCalled();
    expect(fetched.length).toBeGreaterThan(5);
    expect(fetched.every((u) => u.startsWith('http://mower.test:8082/cgi-bin/'))).toBe(true);
    // nothing that has the mower work something out
    expect(fetched.some((u) => /planner\.plan|plan\?/.test(u))).toBe(false);
    expect(b.parts.map((p) => p.name)).toEqual(
      expect.arrayContaining(['summary.txt', 'versions.json', 'state.json', 'settings.json', 'events.json', 'log.txt', 'planner-log.txt', 'machine.tsv', 'stats.json', 'garden.json', 'track.tsv']),
    );
  });

  it('packs it without a hit of the final check, with a manifest that says what is in it', async () => {
    const b = await make();
    const p = await pack(b);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const files = contents(p.zip);
    expect(files).toEqual(p.files.map(({name, text}) => ({name, text})));
    const manifest = JSON.parse(files.find((f) => f.name === 'manifest.json')!.text);
    expect(manifest).toMatchObject({format: 1, app_version: '1.5.0-test', mower: 'openmower', window: {run: false}});
    expect(manifest.parts.map((x: {name: string}) => x.name)).toEqual(files.filter((f) => f.name !== 'manifest.json').map((f) => f.name));
    // the demo has no planner, no updater answer for a run's start
    expect(manifest.left_out).toEqual(expect.arrayContaining([{name: 'planner settings', why: 'not on this mower'}]));
    expect(files.find((f) => f.name === 'track.tsv')!.text.split('\n').length).toBeGreaterThan(1000);
    // the demo mower's address in its network
    expect(files.some((f) => f.text.includes(C.lan))).toBe(false);
  });

  it('says how long the last calls to the mower took and when the connection was gone', async () => {
    noteLink(true);
    const call = noteCall('planner.settings');
    call.sent();
    noteLink(false);
    call.sent();
    call.end('timeout');
    noteCall('planner.plan');
    const b = await make();
    const {calls} = JSON.parse(b.parts.find((p) => p.name === 'state.json')!.text) as {calls: string[]};
    const said = calls.map((l) => l.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d /, ''));
    expect(said).toEqual([
      'connection there',
      expect.stringMatching(/^planner\.settings: timeout after \d\.\d s, sent 2 times$/),
      'connection lost',
      'planner.plan: no answer yet, sent 0 times',
    ]);
  });

  it('leaves out none of the planted values: the canary', async () => {
    plant = true;
    const b = await make({}, PLANTED_PARAMS, plantedMap());
    const p = await pack(b);
    expect(p.ok ? [] : p).toEqual([]);
    if (!p.ok) return;
    const all = contents(p.zip);
    expect(PLANTED.flatMap((v) => all.filter((f) => f.text.toLowerCase().includes(v.toLowerCase())).map((f) => `${v} in ${f.name}`))).toEqual([]);
    const manifest = JSON.parse(all[0].text);
    expect(manifest.replaced).toMatchObject({ip: expect.any(Number), area: expect.any(Number), secret: expect.any(Number)});
    // the area keeps its placeholder in the map and the events
    expect(all.find((f) => f.name === 'garden.json')!.text).toContain('<area-1>');
    expect(all.find((f) => f.name === 'events.json')!.text).toContain('<area-1>');
  });

  it('marks the package when something slips past the filters', async () => {
    plant = true;
    const b = await make({}, PLANTED_PARAMS, plantedMap());
    b.parts.find((x) => x.name === 'log.txt')!.text += `\nconnected to ${C.ssid.toLowerCase()} via ${C.caster}`;
    const p = await pack(b);
    expect(p.ok).toBe(false);
    expect(!p.ok && 'hits' in p && p.hits).toEqual(expect.arrayContaining([{part: 'log.txt', kind: 'host'}]));
    // the zip is there all the same, for the owner to look at and save anyway
    expect('zip' in p && p.zip.length).toBeGreaterThan(0);
    expect('files' in p && p.files.map((f) => f.name)).toContain('log.txt');
  });

  it('looks again at a part whose text changed since it was packed', async () => {
    plant = true;
    const b = await make({}, PLANTED_PARAMS, plantedMap());
    expect((await pack(b)).ok).toBe(true);
    b.parts.find((x) => x.name === 'log.txt')!.text += `\nconnected to ${C.ssid.toLowerCase()} via ${C.caster}`;
    const p = await pack(b);
    expect(!p.ok && 'hits' in p && p.hits).toEqual(expect.arrayContaining([{part: 'log.txt', kind: 'host'}]));
  });

  it('filters the note like the rest and counts it once however often it is typed', async () => {
    plant = true;
    const b = await make({}, PLANTED_PARAMS, plantedMap());
    const once = withNote(b, `stuck in ${C.area} at ${C.ip}`);
    const twice = withNote(withNote(b, 'x'), `stuck in ${C.area} at ${C.ip}`);
    const note = once.parts.find((x) => x.name === 'note.txt')!.text;
    expect(note).toMatch(/^stuck in <area-1> at <ip-\d+>\n$/);
    expect(twice.replaced).toEqual(once.replaced);
    const none = withNote(once, '');
    expect(none.parts.some((x) => x.name === 'note.txt')).toBe(false);
    expect(once.replaced.ip).toBe((none.replaced.ip ?? 0) + 1);
    expect(once.replaced.area).toBe((none.replaced.area ?? 0) + 1);
  });

  it('never blocks on a value the filters know: every word of a package as a name, login or address', () => neverBlocks(false), 30000);

  it('packs only the parts chosen and says which are left out', async () => {
    const b = await make();
    const p = await pack(b, (n) => n !== 'track.tsv' && n !== 'garden.json');
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const names = contents(p.zip).map((f) => f.name);
    expect(names).not.toContain('track.tsv');
    expect(names).not.toContain('garden.json');
    expect(JSON.parse(p.files[0].text).left_out).toEqual(expect.arrayContaining([{name: 'track.tsv', why: 'not chosen'}]));
  });

  it('leaves out a source that hangs, with its reason, and packs the rest', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    hang = 'gpslog?from';
    const done = make();
    await vi.runAllTimersAsync();
    const b = await done;
    expect(b.missing['gps log']).toBe('no answer');
    expect(b.parts.map((p) => p.name)).not.toContain('track.tsv');
    vi.useRealTimers();
    expect((await pack(b)).ok).toBe(true);
  });
});

// the hash of the device's serial number and a wifi only MowBite OS's answers have
const HASH = 'f3a9c27b0d114e6a8c5b9e2d7a6f4c31';
const OS_SSID = 'OsCanaryWlan';
// a word of the owner's no pattern knows, typed when skipping a step of the setup
const SKIP_NOTE = 'Schwiegermutterbeet';
// a datum far from the one in use, as MowBite OS tells it (map_service Describe, %.7f)
const OLD_DATUM = ['48.1371234', '11.5753456'];
const OS_PLANTED = [...PLANTED, HASH, OS_SSID, SKIP_NOTE, ...OLD_DATUM];
const OS_FLAGS = ['Os', 'Geometry', 'Updates', 'Incidents', 'Stops', 'Obstacles', 'Setup', 'Cameras'];
const now = () => Math.floor(Date.now() / 1000);
const line = `${C.host} at ${C.ip} on ${OS_SSID} (${C.mac}), mail ${C.email}, ${C.user}:${C.password}@${C.caster}, ${C.lat} ${C.lon}, in ${C.area}`;

// the methods the demo hasn't, as MowBite OS answers them
const osExtra: Answers = {
  'system.stats': () => ({uptime: 5000, cpu_temp: 51.5, wifi_signal: -61, net_ip: '192.168.178.77', net_iface: 'wlan0', wifi_iface: 'wlan0'}),
  'stats.get': () => ({schema: 1, since: now() - 86400 * 30, from: now() - 86400, total: {blade_s: 9000, mowed_m: 4000, driven_m: 500, runs: 12}, hours: [{t: now() - 3600, blade_s: 1800, mowed_m: 600, driven_m: 50, runs: 1}], parts: [{key: 'blade', due_h: 50, base_blade_s: 0, done_at: 0}]}),
  'sensors.history': () => ({step: 300, from: now() - 7200, to: now(), truncated: false, sensors: [{sensor_id: 'battery_voltage', key: 'battery_voltage', name: 'Battery Voltage', unit: 'V', points: [[now() - 600, 27.1, 27.3, 27.5]]}]}),
};

// every MowBite OS answer with the values planted: in fields allowed, blocked and unknown, and in free text
const osPlanted: Answers = {
  'system.info': (a) => ({...(a as object), hostname: C.host, data_rollback: {backup: `/home/${C.user}/before`, backup_of: now(), confirm: false, from: 8, to: 7, t: now()}}),
  'system.stats': (a) => ({...(a as object), net_ip: C.ip, ssid: OS_SSID}),
  'update.status': (a) => ({
    ...(a as object),
    origin: {channel: 'stable', url: `https://${C.user}:${C.password}@${C.caster}/index.json`, downloading: false, message: line},
    last: {component: 'os', result: 'failed', reason: null, message: line, revision: null, t: now()},
  }),
  'robot.geometry.get': (a) => {
    const g = a as {settings: Record<string, object>};
    return {...g, settings: {...g.settings, antenna_x: {value: Number(C.lat), default: 0}, wifi: {value: OS_SSID}}};
  },
  'stats.get': (a) => ({...(a as object), place: C.lat}),
  'stats.stops': (a) => ({...(a as object), last: [{t: now() - 100, activity: 'MOWING', kind: 'stop', reason: line, class: 'cause', explained: false, incident: ''}]}),
  'incidents.list': () => [{id: 'i1', created: now() - 200, state: 'done', safety: false, triggers: ['STOP'], reason: line, replay: 'window', bytes: 10, mail: C.email}],
  'sensors.history': (a) => {
    const h = a as {sensors: object[]};
    return {...h, sensors: [...h.sensors, {sensor_id: OS_SSID, key: C.host, name: line, unit: '', points: [[now() - 300, 1, 1, 1]]}]};
  },
  'position.history': (a) => ({...(a as object), segments: [{attributes: {job_id: 'j1', session_id: C.area, blades: true}, points: [[Number(C.lat), Number(C.lon)]], gps: line}]}),
  'vision.obstacles.list': (a) => ({
    ...(a as object),
    obstacles: [{id: 1, kind: 'OBJECT', class: line, x: 1, y: 2, r: 0.3, t: now() - 100, last_t: now() - 50, image: {name: `${C.host}.jpg`, sha256: HASH}, camera_id: C.mac}],
  }),
  'setup.get': (a) => ({
    ...(a as object),
    firmware: {written: `1.2/3.4/${HASH}`, device: true},
    steps: [
      {id: 'ntrip', state: 'skipped', inputs: [{name: 'password', value: C.password}], result: {ok: false, message: line, note: SKIP_NOTE, skip: 'NO_TOOL'}, texts: {en: {title: line}}},
      // the step firmware: the firmware written with the device's hash (OS firmware.cpp FirmwareValues)
      {id: 'firmware', state: 'ok', values: [{id: 'runs', value: 2}, {id: 'written', value: `1.2/3.4/${HASH}`, unit: '', texts: {en: line}}]},
    ],
  }),
  'setup.firmware.export': () => ({
    platform: 'demo',
    device_hash: HASH,
    written: `1.2/3.4/${HASH}`,
    runs: [{n: 1, entry: `1.2/3.4/${HASH}`, firmware: 'mcu 1.2', result: 'failed', reason: `link ${HASH}`, steps: {link: {state: 'failed', message: line, values: [{id: 'rate', value: 99, texts: {en: line}}]}}}],
  }),
  'camera.list': () => [{id: 'front', name: C.name, kind: 'obstacle', available: false, detail: `rtsp://${C.user}:${C.password}@${C.ip}/live`, protocols: ['mjpeg'], position: 'front'}],
  'events.history': (a) => [
    ...(a as object[]),
    {type: 'CORRECTIONS', t: now() - 20, host: C.caster3, mountpoint: C.mountpoint3, previous_host: C.caster2, previous_mountpoint: C.mountpoint2, message: `switched to ${C.caster3}`},
    {type: 'SETUP_STEP', t: now() - 19, step: 'ntrip', what: 'skipped', skip: 'NO_TOOL', note: SKIP_NOTE},
    {type: 'MAP_DATUM', t: now() - 18, reason: 'MAP_MISMATCH', message: `The map does not fit the datum in use; the last one recorded was ${OLD_DATUM.join(', ')}, 523.41 m from the datum in use`},
  ],
  'logs.recent': (a) => [...(a as object[]), ...PLANTED_RPC_LOG, {t: now() - 10, level: 'WARN', node: '/net', msg: `now ${C.mountpoint3} on ${C.caster3}, device ${HASH}`},
    {t: now() - 9, level: 'WARN', node: '/map', msg: `the last one recorded was ${OLD_DATUM.join(', ')}; also -${OLD_DATUM[0]} ${OLD_DATUM[1]}`},
  ],
};

describe('a support package from the demo mower as MowBite OS', () => {
  beforeEach(() => {
    forget('');
    fetched.length = 0;
    called.length = 0;
    plant = false;
    hang = null;
    named = null;
    osMode = true;
    vi.stubGlobal('window', Object.fromEntries(OS_FLAGS.map((f) => [`mowbiteDemo${f}`, true])));
    rpc.os = {extra: osExtra, planted: osPlanted};
    rpc.world = createWorld(
      (topic, text) => {
        if (topic !== TOPIC.rpcResponse) return;
        const m = JSON.parse(text);
        rpc.pending.get(m.id)?.(m);
      },
      {now: Date.now(), timer: false},
    );
  });
  afterEach(() => {
    rpc.world?.stop();
    rpc.os = null;
    osMode = false;
    vi.unstubAllGlobals();
  });

  it('reads its methods, only those of the contract and none it must never read', async () => {
    const b = await make({os: true});
    const allowed = new Set([...Object.keys(OS), 'rpc.methods', 'events.history.list', 'position.history.list', 'planner.settings', 'planner.log']);
    expect([...new Set(called)].filter((m) => !allowed.has(m))).toEqual([]);
    expect(called.filter((m) => NEVER_READ.some((n) => n.test(m)))).toEqual([]);
    expect(Object.keys(OS).filter((m) => m !== 'logs.recent' && m !== 'events.history' && !called.includes(m))).toEqual([]);
    expect(b.parts.map((p) => p.name)).toEqual(
      expect.arrayContaining(['versions.json', 'state.json', 'settings.json', 'events.json', 'log.txt', 'machine.tsv', 'stats.json', 'stops.json', 'setup.json', 'track.tsv', 'obstacles.json']),
    );
    // the gps log and the container's parts aren't there yet, left out with the reason
    expect(b.missing).toMatchObject({'gps log': 'not on this mower'});
    expect(b.missing).not.toHaveProperty('schedule');
  });

  it('leaves out none of the planted values: the canary', async () => {
    plant = true;
    const b = await make({os: true}, PLANTED_PARAMS, plantedMap());
    const p = await pack(b);
    expect(p.ok ? [] : p).toEqual([]);
    if (!p.ok) return;
    const all = contents(p.zip);
    expect(OS_PLANTED.flatMap((v) => all.filter((f) => f.text.toLowerCase().includes(v.toLowerCase())).map((f) => `${v} in ${f.name}`))).toEqual([]);
    expect(JSON.parse(all[0].text)).toMatchObject({mower: 'mowbite-os'});
    const versions = JSON.parse(all.find((f) => f.name === 'versions.json')!.text);
    expect(versions.os).toMatchObject({name: 'mowbite-os'});
    expect(all.find((f) => f.name === 'track.tsv')!.text).toMatch(/^job\tsession\tblade\tx\ty\n/);
    expect(all.find((f) => f.name === 'machine.tsv')!.text).toContain('battery_voltage');
    // a skip keeps its fixed reason
    expect(all.find((f) => f.name === 'setup.json')!.text).toContain('NO_TOOL');
  });

  it('packs a mower named after its model, the name stays; another name is replaced in the table of contents too', async () => {
    const sizes = MOWER_MODELS.find((m) => m.key === 'airseekers-tron')!.sizes;
    named = {name: 'Tron', sizes};
    let p = await pack(await make({os: true}));
    expect(p.ok ? [] : p).toEqual([]);
    if (!p.ok) return;
    expect(JSON.parse(contents(p.zip)[0].text).model).toBe('Airseekers Tron');
    named = {name: 'Airseekers', sizes};
    p = await pack(await make({os: true}));
    expect(p.ok ? [] : p).toEqual([]);
    if (!p.ok) return;
    const all = contents(p.zip);
    expect(JSON.parse(all[0].text).model).toBe('<mower-1> Tron');
    expect(all.filter((f) => f.text.includes('Airseekers')).map((f) => f.name)).toEqual([]);
  });

  it('never blocks on a value the filters know: every word of a package as a name, login or address', () => neverBlocks(true), 30000);

  it("knows the device's hash from the setup alone, when the firmware measurement doesn't answer", async () => {
    plant = true;
    rpc.os!.silent = 'setup.firmware.export';
    const b = await make({os: true}, PLANTED_PARAMS, plantedMap());
    expect(b.missing['firmware measurement']).toBe('no answer');
    const p = await pack(b);
    expect(p.ok ? [] : p).toEqual([]);
    if (!p.ok) return;
    expect(contents(p.zip).filter((f) => f.text.toLowerCase().includes(HASH)).map((f) => f.name)).toEqual([]);
  });
});

describe('the limits of a package', () => {
  const built = (parts: Built['parts']): Built => ({
    parts,
    replaced: {},
    dropped: 0,
    tooLarge: [],
    missing: {},
    known: {values: [], datum: []},
    redactor: new Redactor(),
    manifest: {format: 1, app_version: 'x', mower: 'openmower', model: null, created: new Date().toISOString(), window: {from: '', to: '', run: false}},
  });
  // text that doesn't pack smaller
  const noise = (n: number) => Array.from({length: n}, () => Math.random().toString(36).slice(2, 12)).join(' ');
  // packing megabytes of it takes seconds on a busy machine
  const SLOW = 30_000;

  it('drops the largest part that can go when the zip would be too big', async () => {
    const p = await pack(built([{name: 'log.txt', text: 'x', optional: false, cut: false}, {name: 'track.tsv', text: noise(1_500_000), optional: true, cut: false}]));
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.files.map((f) => f.name)).toEqual(['manifest.json', 'log.txt']);
    expect(JSON.parse(p.files[0].text).left_out).toEqual([{name: 'track.tsv', why: 'too large'}]);
  }, SLOW);

  it('gives none when what must be in it is too big', async () => {
    const p = await pack(built([{name: 'log.txt', text: noise(1_500_000), optional: false, cut: false}]));
    expect(p).toMatchObject({ok: false, size: expect.any(Number)});
    expect(!p.ok && 'size' in p && p.size).toBeGreaterThan(MAX_ZIP);
  }, SLOW);
});

