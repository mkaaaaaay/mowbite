import {infoNote} from './infoNote';
import {RPC} from './openmower';

// MowBite OS started on an older backup of its data (system.info data_rollback, api 58): the schemas before and after,
// the folder that keeps the data from before, when the backup was made and when the way back was (unix s). confirm:
// the map changed since the update, nothing mows by itself until data.rollback.confirm
export interface DataRollback {
  from: number;
  to: number;
  backup: string;
  backup_of: number;
  t: number;
  confirm: boolean;
}

function rollbackOf(v: unknown): DataRollback | null {
  const r = v as Partial<DataRollback> | null;
  return r && typeof r === 'object' && typeof r.backup_of === 'number' && typeof r.confirm === 'boolean' ? (r as DataRollback) : null;
}

const note = infoNote<DataRollback>({
  method: RPC.dataRollbackConfirm,
  event: 'DATA_ROLLBACK',
  of: (info) => rollbackOf(info.data_rollback),
  left: () => null,
});

// the map is checked: the note goes and mowing by itself is free again. throws what the mower answered
export const confirmRollback = () => note.confirm();
export const rollbackNow = note.now;
export const subscribeRollback = note.subscribe;
export const useDataRollback = note.use;
