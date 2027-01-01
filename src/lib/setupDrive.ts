import {ACTION, RPC} from './openmower';
import type {PartState} from './setup';
import {plainIdle} from './status';

// the drive out of the dock and back in three parts (left, driving in, on the contacts), by the state of the mower. the
// contacts only count with the step's tick, the mower says itself whether the run did
export function drivenParts(current: string | undefined, passed: boolean): PartState[] {
  if (passed) return ['ok', 'ok', 'ok'];
  if (current === 'UNDOCKING') return ['waiting', 'open', 'open'];
  if (current === 'MOWING' || current === 'PAUSED') return ['ok', 'open', 'open'];
  if (current === 'DOCKING') return ['ok', 'waiting', 'open'];
  return ['open', 'open', 'open'];
}

// the one button a drive has, by the state of the mower. home: idle on the lawn, from where it can drive home by itself
export function driveButton(state: {current_state: string; current_sub_state?: string}, charger: boolean, home: boolean): {id: string; label: string} {
  if (home) return {id: RPC.dockingStart, label: 'Go home'};
  if (plainIdle(state)) return {id: ACTION.startMowing, label: 'Start mowing'};
  if (state.current_state === 'UNDOCKING') return {id: ACTION.abortUndocking, label: 'Stop undocking'};
  if (state.current_state === 'DOCKING') return {id: ACTION.abortDocking, label: 'Stop docking'};
  return {id: ACTION.goHome, label: state.current_state === 'PAUSED' && charger ? 'End here' : 'Go home'};
}
