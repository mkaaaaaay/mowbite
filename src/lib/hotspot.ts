import {reason} from './auth/login';
import {RPC} from './openmower';
import {callCommand} from './rpc';
import {type HotspotMode, type HotspotStatus} from './hotspotRules';

export * from './hotspotRules';

// The mower as a Wi-Fi extender: it sends the home Wi-Fi on under its name and password (host.hotspot_set, repeater in
// the host's status). Offered where the host's status has it; the method is not in the method lists and only in the box
// once the login is set
export const setHotspot = (mode: HotspotMode) => callCommand<HotspotStatus>(RPC.hostHotspotSet, {mode}, 10000);

// the host's refusals of host.hotspot_set
const REFUSALS = ['INVALID', 'LOGIN_OPEN', 'NOT_APP', 'UNSUPPORTED', 'INTERNAL'] as const;
export type HotspotRefusal = (typeof REFUSALS)[number];
// the host's reason of an error, null for anything else
export const hotspotRefusal = (e: unknown): HotspotRefusal | null => {
  const r = reason(e);
  return REFUSALS.find((x) => x === r) ?? null;
};
