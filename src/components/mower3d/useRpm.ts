import {sensorSilent, useMowerSensors} from '@/hooks/useMowerSensors';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {DASH_RPM} from '@/lib/dashboard';
import type {Fact} from '@/lib/factRows';
import {fmt, tr} from '@/lib/i18n';
import {bladeSpin, outOfRange} from '@/lib/sensorLimits';

const RPM = 'om_mow_motor_rpm';

// how fast the blade turns, undefined while it isn't known, and what's said of it, null while it stands
export interface Blade {
  rpm: number | undefined;
  fact: Fact | null;
}
export function useRpm(): Blade {
  const {infos, values} = useMowerSensors();
  const state = useMowerStateValue((l) => l.state?.current_state);
  const info = infos.find((i) => i.sensor_id === RPM);
  if (!info || values[RPM] === undefined || sensorSilent(RPM)) return {rpm: undefined, fact: null};
  const rpm = Number(values[RPM]) || 0;
  const value = `${fmt(Math.round(Math.abs(rpm) / 10) * 10)} ${tr('rpm')}`;
  return {rpm, fact: bladeSpin(rpm) ? {key: DASH_RPM, label: tr('Blade Speed'), value, warn: outOfRange(info, values[RPM], state)} : null};
}
