import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {sha256Js} from '@/lib/sha256';

const fake = vi.hoisted(() => ({
  calls: [] as {method: string; params: unknown[]; resolve: (v: unknown) => void; reject: (e: unknown) => void}[],
  hear: null as ((payload: Buffer) => void) | null,
  info: null as {name: string; api?: number} | null,
}));
vi.mock('@/lib/mqttClient', () => ({
  topicStore: <T,>(_topic: string, initial: T, parse: (payload: Buffer, prev: T) => T) => {
    let value = initial;
    const listeners = new Set<() => void>();
    fake.hear = (payload) => {
      value = parse(payload, value);
      listeners.forEach((l) => l());
    };
    return {
      subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)),
      get: () => value,
      initial: () => initial,
    };
  },
}));
vi.mock('@/lib/rpc', async (original) => ({
  ...(await original<typeof import('@/lib/rpc')>()),
  callRpc: (method: string, params: unknown[]) => new Promise((resolve, reject) => fake.calls.push({method, params, resolve, reject})),
}));
vi.mock('@/lib/mowerOs', () => ({
  knownSystemInfo: () => fake.info,
  isMowbiteOs: (i: {name?: string} | null) => i?.name === 'MowBite OS',
}));

import {RpcError} from '@/lib/rpc';
import {confirmFrame, restoreKept, saveMap, type MowerMap} from './useMowerMap';

const sq = [{x: 0, y: 0}, {x: 1, y: 0}, {x: 1, y: 1}];
const mapOf = (name: string): MowerMap => ({areas: [{id: 'a', properties: {name}, outline: sq}], docking_stations: []});
const text = (m: MowerMap) => JSON.stringify({...m, areas: m.areas.map((a) => ({...a, outline: [...a.outline, a.outline[0]]}))});
const hear = (m: MowerMap) => fake.hear!(Buffer.from(text(m)));
const sent = async () => {
  await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
  return fake.calls[0];
};
const changed = () => new RpcError('map.replace', -32001, 'map changed meanwhile');

beforeEach(() => {
  fake.calls = [];
  fake.info = {name: 'MowBite OS', api: 53};
  hear(mapOf('read'));
});
afterEach(() => vi.useRealTimers());

describe('saveMap', () => {
  it("names the map last read on MowBite OS from api 53, OpenMower and older ones get the map alone", async () => {
    void saveMap(mapOf('mine'));
    const call = await sent();
    expect(call.method).toBe('map.replace');
    expect(call.params[1]).toEqual({expected_sha256: sha256Js(new TextEncoder().encode(text(mapOf('read'))))});
    for (const info of [{name: 'MowBite OS', api: 52}, null]) {
      fake.calls = [];
      fake.info = info;
      void saveMap(mapOf('mine'));
      expect((await sent()).params).toHaveLength(1);
    }
  });

  it('counts a map turned down as saved when the mower has it already, sent again after the connection dropped', async () => {
    const saving = saveMap(mapOf('mine'));
    const call = await sent();
    call.reject(changed());
    // the mower's map comes again after the reconnect, after the answer
    await Promise.resolve();
    hear(mapOf('mine'));
    await expect(saving).resolves.toBe('stored');
  });

  it('fails when another map was stored meanwhile', async () => {
    vi.useFakeTimers();
    const saving = saveMap(mapOf('mine'));
    const call = await sent();
    hear(mapOf('theirs'));
    call.reject(changed());
    const failed = expect(saving).rejects.toMatchObject({code: -32001});
    await vi.advanceTimersByTimeAsync(5000);
    await failed;
  });
});

