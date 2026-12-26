import {RPC} from './openmower';
import {callRpc} from './rpc';

// The way back to OpenMower on a mower where MowBite OS took its place through the MowBite Updater (openmower.*,
// api 97): the updater runs the switch, the OS hands it over and says how it goes

export type BackState = 'ready' | 'running' | 'failed' | 'unavailable';
export type BackFailed = 'not_docked' | 'busy' | 'stop' | 'back' | 'keep' | 'other';
export type BackMap = 'os' | 'os_lost' | 'old' | 'old_unsafe';
export interface BackStatus {
  state: BackState;
  reason: BackFailed | null;
  progress: {step: string; percent: number | null; since: number | null} | null;
  t: number | null;
  last_back: {t: number; map: BackMap} | null;
}

// asked this often, while a switch runs more often (the OS asks the updater every 30 s, every 5 s then)
export const BACK_LOOK_MS = 30_000;
export const BACK_RUNNING_MS = 5_000;

export const loadBack = () => callRpc<BackStatus>(RPC.openmowerStatus);
export const startBack = () => callRpc<{accepted: boolean}>(RPC.openmowerBack);

// the start, then a look at the state: a start the OS took stays taken when the look gets no answer (the OS is going down)
export async function startBackAndLook(taken: () => void): Promise<BackStatus | null> {
  await startBack();
  taken();
  return loadBack().catch(() => null);
}

// why the last way back stopped, a line under its title
export const BACK_FAILED: Record<BackFailed, string> = {
  not_docked: "The mower wasn't idle in the dock. MowBite OS keeps running.",
  busy: 'MowBite OS was busy while handing over its map. It keeps running, try again once the mower is idle in the dock.',
  stop: "MowBite OS couldn't be stopped. Continuing picks up where it stopped.",
  back: "OpenMower didn't start. Continuing picks up where it stopped.",
  keep: "A step couldn't be saved, for example because the storage is full. Continuing picks up where it stopped.",
  other: 'Try again. If it fails again, create a support package.',
};
// these go on from where they stopped
export const BACK_GOES_ON: BackFailed[] = ['stop', 'back', 'keep'];
// what OpenMower does once it runs again, before every way back
export const BACK_STARTS =
  "After that, OpenMower uses its schedule from before the switch again. If a start is scheduled or OpenMower is in automatic mode, the mower will start moving on its own. The locks from MowBite OS don't apply in OpenMower.";
// what OpenMower got of the map at the last way back
export const BACK_MAP: Record<BackMap, string> = {
  os: 'OpenMower got the map of MowBite OS.',
  os_lost: "OpenMower got the map of MowBite OS, without what it can't take.",
  old: 'OpenMower got its map from before the switch.',
  old_unsafe: "OpenMower got its map from before the switch, because it couldn't have kept the areas of MowBite OS that aren't mowed.",
};
