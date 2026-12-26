import {useState} from 'react';
import type {DockingStation, MapArea, MowerMap} from '@/hooks/useMowerMap';
import {knownDatum} from '@/hooks/useMowerParams';
import {AREA_PROPERTY_TYPES, normRad, validProperty} from './geojson';
import {forget, fresh} from './fresh';
import {fmt, tr} from './i18n';
import type {Datum} from './imagery';
import {isObj} from './mergeChanges';
import {isPoint} from './geometry';
import {isPin} from './mowerBody';
import {apiBase, keptOs, mowerFetch} from './mowers';
import {closedRings, openRings} from './rings';
import {createOsBackup, deleteOsBackup, keepsBackups, listOsBackups, loadOsBackup} from './osBackups';
import {rpcErrorText} from './rpcText';

// map backups kept by the container (docker/backups.cgi), so only there when served by it, or by MowBite OS itself (lib/osBackups)
export interface BackupInfo {
  id: string;
  t: number; // unix seconds
  // the automatic ones: an english text (tr)
  name: string;
  areas: number;
  auto: boolean;
  size: number;
  // MowBite OS: its map's checksum, the datum it was made with and whether that's the one in use, the mower restores no other
  kept?: {sha256: string; datum?: Datum; fits: boolean};
}

// how many the container keeps of the automatic ones and of those made by hand, null from one that doesn't say
export interface BackupKeep {
  auto: number;
  hand: number;
}
export interface Backups {
  list: BackupInfo[];
  keep: BackupKeep | null;
  // MowBite OS keeps them itself, with those made by hand in a container from before after its own
  byMower?: boolean;
  // MowBite OS: when the last one before a change couldn't be stored (unix seconds), the change went on
  failed?: number;
}

export function keepOf(header: string | null): BackupKeep | null {
  const auto = header?.match(/\bauto=(\d+)/);
  const hand = header?.match(/\bhand=(\d+)/);
  return auto && hand ? {auto: Number(auto[1]), hand: Number(hand[1])} : null;
}

const PATH = '/cgi-bin/backups';
const endpoint = () => apiBase() + PATH;
// the container only on OpenMower
const httpError = (status: number) =>
  new Error(
    keptOs() === false
      ? tr('The mower answered with error {status}. Is MowBite running as a container on the mower?', {status})
      : tr('The mower answered with error {status}.', {status}),
  );

// null: not served, no container keeps backups. undefined: it didn't answer, a save still tries to make one
const listContainer = (): Promise<Backups | null | undefined> =>
  fresh('backups/container', async () => {
    let res: Response;
    try {
      res = await mowerFetch(endpoint(), {cache: 'no-store'});
    } catch {
      return undefined;
    }
    if (res.status >= 500) return undefined;
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null;
    return {list: await res.json(), keep: keepOf(res.headers.get('X-Backups-Keep'))};
  });
// null: nothing on the mower keeps backups. undefined: no answer
export async function listBackups(): Promise<Backups | null | undefined> {
  const own = await keepsBackups();
  if (!own) return own === undefined ? undefined : listContainer();
  return fresh('backups/os', async () => {
    const [os, before] = await Promise.all([listOsBackups().catch(() => undefined), listContainer().catch(() => null)]);
    // a container there from before MowBite OS: the ones made by hand stay with it until they're deleted
    return os && {...os, list: [...os.list, ...(before?.list ?? []).filter((b) => !b.auto)]};
  });
}

// a backup or a map file keeps the datum its coordinates count from next to the map (the mower doesn't read it). none:
// none written, an older backup or file
export interface DatedMap {
  map: MowerMap;
  datum?: Datum;
}

// the map as it goes into a backup or a file, with the datum when it's known
export const withDatum = (map: MowerMap, datum: Datum | undefined) => ({
  ...closedRings(map),
  ...(datum ? {datum: {lat: datum.lat, lon: datum.lon}} : {}),
});

const datumOf = (v: unknown): {datum?: Datum} =>
  isObj(v) && Number.isFinite(v.lat) && Number.isFinite(v.lon) ? {datum: {lat: v.lat as number, lon: v.lon as number}} : {};

