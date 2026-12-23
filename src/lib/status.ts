import type {MowerLink} from '@/hooks/useMowerState';
import type {ChargeConfirmed} from './events';
import {clock} from './dates';
import {tr} from './i18n';
import {ALIGNING, CALIBRATING} from './openmower';

export type StatusColor = 'success' | 'warning' | 'error' | 'accent';

export function stateColor(state: string | undefined): StatusColor {
  switch (state) {
    case 'MOWING':
    case 'DOCKED':
      return 'success';
    case 'PAUSED':
    case 'DOCKING':
    case 'UNDOCKING':
      return 'warning';
    case 'ERROR':
      return 'error';
    default:
      return 'accent';
  }
}

export function batteryColor(percent: number): 'success' | 'warning' | 'error' {
  if (percent > 50) return 'success';
  if (percent > 20) return 'warning';
  return 'error';
}

// on the station's contacts, whatever it's doing. is_charging drops when the battery is full, so the charge voltage counts too
export function onCharger(state: {is_charging: number} | null | undefined, vCharge?: string) {
  return !!state?.is_charging || Number(vCharge) > 20;
}

// idle in the station
export function isDocked(state: {current_state: string; is_charging: number} | null | undefined, vCharge?: string) {
  return state?.current_state === 'IDLE' && onCharger(state, vCharge);
}

// the charger's state as the firmware names it (om_charge_state; the simulator: CC, CV; MowBite OS: Fast Charge, which
// names no stage, also while pre-charging an empty battery), in words. dock: what it means in the dock, left out for the ones that charge
const CHARGE_STATES: Record<string, {text: string; dock?: Charge}> = {
  'Not Charging': {text: 'Not Charging', dock: 'off'},
  'Trickle Charge': {text: 'Trickle Charge'},
  'Pre Charge': {text: 'Pre Charge'},
  'Fast Charge (CC)': {text: 'Fast Charge (CC)'},
  'Fast Charge': {text: 'Charging the battery'},
  'Taper Charge (CV)': {text: 'Taper Charge (CV)'},
  'Top Off': {text: 'Top Off'},
  Done: {text: 'Fully charged', dock: 'done'},
  Fault: {text: 'Fault', dock: 'fault'},
  'Comms Error': {text: 'Comms Error', dock: 'fault'},
  Unknown: {text: 'Unknown', dock: 'unknown'},
  'Charger Not Found': {text: 'Charger Not Found', dock: 'fault'},
  'Error (Fault)': {text: 'Error (Fault)', dock: 'fault'},
  'Charger Comms Error': {text: 'Charger Comms Error', dock: 'fault'},
  CC: {text: 'Fast Charge (CC)'},
  CV: {text: 'Taper Charge (CV)'},
};
export const chargeStateText = (state: string) => tr(CHARGE_STATES[state]?.text ?? state);

// what the charger does in the station: charging, done, off (not charging, also once it's done or holds back), a fault,
// or unknown. a state not in the list counts as charging. the v1 mainboard has no charger state (N/A): there the current
// tells whether it's done, or the battery
export type Charge = 'charging' | 'done' | 'off' | 'fault' | 'unknown';
export function chargeOf(chargeState: string | undefined, current?: number, battery?: number): Charge {
  if (chargeState && chargeState !== 'N/A') return CHARGE_STATES[chargeState]?.dock ?? 'charging';
  const done = (current !== undefined && Number.isFinite(current) && Math.abs(current) < 0.1) || (battery !== undefined && battery >= 99);
  return done ? 'done' : 'charging';
}

// idle in the dock, the dashboard's words. confirmed: MowBite OS said it charges (true), slowly ('slow') or not yet (false),
// null when it isn't known, undefined on OpenMower. warn: MowBite OS saw no charge on the contacts, or the charger reports a fault
export function dockText(charge: Charge, confirmed?: ChargeConfirmed): {text: string; warn: boolean} {
  if (charge === 'fault') return {text: tr('In the dock, charging error'), warn: true};
  if (confirmed === 'slow') return {text: tr('Charging slowly in the dock'), warn: false};
  if (confirmed === false || charge === 'off') return {text: tr('In the dock, not charging'), warn: confirmed === false};
  if (confirmed === null || charge === 'unknown') return {text: tr('In the dock'), warn: false};
  return {text: charge === 'done' ? tr('Charged, in the dock') : tr('Charging in the dock'), warn: false};
}

// a step of the setup program turns the wheels (MowBite OS from api 44)
export const inSetupStep = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'IDLE' && s.current_sub_state === 'SETUP';

// idle with nothing running: MowBite OS drives to a point, calibrates or runs a setup step as IDLE with a sub state
export const plainIdle = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'IDLE' && !s.current_sub_state;

// MowBite OS's calibration drive runs: the mower drives by itself, without the blade
export const inCalibration = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'IDLE' && s.current_sub_state === CALIBRATING;

// MowBite OS drives straight ahead to find its heading before it runs a command, idle by its state
export const aligning = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'IDLE' && s.current_sub_state === ALIGNING;

// a job of MowBite OS waits for the lanes of its area, the blade off (api 116)
export const planningLanes = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'MOWING' && s.current_sub_state === 'PLANNING';

