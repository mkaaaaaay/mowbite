import {RPC} from './openmower';
import {EMERGENCY_TEXT} from './reasonTexts';
import {CAPACITY, readRpcLog, reasonsFromStart} from './roslog';
import {callRpc} from './rpc';

// whether an emergency may be let go of from away. hands: STOP was pressed or the mower lifted, silent: the mower doesn't
// say why it stopped, which counts the same
export type Release = 'ok' | 'hands' | 'silent';

const BY_HAND = ['STOP', 'LIFT', 'LIFT_MULTIPLE'];
const knownReason = (r: string) => r !== 'UNKNOWN' && Object.hasOwn(EMERGENCY_TEXT, r);

// from the reasons that came up since it began, null when they aren't known from its beginning on
export function releaseBy(reasons: readonly string[] | null): Release {
  if (reasons?.some((r) => BY_HAND.includes(r))) return 'hands';
  return reasons?.length && reasons.every(knownReason) ? 'ok' : 'silent';
}

// MowBite OS says it itself (robot_state.emergency_home_only from api 120 on)
export const releaseByOs = (homeOnly: unknown): Release => (homeOnly === 0 ? 'ok' : homeOnly === 1 ? 'hands' : 'silent');

// OpenMower: from the log it has in memory now (what the container keeps of it can be a minute old)
export async function askRelease(): Promise<Release> {
  try {
    return releaseBy(reasonsFromStart(readRpcLog(await callRpc(RPC.logs, {limit: CAPACITY}), 0, Infinity)));
  } catch {
    return 'silent';
  }
}