// how far apart two datums are in meters (close enough for a garden)
const datumDistance = (a: Datum, b: Datum) =>
  Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180));
// MowBite OS's tolerance for the same datum
const SAME_DATUM_M = 0.01;

// what to warn of before a backup or a file goes onto the mower: made with another datum than the mower's, or without
// one, or the mower's datum isn't known to compare with. null when it fits
export function datumWarning(recorded: Datum | undefined, current: Datum | undefined): string | null {
  if (!current)
    return tr(
      "The mower's reference point (datum) isn't known yet, so the map couldn't be matched. If it has moved since the backup, all areas and the dock are off by exactly that distance. Check in the preview that everything is in the right place.",
    );
  if (!recorded)
    return tr(
      "This map is an older backup or file without a reference point (datum). If the mower's reference point has changed since, all areas and the dock are off by that much. Check in the preview that they're where they belong.",
    );
  const m = datumDistance(recorded, current);
  if (m <= SAME_DATUM_M) return null;
  return tr(
    "This map was made with a different reference point (datum), {m} m from the mower's. On the mower, all areas and the dock would be {m} m off and it would mow beside the lawn.",
    {m: fmt(m, m < 10 ? 2 : 0)},
  );
}

// a map from outside as it may go onto the mower: the properties of the wrong type or beyond their limits left out (named
// in left, area name or id: the properties), the docks' headings into -pi..pi
function checkedMap(m: {areas: MapArea[]; docking_stations?: DockingStation[]}) {
  const left: string[] = [];
  const typed = (a: MapArea): MapArea['properties'] => {
    const p: unknown = a.properties;
    if (!isObj(p)) return {};
    const entries = Object.entries(p);
    const wrong = entries.filter(([k, v]) => k in AREA_PROPERTY_TYPES && !validProperty(k, v)).map(([k]) => k);
    const name = p.name;
    if (wrong.length) left.push(`${typeof name === 'string' && name ? name : a.id}: ${wrong.join(', ')}`);
    return Object.fromEntries(entries.filter(([k]) => !wrong.includes(k))) as MapArea['properties'];
  };
  const map = openRings({
    ...m,
    docking_stations: (Array.isArray(m.docking_stations) ? m.docking_stations : []).map((d) => ({...d, heading: normRad(d.heading)})),
    areas: m.areas.map((a) => ({...a, properties: typed(a)})),
  });
  return {map, left};
}

// kept: one the mower keeps itself and puts back by its id
export type KeptBackup = {id: string} & NonNullable<BackupInfo['kept']>;
export async function loadBackup({id, kept}: Pick<BackupInfo, 'id' | 'kept'>): Promise<DatedMap & {kept?: KeptBackup}> {
  if (kept) return {map: checkedMap(await loadOsBackup(id, kept.sha256)).map, ...(kept.datum && {datum: kept.datum}), kept: {id, ...kept}};
  const res = await mowerFetch(`${endpoint()}?id=${encodeURIComponent(id)}`, {cache: 'no-store'});
  if (!res.ok) throw httpError(res.status);
  const {datum, ...m} = await res.json();
  return {map: checkedMap(m).map, ...datumOf(datum)};
}

// areas: how many it has, pins not counted. with the mower's datum as it is now, the map's coordinates count from it
export async function saveBackup(map: MowerMap, name: string, auto: boolean): Promise<void> {
  // (that's the map on the mower)
  if (await keepsBackups()) return createOsBackup(name).finally(() => forget('backups'));
  const q = new URLSearchParams({name, areas: String(map.areas.filter((a) => !isPin(a)).length), auto: auto ? '1' : '0'});
  const res = await mowerFetch(`${endpoint()}?${q}`, {method: 'POST', body: JSON.stringify(withDatum(map, knownDatum()))});
  forget('backups');
  if (res.status === 409) {
    const n = (await listBackups().catch(() => undefined))?.keep?.hand;
    throw new Error(
      n
        ? tr('At most {n} backups you made yourself are kept. Delete one you no longer need first.', {n})
        : tr('The mower keeps no more backups you made yourself. Delete one you no longer need first.'),
    );
  }
  if (!res.ok) throw httpError(res.status);
}

