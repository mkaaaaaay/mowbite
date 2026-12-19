import {reason} from './auth/login';
import {RPC} from './openmower';
import {callCommand, callRpc, RpcError} from './rpc';
import {type Hotspot, type HotspotChange, type HotspotLimits, type HotspotMode, type HotspotStatus} from './hotspotRules';

export * from './hotspotRules';

// The mower as a Wi-Fi extender for devices near it (host.hotspot_get, host.hotspot_set, hotspot in the host's status).
// Offered where the host's status has the hotspot; the methods are not in the method lists. Both are in the box once the
// login is set; the password goes only to the mower and is never kept or logged

// the modes to choose from: the mower's list from its answer or its status; where neither names them off and extender,
// before the first answer the current one besides
const BASIC: HotspotMode[] = ['off', 'extender'];
export function hotspotModes(limits: HotspotLimits | null, status: Pick<HotspotStatus, 'mode' | 'modes'>): HotspotMode[] {
  const told = limits?.modes ?? status.modes;
  if (told || limits || BASIC.includes(status.mode)) return told ?? BASIC;
  return [...BASIC, status.mode];
}

// the settings with the password, read in the box; the password goes to the caller only
export const loadHotspot = () => callRpc<Hotspot>(RPC.hostHotspotGet, {}, 10000);
// what changes, answered like host.hotspot_get
export const setHotspot = (change: HotspotChange) => callCommand<Hotspot>(RPC.hostHotspotSet, change, 10000);

// the host's refusals of host.hotspot_set
const REFUSALS = ['INVALID', 'NOT_YET', 'LOGIN_OPEN', 'NOT_APP', 'UNSUPPORTED', 'INTERNAL'] as const;
export type HotspotRefusal = (typeof REFUSALS)[number];
// the host's reason of an error, null for anything else
export const hotspotRefusal = (e: unknown): HotspotRefusal | null => {
  const r = reason(e);
  return REFUSALS.find((x) => x === r) ?? null;
};
// the field an INVALID names
export const invalidField = (e: unknown): string | null => (e instanceof RpcError && typeof e.data?.field === 'string' ? e.data.field : null);