// MowBite OS runs as no mower yet, it waits for the choice in the setup (api 57): no driver, no actions
export const choosingPlatform = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'SETUP' && s.current_sub_state === 'PLATFORM';

export function statusText(
  state: {current_state: string; current_sub_state?: string; emergency: number; is_charging: number} | null | undefined,
  docked: boolean,
  charge: Charge,
  confirmed?: ChargeConfirmed,
): string {
  if (!state) return '';
  if (state.emergency) return tr('Emergency');
  if (docked) return dockText(charge, confirmed).text;
  if (inSetupStep(state)) return tr('Setup step running');
  if (inCalibration(state)) return tr('Calibration drive running');
  if (aligning(state)) return tr('Finding its heading');
  if (planningLanes(state)) return tr('The planner is working out the lanes');
  if (choosingPlatform(state)) return tr('Choose the mower');
  const names: Record<string, string> = {
    // not in the dock (that's above), as the dashboard says it
    IDLE: 'Waiting on the lawn',
    MOWING: 'Mowing',
    DOCKING: 'Heading home',
    UNDOCKING: 'Leaving the dock',
    AREA_RECORDING: 'Recording an area',
    MANUAL_MOWING: 'Mowing by hand',
    PAUSED: 'Paused',
  };
  const name = names[state.current_state];
  if (name) return tr(name);
  return state.current_state.toLowerCase().replace(/_/g, ' ');
}

// confirmed: MowBite OS said it charges (true), slowly ('slow') or not yet (false), null when it isn't known, undefined on OpenMower
// the overview's words for the state, and their colour. charger: on the station's contacts
export function headline(state: {current_state: string; current_sub_state?: string; emergency: number; is_charging: number}, docked: boolean, charger: boolean, charge: Charge, area: string | undefined, confirmed?: ChargeConfirmed) {
  if (state.emergency) return {title: tr('Emergency stop'), tone: 'error'};
  // left on in the dock it says so, it's why the map shows. docked is idle only, so it's the station's contacts here
  if (state.current_state === 'AREA_RECORDING') return {title: charger ? tr('Recording mode, in the dock') : tr('Recording an area'), tone: 'live'};
  if (docked) {
    const d = dockText(charge, confirmed);
    return {title: d.text, tone: d.warn ? 'warn' : 'good'};
  }
  switch (state.current_state) {
    case 'MOWING':
      if (planningLanes(state)) return {title: tr('The planner is working out the lanes'), tone: 'live'};
      return {title: area ? tr('Mowing {area}', {area}) : tr('Mowing'), tone: 'live'};
    case 'DOCKING':
      return {title: tr('Heading home'), tone: 'live'};
    case 'UNDOCKING':
      return {title: tr('Leaving the dock'), tone: 'live'};
    case 'PAUSED':
      // carried into the dock say, it only counts once it's ended there
      return {title: charger ? tr('Paused, in the dock') : tr('Paused'), tone: 'warn'};
    case 'IDLE':
      if (inCalibration(state)) return {title: tr('Calibration drive running'), tone: 'live'};
      if (aligning(state)) return {title: tr('Finding its heading'), tone: 'live'};
      return inSetupStep(state) ? {title: tr('Setup step running'), tone: 'live'} : {title: tr('Waiting on the lawn'), tone: 'warn'};
    default:
      if (choosingPlatform(state)) return {title: tr('Choose the mower'), tone: 'warn'};
      return {title: statusText(state, docked, charge, confirmed), tone: 'neutral'};
  }
}

// said with it for a mower on a way it was sent on from here: without the connection it isn't stopped from here
export const GOES_ON = 'The mower goes on without the app. To stop it, press STOP on the mower.';

// why what's shown isn't live (isLive) and since when. os: MowBite OS, it has no mower_logic
export function staleText(link: MowerLink, os = false): string {
  return tr(
    !link.connected
      ? 'Connection lost, last data at {time}'
      : link.silent
        ? os
          ? 'No state from the mower since {time}, the rest answers'
          : "mower_logic hasn't sent its state since {time}, the rest of OpenMower answers"
        : 'No data from the mower since {time}',
    {time: clock(link.lastAt / 1000, true)},
  );
}

// how good the gps position is. The receiver doesn't report fix or float, so it's told by its estimated accuracy (m):
// a few cm is an rtk fix, up to the mower's limit (mower_logic/max_position_accuracy, 0.2 m by default) still
// usable, worse the mower ignores it. 999 and more is no fix at all (xbot_positioning)
export type GpsQuality = 'none' | 'fix' | 'float' | 'poor';
export function gpsQuality(accuracy: number | undefined, limit = 0.2): GpsQuality {
  // (no number or below zero: a placeholder, not a position to trust)
  if (typeof accuracy !== 'number' || !(accuracy >= 0) || accuracy >= 999) return 'none';
  if (accuracy > (Number.isFinite(limit) ? limit : 0.2)) return 'poor';
  return accuracy <= 0.05 ? 'fix' : 'float';
}

export const GPS_QUALITY_LABEL: Record<GpsQuality, string> = {none: 'no fix', fix: 'RTK fix', float: 'float', poor: 'too inaccurate'};

// the wifi by its signal (coverage.ts wifiLevel), the words of the coverage layer
export const WIFI_LEVEL_LABEL = {good: 'strong', ok: 'medium', bad: 'weak'} as const;

