import type {MapArea, MowerMap} from '@/hooks/useMowerMap';
import type {BackupInfo, Backups} from './backups';
import type {Datum} from './imagery';
import {tr} from './i18n';
import {keptOs} from './mowers';
import {RPC} from './openmower';
import {BACKUP_REFUSED} from './reasonTexts';
import {callCommand, callRpc, methodsUnknown, rpcMethods} from './rpc';
import {rpcPieces} from './rpcImage';
import {refusalEvent} from './rpcText';

// The map backups MowBite OS keeps itself (map.backup.*, api 122): one before every change of the map, whoever made it, and those
// made by hand. OpenMower's are the container's (lib/backups)

interface Kept {
  id: string;
  t: number;
  kind: 'auto' | 'manual';
  // what changed the map then, null by hand
  before: string | null;
  name: string | null;
  areas: number;
  sha256: string;
  datum: Datum | null;
  fits: boolean;
  size?: number;
}
// whether it does, OpenMower never. undefined: MowBite OS hasn't said yet
export async function keepsBackups(): Promise<boolean | undefined> {
  const os = keptOs();
  const known = os === false ? null : await rpcMethods();
  return !known && os && methodsUnknown() ? undefined : !!known?.has(RPC.mapBackupList);
}

const BEFORE: Record<string, string> = {
  app: 'before saving the map',
  recording: 'before a recording',
  dock: 'before recording the dock',
  planner: 'before a change by the planner',
  frame: 'before answering where areas came from',
  restore: 'before restoring',
};
// the newest first as the mower lists them, not by their time: its clock can have been wrong
export async function listOsBackups(): Promise<Backups> {
  const r = await callRpc<{backups: Kept[]; failed: {t: number} | null; max_auto: number; max_manual: number}>(RPC.mapBackupList, {});
  return {
    list: r.backups.map(
      (b): BackupInfo => ({
        id: b.id,
        t: b.t,
        name: b.kind === 'auto' ? (BEFORE[b.before ?? ''] ?? '') : (b.name ?? ''),
        areas: b.areas,
        auto: b.kind === 'auto',
        size: b.size ?? 0,
        kept: {sha256: b.sha256, fits: b.fits, ...(b.datum && {datum: b.datum})},
      }),
    ),
    keep: {auto: r.max_auto, hand: r.max_manual},
    byMower: true,
    ...(r.failed && {failed: r.failed.t}),
  };
}

// the most the mower gives at once
const PIECE = 262144;
const MAX_BYTES = 20_000_000;
export async function loadOsBackup(id: string, sha256: string): Promise<MowerMap & {areas: MapArea[]}> {
  const bytes = await rpcPieces(RPC.mapBackupGet, {id}, {what: `backup ${id}`, sha256, piece: PIECE, max: MAX_BYTES});
  return JSON.parse(new TextDecoder().decode(bytes));
}
export const createOsBackup = (name: string) => callCommand<unknown>(RPC.mapBackupCreate, {name}, 20_000).then(() => {});
export async function deleteOsBackup(id: string): Promise<void> {
  try {
    await callRpc<unknown>(RPC.mapBackupDelete, {id});
  } catch (e) {
    // (gone already, deleted from another phone)
    if (refusalEvent(e)?.reason !== 'UNKNOWN_BACKUP') throw e;
  }
}

// what it means that a backup is turned down with this reason and what helps, where no line above says why. undefined for
// any other reason
export function backupHelp(reason?: string): string | undefined {
  const t = BACKUP_REFUSED[reason ?? ''];
  return t?.help && `${tr(t.help)} ${tr(t.fix)}`;
}
export const refusedHelp = (e: unknown) => backupHelp(refusalEvent(e)?.reason);
// only what helps, under the line that says why
export function refusedFix(e: unknown): string | undefined {
  const t = BACKUP_REFUSED[refusalEvent(e)?.reason ?? ''];
  return t && tr(t.fix);
}