describe("a map in another frame than the mower's", () => {
  const utm = {...mapOf('a'), frame: 'utm'};
  const refused = {data: {event: 'MAP_REFUSED', reason: 'MAP_FRAME'}};

  it('never gets to MowBite OS, also to one before api 121 that would take it shifted', async () => {
    fake.info = {name: 'MowBite OS', api: 120};
    hear(mapOf('a'));
    await expect(saveMap(utm)).rejects.toMatchObject(refused);
    fake.info = {name: 'MowBite OS', api: 121};
    hear(utm);
    await expect(saveMap(mapOf('a'))).rejects.toMatchObject(refused);
    // (nor while what runs there isn't known yet)
    fake.info = null;
    await expect(saveMap(mapOf('a'))).rejects.toMatchObject(refused);
    expect(fake.calls).toHaveLength(0);
  });

  it('is refused for edits on every mower, their map is not the one there', async () => {
    fake.info = null;
    hear(mapOf('a'));
    await expect(saveMap(utm, {edits: true})).rejects.toMatchObject(refused);
    expect(fake.calls).toHaveLength(0);
  });

  it('goes to OpenMower, whose frame it is, and an empty one to every mower', async () => {
    fake.info = null;
    hear(mapOf('a'));
    void saveMap(utm);
    await vi.waitFor(() => expect(fake.calls).toHaveLength(1));
    fake.info = {name: 'MowBite OS', api: 121};
    hear(utm);
    void saveMap({areas: [], docking_stations: []});
    await vi.waitFor(() => expect(fake.calls).toHaveLength(2));
  });
});

describe('confirmFrame', () => {
  const refused = () => new RpcError('map.frame.confirm', -32001, 'map changed meanwhile');
  const shaOf = (m: MowerMap) => sha256Js(new TextEncoder().encode(text(m)));

  it('goes again once by the new map when another one came meanwhile', async () => {
    const done = confirmFrame('a', 'driven');
    const first = await sent();
    expect(first).toMatchObject({method: 'map.frame.confirm', params: {id: 'a', as: 'driven', expected_sha256: shaOf(mapOf('read'))}});
    hear(mapOf('other'));
    first.reject(refused());
    await vi.waitFor(() => expect(fake.calls).toHaveLength(2));
    expect(fake.calls[1].params).toEqual({id: 'a', as: 'driven', expected_sha256: shaOf(mapOf('other'))});
    fake.calls[1].reject(refused());
    await expect(done).rejects.toMatchObject({code: -32001});
    expect(fake.calls).toHaveLength(2);
  });

  it("isn't sent again by the same map", async () => {
    const done = confirmFrame('a', 'drawn');
    (await sent()).reject(refused());
    await expect(done).rejects.toMatchObject({code: -32001});
    expect(fake.calls).toHaveLength(1);
  });
});

describe('restoreKept', () => {
  const refused = (code: number) => new RpcError('map.backup.restore', code, 'refused');

  it('has the mower put its own backup back in place of the map last read, and sends no map', async () => {
    const done = restoreKept('b1', mapOf('kept'));
    const call = await sent();
    expect(call).toMatchObject({method: 'map.backup.restore', params: {id: 'b1', expected_sha256: sha256Js(new TextEncoder().encode(text(mapOf('read'))))}});
    call.resolve({});
    await expect(done).resolves.toBeUndefined();
    expect(fake.calls).toHaveLength(1);
  });

  it('counts as done when the mower has that map already, sent again after the connection dropped', async () => {
    const done = restoreKept('b1', mapOf('kept'));
    (await sent()).reject(refused(-32001));
    await Promise.resolve();
    hear(mapOf('kept'));
    await expect(done).resolves.toBeUndefined();
  });

  it('fails when another map was stored meanwhile, and with any other refusal', async () => {
    vi.useFakeTimers();
    const other = restoreKept('b1', mapOf('kept'));
    const call = await sent();
    hear(mapOf('theirs'));
    call.reject(refused(-32001));
    const failed = expect(other).rejects.toMatchObject({code: -32001});
    await vi.advanceTimersByTimeAsync(5000);
    await failed;
    fake.calls = [];
    const datum = restoreKept('b1', mapOf('kept'));
    (await sent()).reject(refused(-32000));
    await expect(datum).rejects.toMatchObject({code: -32000});
  });
});
