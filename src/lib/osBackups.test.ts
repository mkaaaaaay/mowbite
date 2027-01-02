import {createHash} from 'node:crypto';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {RPC} from './openmower';

// a mower with MowBite OS that keeps the map backups itself, and a container beside it that may still have older ones
const net = vi.hoisted(() => ({
  os: true as boolean | null,
  methods: new Set<string>() as Set<string> | null,
  silent: false,
  answers: {} as Record<string, (p: Record<string, unknown>) => unknown>,
  calls: [] as [string, unknown][],
  container: null as object[] | null,
  asked: [] as string[],
}));
vi.mock('./mowers', () => ({
  apiBase: () => '',
  isDemo: () => false,
  keptOs: () => net.os,
  mowerFetch: async (url: string, init?: RequestInit) => {
    net.asked.push(`${init?.method ?? 'GET'} ${url}`);
    if (!net.container) return new Response('', {status: 404});
    return new Response(url.includes('?id=') ? '{"areas":[]}' : JSON.stringify(net.container), {headers: {'content-type': 'application/json'}});
  },
}));
vi.mock('./rpc', async (actual) => {
  const call = async (method: string, params: Record<string, unknown>) => {
    net.calls.push([method, params]);
    return net.answers[method](params);
  };
  return {...(await actual<typeof import('./rpc')>()), rpcMethods: async () => net.methods, methodsUnknown: () => net.silent, callRpc: call, callCommand: call};
});
const {backupFirst, deleteBackup, listBackups, loadBackup, saveBackup} = await import('./backups');
const {forget} = await import('./fresh');
const {backupHelp, refusedFix, refusedHelp} = await import('./osBackups');
const {RpcError} = await import('./rpc');
const {rpcErrorText} = await import('./rpcText');

const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex');
const datum = {lat: 52.4735, lon: 13.4035};
const kept = (id: string, over: object = {}) => ({id, t: 100, kind: 'auto', name: null, before: 'app', size: 10, areas: 2, docking_stations: 1, sha256: 'ab', datum, fits: true, ...over});
// map/json as the mower gives it, in pieces
const pieces = (text: string) => {
  const all = Buffer.from(text);
  return ({offset, size}: Record<string, unknown>) => {
    const part = all.subarray(Number(offset), Number(offset) + Math.min(Number(size), 100_000));
    return {size: all.length, offset, data: part.toString('base64'), sha256: sha(part), map_sha256: sha(all)};
  };
};

beforeEach(() => {
  forget('backups');
  Object.assign(net, {os: true, methods: new Set([RPC.mapBackupList]), silent: false, calls: [], container: null, asked: []});
  net.answers = {[RPC.mapBackupList]: () => ({backups: [], failed: null, max_auto: 30, max_manual: 50})};
});

