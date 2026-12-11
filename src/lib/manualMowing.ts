import type {MowerState} from '@/hooks/useMowerState';

// Mowing by hand as the mower's own mode (MowBite OS on a Tron): driven with the stick, the blade on and off by its own
// calls. The blade turns only while the device that switched it on says it's there (alive with the token of its
// blade_on, lib/manualHold); the mower switches it off for good when that stops and for each reason in BLADE_OFF
export const MANUAL_MOWING = 'MANUAL_MOWING';
// its page
export const MANUAL_PAGE = '/hand';

export const MANUAL = {
  // into the mode from idle, and out of it
  start: 'manual_mowing.start',
  stop: 'manual_mowing.stop',
  bladeOn: 'manual_mowing.blade_on',
  alive: 'manual_mowing.alive',
  // taken in every state from every device, it ends nothing else
  bladeOff: 'manual_mowing.blade_off',
} as const;

// the answer to blade_on: the token alive needs, how long the blade waits for it and for a drive, the speeds while it turns
export interface BladeLease {
  token: string;
  lease_s: number;
  idle_s: number;
  max_forward: number;
  max_reverse: number;
}

// a call of the mode turned down (-32600, data.event), why in data.reason
export const MANUAL_REFUSED = 'MANUAL_MOWING_REFUSED';

// the blade in the mode as the mower measures it, null outside the mode. only a plain 0 counts as off
export const manualBlade = (state: Pick<MowerState, 'current_state' | 'blade_running'> | null | undefined): boolean | null =>
  state?.current_state === MANUAL_MOWING ? state.blade_running !== 0 : null;

// a lease as the mower sent it, null for anything that isn't one: alive can't be sent without its token
export function bladeLease(v: unknown): BladeLease | null {
  const a = v as Partial<BladeLease> | null;
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0;
  return a && typeof a.token === 'string' && a.token && num(a.lease_s) && num(a.idle_s) && num(a.max_forward) && num(a.max_reverse)
    ? {token: a.token, lease_s: a.lease_s!, idle_s: a.idle_s!, max_forward: a.max_forward!, max_reverse: a.max_reverse!}
    : null;
}
