import {emergencyFlags, type MowerEvent} from './events';
import {stopParts} from './mower3d/glow';

// what the mow motor or its blade set off
const AT_BLADE = ['MOWER_RPM_TIMEOUT', 'MOWER_RPM_LIMIT', 'MOWER_NOT_STOPPED'];

export interface SetOff {
  // by their names in lib/mower3d/glow, the first one is looked at
  parts: readonly string[];
  // a problem without an emergency stop: orange in place of red
  warn: boolean;
}

// where on the mower a problem came from, null for one that isn't at a part
export function setOffAt({type, emergency, reason}: MowerEvent): SetOff | null {
  if (type === 'MOW_MOTOR_SPINUP_FAILED') return {parts: ['blade'], warn: true};
  if (type !== 'EMERGENCY' || !emergency) return null;
  const flags = emergencyFlags(reason);
  const parts = [...stopParts(flags), ...(flags.some((f) => AT_BLADE.includes(f)) ? ['blade'] : [])];
  return parts.length ? {parts, warn: false} : null;
}
