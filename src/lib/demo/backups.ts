import type {MowerMap} from '@/hooks/useMowerMap';
import {toBase64} from '../base64';
import {tr} from '../i18n';
import type {Datum} from '../imagery';
import {RPC} from '../openmower';
import {sha256Js} from '../sha256';
import {demoFlags} from './flags';

// map.backup.* as MowBite OS answers them (api 122), on with window.mowbiteDemoBackups: the map before every change of it and those
// made by hand. window.mowbiteDemoBackupsFails: the reason the next one made or put back is turned down for, UNKNOWN_BACKUP: the next
// one asked for got deleted from another phone, or LOST: the next one before a change couldn't be stored

type Before = 'app' | 'planner' | 'recording' | 'dock' | 'frame' | 'restore';
interface Kept {
  id: string;
  t: number;
  kind: 'auto' | 'manual';
  name: string | null;
  before: Before | null;
  text: string;
  sha256: string;
  datum: Datum;
}

const MAX_AUTO = 30;
const MAX_MANUAL = 50;
const PIECE = 262144;
const DAY = 86400;
const bytesOf = (text: string) => new TextEncoder().encode(text);
export const shaOf = (text: string) => sha256Js(bytesOf(text));
const refuse = (reason: string, message: string) => Object.assign(new Error(message), {code: -32000, data: {event: 'MAP_REFUSED', reason, message}});

// text: map/json as it is. now: unix seconds. put: a map in place of the one there is
export function demoBackups(mower: {text: () => string; now: () => number; datum: Datum; idle: () => boolean; put: (map: MowerMap) => void}) {
  // the oldest first
  const kept: Kept[] = [];
  let failed: {t: number; message: string} | null = null;
  let count = 0;
  const add = (what: {before: Before} | {name: string}, text = mower.text(), t = mower.now(), datum = mower.datum) => {
    const sha256 = shaOf(text);
    const id = `${String(++count).padStart(6, '0')}-${sha256.slice(0, 8)}`;
    kept.push({id, t: Math.floor(t), kind: 'name' in what ? 'manual' : 'auto', name: null, before: null, ...what, text, sha256, datum});
    const auto = kept.filter((b) => b.kind === 'auto');
    if (auto.length > MAX_AUTO) kept.splice(kept.indexOf(auto[0]), 1);
    return id;
  };
  const fits = (b: Kept) => b.datum.lat === mower.datum.lat && b.datum.lon === mower.datum.lon;
  const find = (params: unknown) => {
    const id = String((params as {id?: unknown})?.id);
    const b = kept.find((k) => k.id === id);
    if (b && failing('UNKNOWN_BACKUP')) kept.splice(kept.indexOf(b), 1);
    else if (b) return b;
    throw refuse('UNKNOWN_BACKUP', `There is no backup ${id}`);
  };
  // the reason a click test asked for, once
  const failing = (...reasons: string[]) => {
    const flags = demoFlags();
    const reason = String(flags.mowbiteDemoBackupsFails ?? '');
    if (!reasons.includes(reason)) return null;
    delete flags.mowbiteDemoBackupsFails;
    return reason;
  };

  // from before: an older garden recorded for another place of the datum, then the garden without its flower bed
  const first = JSON.parse(mower.text()) as MowerMap;
  const without = (...ids: string[]) => JSON.stringify({...first, areas: first.areas.filter((a) => !ids.includes(a.id))});
  add({before: 'recording'}, without('demo-flower-bed', 'demo-sandpit'), mower.now() - 40 * DAY, {...mower.datum, lat: mower.datum.lat + 0.001});
  add({name: tr('before the flower bed')}, without('demo-flower-bed'), mower.now() - 12 * DAY);
  add({before: 'app'}, without('demo-flower-bed'), mower.now() - 12 * DAY + 600);

  // the map there is before what changes it, unless it's the newest one kept already
  const keep = (before: Before) => {
    failed = null;
    const last = kept[kept.length - 1];
    if (last && last.sha256 === shaOf(mower.text()) && fits(last)) return;
    if (failing('LOST')) failed = {t: Math.floor(mower.now()), message: 'No space left on device'};
    else add({before});
  };
  return {
    keep,
    methods: {
      [RPC.mapBackupList]: () => ({
        backups: [...kept].reverse().map(({text, ...b}) => {
          const map = JSON.parse(text) as MowerMap;
          // (the pictures standing on the map are no areas)
          const areas = map.areas.filter((a) => !(a.properties.type === 'decor' && a.properties.pin === true)).length;
          return {...b, areas, docking_stations: map.docking_stations.length, size: bytesOf(text).length, fits: fits(b as Kept)};
        }),
        failed,
        max_auto: MAX_AUTO,
        max_manual: MAX_MANUAL,
        max_bytes: 20_000_000,
        max_manual_bytes: 10_000_000,
      }),
      [RPC.mapBackupCreate]: (params: unknown) => {
        const name = (params as {name?: unknown})?.name;
        if (typeof name !== 'string' || !name || [...name].length > 60) throw new Error('name has 1 to 60 characters');
        if (failing('BACKUPS_FULL') || kept.filter((b) => b.kind === 'manual').length >= MAX_MANUAL)
          throw refuse('BACKUPS_FULL', 'The backups made by hand take all the room: delete one first');
        return {id: add({name})};
      },
      [RPC.mapBackupGet]: (params: unknown) => {
        const b = find(params);
        const {offset = 0, size = PIECE} = params as {offset?: number; size?: number};
        const all = bytesOf(b.text);
        if (!(offset >= 0 && offset <= all.length && size >= 1 && size <= PIECE)) throw new Error(`offset lies in the text, size is 1 to ${PIECE}`);
        const piece = all.subarray(offset, offset + size);
        return {size: all.length, offset, data: toBase64(piece), sha256: sha256Js(piece), map_sha256: b.sha256};
      },
      [RPC.mapBackupRestore]: (params: unknown) => {
        if ((params as {expected_sha256?: unknown})?.expected_sha256 !== shaOf(mower.text())) throw Object.assign(new Error('map changed meanwhile'), {code: -32001});
        const b = find(params);
        if (failing('BUSY') || !mower.idle()) throw refuse('BUSY', 'The map changes back only while the mower rests');
        if (failing('BACKUP_DATUM') || !fits(b)) throw refuse('BACKUP_DATUM', 'The backup was recorded for another datum');
        if (failing('BACKUP_FAILED')) throw refuse('BACKUP_FAILED', 'The map of now cannot be kept, so the backup does not replace it: No space left on device');
        keep('restore');
        mower.put(JSON.parse(b.text));
        return {};
      },
      [RPC.mapBackupDelete]: (params: unknown) => {
        kept.splice(kept.indexOf(find(params)), 1);
        return {};
      },
    },
  };
}