describe('the backups the mower keeps itself', () => {
  it('come in its order, not by the time its clock had', async () => {
    net.answers[RPC.mapBackupList] = () => ({
      backups: [kept('c', {t: 5, before: 'restore'}), kept('b', {t: 900, kind: 'manual', before: null, name: 'Spring'}), kept('a', {t: 70, before: 'later', datum: null, fits: false})],
      failed: null,
      max_auto: 30,
      max_manual: 50,
    });
    const r = await listBackups();
    expect(r!.list.map((b) => [b.id, b.auto, b.name])).toEqual([
      ['c', true, 'before restoring'],
      ['b', false, 'Spring'],
      ['a', true, ''],
    ]);
    expect(r!.list.map((b) => b.kept)).toEqual([{sha256: 'ab', datum, fits: true}, {sha256: 'ab', datum, fits: true}, {sha256: 'ab', fits: false}]);
    expect(r).toMatchObject({keep: {auto: 30, hand: 50}, byMower: true});
  });
  it('say what changed the map then, nothing for what the app does not know', async () => {
    const before = ['app', 'recording', 'dock', 'planner', 'frame', 'restore', 'later'];
    net.answers[RPC.mapBackupList] = () => ({backups: before.map((b) => kept(b, {before: b})), failed: null, max_auto: 30, max_manual: 50});
    expect((await listBackups())!.list.map((b) => b.name)).toEqual([
      'before saving the map',
      'before a recording',
      'before recording the dock',
      'before a change by the planner',
      'before answering where areas came from',
      'before restoring',
      '',
    ]);
  });
  it('with those made by hand in a container from before, its automatic ones stay out', async () => {
    net.container = [{id: '1', t: 1, name: 'Old', areas: 1, auto: false, size: 1}, {id: '2', t: 2, name: 'before saving', areas: 1, auto: true, size: 1}];
    net.answers[RPC.mapBackupList] = () => ({backups: [kept('a')], failed: null, max_auto: 30, max_manual: 50});
    const {list} = (await listBackups())!;
    expect(list.map((b) => b.id)).toEqual(['a', '1']);
    // those are read and deleted there
    await loadBackup(list[1]);
    await deleteBackup(list[1]);
    expect([net.asked.slice(1), net.calls.length]).toEqual([['GET /cgi-bin/backups?id=1', 'POST /cgi-bin/backups?action=delete&id=1'], 1]);
  });
  it('are unknown while the mower gives no list or has not said what it can, the container alone does not stand for them', async () => {
    net.container = [{id: '1', t: 1, name: 'Old', areas: 1, auto: false, size: 1}];
    net.answers[RPC.mapBackupList] = () => Promise.reject(new Error('timeout'));
    expect(await listBackups()).toBeUndefined();
    Object.assign(net, {methods: null, silent: true});
    expect(await listBackups()).toBeUndefined();
  });
  it('say when the last one before a change could not be stored', async () => {
    expect(await listBackups()).not.toHaveProperty('failed');
    forget('backups');
    net.answers[RPC.mapBackupList] = () => ({backups: [], failed: {t: 77, message: 'No space left on device'}, max_auto: 30, max_manual: 50});
    expect((await listBackups())!.failed).toBe(77);
  });
  it('are not asked for on OpenMower, nor where the mower does not name the call', async () => {
    net.container = [];
    for (const [os, methods] of [[false, new Set([RPC.mapBackupList])], [true, new Set<string>()], [null, null]] as const) {
      forget('backups');
      Object.assign(net, {os, methods});
      expect(await listBackups()).toEqual({list: [], keep: null});
    }
    expect(net.calls).toEqual([]);
  });

  it('one is read in pieces and refused when it does not fit its checksum', async () => {
    const area = {id: 'x', properties: {type: 'mow', name: 'ä'.repeat(120_000), outline_count: 2.5}, outline: [{x: 0, y: 0}, {x: 4, y: 0}, {x: 4, y: 4}, {x: 0, y: 0}], frame_open: {moved_m: 1, hint: null}};
    const text = JSON.stringify({areas: [area], docking_stations: [], frame: 'utm'});
    net.answers[RPC.mapBackupGet] = pieces(text);
    const b = await loadBackup({id: 'a', kept: {sha256: sha(text), datum, fits: true}});
    expect(net.calls.map(([, p]) => (p as {offset: number}).offset)).toEqual([0, 100_000, 200_000]);
    expect(b).toMatchObject({kept: {id: 'a', sha256: sha(text), fits: true}, datum, map: {frame: 'utm', areas: [{id: 'x', frame_open: {moved_m: 1}}]}});
    expect(b.map.areas[0].outline).toHaveLength(3);
    expect(b.map.areas[0].properties).not.toHaveProperty('outline_count');
    await expect(loadBackup({id: 'a', kept: {sha256: sha('other'), fits: true}})).rejects.toThrow('backup a damaged');
    net.answers[RPC.mapBackupGet] = (p) => ({...pieces(text)(p), offset: 7});
    await expect(loadBackup({id: 'a', kept: {sha256: sha(text), fits: true}})).rejects.toThrow('backup a unusable');
  });

  it('one by hand gets its name there, a deleted one goes there', async () => {
    net.answers[RPC.mapBackupCreate] = () => ({id: 'n'});
    net.answers[RPC.mapBackupDelete] = () => ({});
    await expect(saveBackup({areas: [], docking_stations: []}, 'Spring', false)).resolves.toBeUndefined();
    await expect(deleteBackup({id: 'a', kept: {sha256: 'ab', fits: true}})).resolves.toBeUndefined();
    expect([net.calls, net.asked]).toEqual([[[RPC.mapBackupCreate, {name: 'Spring'}], [RPC.mapBackupDelete, {id: 'a'}]], []]);
  });
  it('one deleted from another phone meanwhile is gone as asked, any other error stays one', async () => {
    const refused = (reason: string) => () => {
      throw new RpcError(RPC.mapBackupDelete, -32000, reason, {event: 'MAP_REFUSED', reason});
    };
    net.answers[RPC.mapBackupDelete] = refused('UNKNOWN_BACKUP');
    await expect(deleteBackup({id: 'a', kept: {sha256: 'ab', fits: true}})).resolves.toBeUndefined();
    net.answers[RPC.mapBackupDelete] = refused('BUSY');
    await expect(deleteBackup({id: 'a', kept: {sha256: 'ab', fits: true}})).rejects.toMatchObject({data: {reason: 'BUSY'}});
  });
  it('one turned down says what did not happen and why, and what helps', () => {
    const refused = (reason: string) => new RpcError(RPC.mapBackupRestore, -32000, reason, {event: 'MAP_REFUSED', reason});
    expect(['NO_MAP', 'BACKUPS_FULL', 'UNKNOWN_BACKUP', 'BACKUP_DATUM', 'BACKUP_FAILED'].map((r) => rpcErrorText(refused(r)))).toEqual([
      'Backup not created: there is no map yet',
      'Backup not created: no space left. Delete an old backup first.',
      'Map not changed: this backup no longer exists',
      'Map not changed: the backup belongs to a different reference point',
      "Map not changed: the current map couldn't be backed up",
    ]);
    expect(['NO_MAP', 'BACKUPS_FULL', 'UNKNOWN_BACKUP', 'BACKUP_DATUM', 'BACKUP_FAILED'].map((r) => refusedFix(refused(r)))).toEqual([
      'Record or draw an area first.',
      undefined,
      'Choose a different one from the list.',
      'Choose a matching backup.',
      "Check the mower's free storage, then try again.",
    ]);
    expect(refusedHelp(refused('UNKNOWN_BACKUP'))).toBe('This backup no longer exists. Choose a different one from the list.');
    expect(refusedHelp(refused('BACKUP_FAILED'))).toBeUndefined();
    expect(backupHelp('BACKUP_DATUM')).toBe('The backup belongs to a different reference point and would be in the wrong place. Choose a matching backup.');
    for (const e of [refused('BUSY'), new RpcError(RPC.mapBackupRestore, 'timeout', 'no answer'), new Error('x')]) expect([refusedHelp(e), refusedFix(e)]).toEqual([undefined, undefined]);
  });
  it('the one before a save is made by the mower itself, the app sends none and reads the list anew after it', async () => {
    await listBackups();
    expect(await backupFirst({areas: [], docking_stations: []}, 'before saving')).toBe(true);
    await listBackups();
    expect(net.calls.map(([m]) => m)).toEqual([RPC.mapBackupList, RPC.mapBackupList]);
    expect(net.asked).toEqual(['GET /cgi-bin/backups', 'GET /cgi-bin/backups']);
  });
});
