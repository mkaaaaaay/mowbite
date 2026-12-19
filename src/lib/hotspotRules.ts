// What the app knows of the hotspot without asking the mower (lib/hotspot): types, what the status says, and what the mower
// takes. No imports of its own, the demo core uses it too

const MODES = ['off', 'extender', 'extender_cellular'] as const;
export const HOTSPOT_ACCESS = ['app', 'internet'] as const;
const STATES = ['off', 'on', 'held'] as const;
export type HotspotMode = (typeof MODES)[number];
export type HotspotAccess = (typeof HOTSPOT_ACCESS)[number];
export type HotspotState = (typeof STATES)[number];
// where the demo mower is reached, it has no address
export const DEMO_ADDRESS = 'demo';

// in the host's status, without the password and the limits
export interface HotspotStatus {
  state: HotspotState;
  reason: string | null;
  devices: number;
  used_day_mb: number;
  used_month_mb: number;
  mode: HotspotMode;
  // null until it was turned on the first time: the mower makes up a name then
  ssid: string | null;
  access: HotspotAccess;
  while_mowing: boolean;
  limit_day_mb: number;
  limit_month_mb: number;
  max_devices: number;
  // the mower's own address in its Wi-Fi, null where the status has none
  address: string | null;
  // the modes the mower offers, where the status names them
  modes?: HotspotMode[];
}
// [min, max]
export type Range = [number, number];
export interface HotspotLimits {
  ssid_max: number;
  password_min: number;
  password_max: number;
  // how long the one is the mower makes up
  password_made: number;
  limit_day_mb: Range;
  limit_month_mb: Range;
  // min === max: the platform's number, not to be set
  max_devices: Range;
  // the modes the mower offers; missing: off and extender
  modes?: HotspotMode[];
}
// what host.hotspot_get answers
export interface Hotspot extends HotspotStatus {
  password: string | null;
  limits: HotspotLimits;
}
// what host.hotspot_set takes, any part of it; while_mowing is the OS's to set. A NaN number is an empty field
export interface HotspotChange {
  mode?: HotspotMode;
  ssid?: string;
  password?: string;
  access?: HotspotAccess;
  limit_day_mb?: number;
  limit_month_mb?: number;
  max_devices?: number;
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;
// the status's part, null where it is missing or broken
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseHotspotStatus(h: any): HotspotStatus | null {
  if (!h || !STATES.includes(h.state) || !MODES.includes(h.mode) || !HOTSPOT_ACCESS.includes(h.access)) return null;
  if (!(h.reason === null || typeof h.reason === 'string') || !(h.ssid === null || typeof h.ssid === 'string') || typeof h.while_mowing !== 'boolean') return null;
  if (!count(h.devices) || !count(h.used_day_mb) || !count(h.used_month_mb)) return null;
  if (!count(h.max_devices) || !count(h.limit_day_mb) || !count(h.limit_month_mb)) return null;
  const modes = Array.isArray(h.modes) ? MODES.filter((m) => h.modes.includes(m)) : null;
  return {
    state: h.state,
    reason: h.reason ?? null,
    devices: h.devices,
    used_day_mb: h.used_day_mb,
    used_month_mb: h.used_month_mb,
    mode: h.mode,
    ssid: h.ssid,
    access: h.access,
    while_mowing: h.while_mowing,
    limit_day_mb: h.limit_day_mb,
    limit_month_mb: h.limit_month_mb,
    max_devices: h.max_devices,
    address: typeof h.address === 'string' && h.address ? h.address : null,
    ...(modes?.length && {modes}),
  };
}

export type FieldProblem = 'EMPTY' | 'CHARS' | 'EDGE_SPACE' | 'TOO_SHORT' | 'TOO_LONG' | 'NOT_WHOLE' | 'TOO_LOW' | 'TOO_HIGH';
export type HotspotProblems = Partial<Record<keyof HotspotChange, FieldProblem>>;
const PRINTABLE = /^[\x20-\x7e]*$/;
function inRange(n: number, [min, max]: Range): FieldProblem | null {
  if (Number.isNaN(n)) return 'EMPTY';
  if (!Number.isInteger(n)) return 'NOT_WHOLE';
  if (n < min) return 'TOO_LOW';
  return n > max ? 'TOO_HIGH' : null;
}
// the fields of a change the mower would turn down, each with a code; none means it can be sent. The password may be
// empty: the mower makes one up
export function hotspotProblems(change: HotspotChange, limits: HotspotLimits): HotspotProblems {
  const out: HotspotProblems = {};
  const {ssid, password} = change;
  if (ssid !== undefined) {
    if (!ssid) out.ssid = 'EMPTY';
    else if (!PRINTABLE.test(ssid)) out.ssid = 'CHARS';
    else if (ssid !== ssid.trim()) out.ssid = 'EDGE_SPACE';
    else if (ssid.length > limits.ssid_max) out.ssid = 'TOO_LONG';
  }
  if (password) {
    if (!PRINTABLE.test(password)) out.password = 'CHARS';
    else if (password.length < limits.password_min) out.password = 'TOO_SHORT';
    else if (password.length > limits.password_max) out.password = 'TOO_LONG';
  }
  for (const key of ['limit_day_mb', 'limit_month_mb', 'max_devices'] as const) {
    const n = change[key];
    const p = n === undefined ? null : inRange(n, limits[key]);
    if (p) out[key] = p;
  }
  return out;
}
