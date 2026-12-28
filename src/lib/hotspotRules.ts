// What the app knows of the Wi-Fi extender without asking the mower (lib/hotspot): types and what the status says. No
// imports of its own, the demo core uses it too

const MODES = ['off', 'repeater'] as const;
const STATES = ['off', 'on', 'held'] as const;
export type HotspotMode = (typeof MODES)[number];
export type HotspotState = (typeof STATES)[number];

// repeater in the host's status, and what host.hotspot_get and host.hotspot_set answer
export interface HotspotStatus {
  mode: HotspotMode;
  state: HotspotState;
  // why it is held, or LOGIN while off for the login; null while it starts
  reason: string | null;
  devices: number;
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
// the status's part, null where it is missing or broken
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseHotspotStatus(h: any): HotspotStatus | null {
  if (!h || !MODES.includes(h.mode) || !STATES.includes(h.state) || !count(h.devices)) return null;
  if (!(h.reason === null || typeof h.reason === 'string')) return null;
  return {mode: h.mode, state: h.state, reason: h.reason, devices: h.devices};
}
