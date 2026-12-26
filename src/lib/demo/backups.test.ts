import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {MowerMap} from '@/hooks/useMowerMap';
import {ACTION, RPC, TOPIC} from '../openmower';
import {shaOf} from './backups';
import {createWorld} from './world';

interface Listed {
  id: string;
  kind: string;
  name: string | null;
  before: string | null;
  areas: number;
  sha256: string;
  size: number;
  fits: boolean;
}
const flags: Record<string, unknown> = {};
beforeEach(() => {
  for (const k of Object.keys(flags)) delete flags[k];
  flags.mowbiteDemoBackups = true;
  Object.assign(globalThis, {window: flags});
});
afterEach(() => void delete (globalThis as {window?: unknown}).window);

function mower() {
  const got: Record<string, string> = {};
  const w = createWorld((topic, text) => (got[topic] = text), {now: Date.UTC(2026, 5, 15, 12), timer: false});
  const map = () => w.retained(TOPIC.map)[0][1];
  async function rpc<T>(method: string, params: unknown = {}): Promise<T> {
    delete got[TOPIC.rpcResponse];
    w.published(TOPIC.rpcRequest, JSON.stringify({jsonrpc: '2.0', id: 'x', method, params}));
    await vi.waitFor(() => expect(got[TOPIC.rpcResponse]).toBeDefined(), {timeout: 3000});
    const answer = JSON.parse(got[TOPIC.rpcResponse]);
    if (answer.error) throw Object.assign(new Error(answer.error.message), answer.error);
    return answer.result;
  }
  return {
    w,
    map,
    rpc,
    list: async () => (await rpc<{backups: Listed[]}>(RPC.mapBackupList)).backups,
    restore: (id: string, expected_sha256 = shaOf(map())) => rpc(RPC.mapBackupRestore, {id, expected_sha256}),
    get: async (id: string, size: number) => {
      const parts: Buffer[] = [];
      for (let offset = 0; ; ) {
        const r = await rpc<{size: number; data: string}>(RPC.mapBackupGet, {id, offset, size});
        parts.push(Buffer.from(r.data, 'base64'));
        offset += parts[parts.length - 1].length;
        if (offset >= r.size) return Buffer.concat(parts).toString();
      }
    },
  };
}
const refused = (reason: string) => ({code: -32000, data: {event: 'MAP_REFUSED', reason}});

describe("the demo's map backups on MowBite OS", () => {
  it('are there only behind their switch', async () => {
    expect(await mower().rpc<string[]>(RPC.methods)).toEqual(expect.arrayContaining([RPC.mapBackupList, RPC.mapBackupRestore]));
    delete flags.mowbiteDemoBackups;
    expect((await mower().rpc<string[]>(RPC.methods)).filter((m) => m.startsWith('map.backup'))).toEqual([]);
  });

  it('come the newest first, are read in pieces and one more is there after each change of the map', async () => {
    const m = mower();
    const before = await m.list();
    expect(before.map((b) => [b.kind, b.before, !!b.name, b.fits])).toEqual([
      ['auto', 'app', false, true],
      ['manual', null, true, true],
      ['auto', 'recording', false, false],
    ]);
    const text = await m.get(before[0].id, 5000);
    expect([shaOf(text), Buffer.byteLength(text)]).toEqual([before[0].sha256, before[0].size]);
    // (the pictures on the map don't count as areas)
    const {areas} = JSON.parse(text) as MowerMap;
    expect(before[0].areas).toBe(areas.filter((x) => !x.properties.pin).length);
    expect(before[0].areas).toBeLessThan(areas.length);
    const was = m.map();
    await m.rpc(RPC.replaceMap, [{...(JSON.parse(was) as MowerMap), areas: []}]);
    const after = await m.list();
    expect(after).toHaveLength(4);
    expect(after[0]).toMatchObject({kind: 'auto', before: 'app', sha256: shaOf(was)});
  });

  it('one by hand gets a name, and goes when deleted', async () => {
    const m = mower();
    await expect(m.rpc(RPC.mapBackupCreate, {name: ''})).rejects.toThrow('1 to 60');
    const {id} = await m.rpc<{id: string}>(RPC.mapBackupCreate, {name: 'Spring'});
    expect((await m.list())[0]).toMatchObject({id, kind: 'manual', name: 'Spring', before: null, sha256: shaOf(m.map())});
    await m.rpc(RPC.mapBackupDelete, {id});
    expect(await m.list()).toHaveLength(3);
    await expect(m.rpc(RPC.mapBackupDelete, {id})).rejects.toMatchObject(refused('UNKNOWN_BACKUP'));
  });

  it('one put back is the map then, the map before it is kept', async () => {
    const m = mower();
    m.w.published(TOPIC.action, ACTION.goHome);
    const [first, , old] = await m.list();
    const was = m.map();
    // it still drives
    await expect(m.restore(first.id)).rejects.toMatchObject(refused('BUSY'));
    for (let t = Date.UTC(2026, 5, 15, 12), i = 0; i < 400; i++) m.w.tick((t += 5000));
    expect(JSON.parse(m.w.retained(TOPIC.robotState)[0][1]).current_state).toBe('IDLE');
    await expect(m.restore(first.id, 'other')).rejects.toMatchObject({code: -32001});
    await expect(m.restore(old.id)).rejects.toMatchObject(refused('BACKUP_DATUM'));
    await m.restore(first.id);
    expect(shaOf(m.map())).toBe(first.sha256);
    expect((await m.list())[0]).toMatchObject({before: 'restore', sha256: shaOf(was)});
  });

  it('fail for the reason a click test asks for, once', async () => {
    const m = mower();
    flags.mowbiteDemoBackupsFails = 'BACKUPS_FULL';
    await expect(m.rpc(RPC.mapBackupCreate, {name: 'a'})).rejects.toMatchObject(refused('BACKUPS_FULL'));
    await m.rpc(RPC.mapBackupCreate, {name: 'a'});
    const other = mower();
    flags.mowbiteDemoBackupsFails = 'LOST';
    await other.rpc(RPC.replaceMap, [{areas: [], docking_stations: []}]);
    expect(await other.rpc(RPC.mapBackupList)).toMatchObject({failed: {message: 'No space left on device'}});
    const [gone, ...left] = await other.list();
    flags.mowbiteDemoBackupsFails = 'UNKNOWN_BACKUP';
    await expect(other.get(gone.id, 5000)).rejects.toMatchObject(refused('UNKNOWN_BACKUP'));
    expect((await other.list()).map((b) => b.id)).toEqual(left.map((b) => b.id));
  });
});
