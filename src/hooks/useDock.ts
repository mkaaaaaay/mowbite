import {useBatteryLevel} from '@/hooks/useBatteryLevel';
import {useChargeConfirmed} from '@/hooks/useChargeConfirmed';
import {useSensorValue} from '@/hooks/useMowerSensors';
import type {MowerState} from '@/hooks/useMowerState';
import type {RecentRuns} from '@/hooks/useRecentRuns';
import {useOsApi} from '@/lib/mowerOs';
import {chargeOf, chargerTells, chargeVolts, onCharger} from '@/lib/status';

const asIs = (v: string | undefined) => v;

// on the station's contacts, whatever it's doing
export function useCharger(state: MowerState | null): boolean {
  const volts = useSensorValue('om_v_charge', chargeVolts);
  return !!volts || onCharger(state);
}

// the mower at its station. charger: on the contacts, whatever it's doing. docked: idle there. charge: what the charger
// does. confirmed: whether MowBite OS saw it charge (useChargeConfirmed), by the last runs. battery: in % where the page
// has it, else it's asked for where the charger doesn't tell
export function useDock(state: MowerState | null, recent: RecentRuns | null, battery?: number) {
  const charger = useCharger(state);
  const chargeState = useSensorValue('om_charge_state', asIs);
  const tells = chargerTells(chargeState);
  const current = useSensorValue('om_charge_current', (v) => (tells || v === undefined ? undefined : Number(v)));
  const level = useBatteryLevel(battery === undefined && !tells);
  const confirmed = useChargeConfirmed(useOsApi(), state ? charger : undefined, recent?.today, recent?.latest);
  const percent = battery ?? level ?? (state ? Math.round(state.battery_percentage * 100) : undefined);
  return {charger, docked: charger && state?.current_state === 'IDLE', charge: chargeOf(chargeState, current, percent), confirmed};
}