// the map on the mower into the backups before it gets replaced: false when no container keeps backups. throws when
// that failed
export async function backupFirst(map: MowerMap, name: string): Promise<boolean> {
  // (MowBite OS makes one itself with the change)
  if (await keepsBackups()) {
    forget('backups');
    return true;
  }
  if ((await listContainer().catch(() => undefined)) === null) return false;
  await saveBackup(map, name, true);
  return true;
}

// backupFirst for a save or restore: failed sets the error and the next try goes without a backup (until reset).
// none: no map, no container for backups, or going without. timeoutMs: gives up after that long
export function useBackupFirst(fail: (text: string) => void, again: 'save' | 'restore' = 'save', timeoutMs = 0) {
  const [without, setWithout] = useState(false);
  const first = async (map: MowerMap | null, name: string): Promise<'made' | 'none' | 'failed'> => {
    if (!map || without) return 'none';
    try {
      const made = backupFirst(map, name);
      const noAnswer = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error(tr('no answer'))), timeoutMs));
      return (await (timeoutMs ? Promise.race([made, noAnswer()]) : made)) ? 'made' : 'none';
    } catch (e) {
      setWithout(true);
      const why = rpcErrorText(e);
      fail(
        again === 'restore'
          ? tr("The map on the mower couldn't be backed up first ({why}). Tap Restore again to continue without that backup.", {why})
          : tr("The map on the mower couldn't be backed up first ({why}). Tap Save again to save without that backup.", {why}),
      );
      return 'failed';
    }
  };
  return {first, without, reset: () => setWithout(false)};
}

export async function deleteBackup({id, kept}: Pick<BackupInfo, 'id' | 'kept'>): Promise<void> {
  if (kept) return deleteOsBackup(id).finally(() => forget('backups'));
  const res = await mowerFetch(`${endpoint()}?action=delete&id=${encodeURIComponent(id)}`, {method: 'POST'});
  forget('backups');
  if (!res.ok) throw httpError(res.status);
}

// whether a backup made after `since` has another angle for the area than `angle`. backups are made before every save,
// so then the angle got changed on purpose after that time. only looks at the newest few
export async function angleChangedSince(areaId: string, since: number, angle: number | undefined): Promise<boolean> {
  const after = ((await listBackups())?.list ?? []).filter((b) => b.t > since).sort((a, b) => b.t - a.t);
  for (const b of after.slice(0, 10)) {
    try {
      const area = (await loadBackup(b)).map.areas.find((a) => a.id === areaId);
      if (area && area.properties.angle !== angle) return true;
    } catch {}
  }
  return false;
}

// why a file isn't taken as a map, the message is for the user ({id}: the area it's about)
export class MapFileError extends Error {
  constructor(
    message: string,
    public id?: string,
  ) {
    super(message);
  }
}

// a file picked by the user: at least has to look like a map, its points and docking stations numbers, each area with an
// id of its own. what a map can do without is filled in, a known property of the wrong type or beyond its limits left out
// and named in left (checkedMap), with the datum the file was written with
export function parseMapFile(text: string): DatedMap & {left: string[]} {
  const {datum, ...m} = JSON.parse(text) ?? {};
  const hasId = (a: MapArea | null) => !!a && typeof a.id === 'string' && !!a.id;
  const isDock = (d: DockingStation | null) => !!d && isPoint(d.position) && Number.isFinite(d.heading);
  if (!m || !Array.isArray(m.areas)) throw new MapFileError("That file doesn't look like a map.");
  if (!m.areas.every(hasId)) throw new MapFileError('An area in the file has no id.');
  const odd = m.areas.find((a: MapArea) => !Array.isArray(a.outline) || !a.outline.every(isPoint));
  if (odd) throw new MapFileError("Area {id} in the file has points that aren't numbers.", odd.id);
  if (Array.isArray(m.docking_stations) && !m.docking_stations.every(isDock))
    throw new MapFileError('A dock in the file has no position or heading.');
  const twice = m.areas.find((a: MapArea, i: number) => m.areas.findIndex((b: MapArea) => b.id === a.id) !== i);
  if (twice) throw new MapFileError('Two areas in the file have the same id ({id}).', twice.id);
  return {...checkedMap(m), ...datumOf(datum)};
}
