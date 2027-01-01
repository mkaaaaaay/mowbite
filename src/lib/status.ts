import type {MowerLink} from '@/hooks/useMowerState';
import type {ChargeConfirmed} from './events';
import {clock} from './dates';
import {tr} from './i18n';
import {ALIGNING, CALIBRATING} from './openmower';

export function batteryColor(percent: number): 'success' | 'warning' | 'error' {
  if (percent > 50) return 'success';
  if (percent > 20) return 'warning';
  return 'error';
}

// the station's voltage on the contacts (om_v_charge)
export const chargeVolts = (vCharge: string | undefined) => Number(vCharge) > 20;

// on the station's contacts, whatever it's doing. is_charging drops when the battery is full, so the charge voltage counts too
export function onCharger(state: {is_charging: number} | null | undefined, vCharge?: string) {
  return !!state?.is_charging || chargeVolts(vCharge);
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

// the charger tells its state, the v1 mainboard has none (N/A)
export const chargerTells = (chargeState: string | undefined): chargeState is string => !!chargeState && chargeState !== 'N/A';

// what the charger does in the station: charging, done, off (not charging, also once it's done or holds back), a fault,
// or unknown. a state not in the list counts as charging. where the charger doesn't tell the current shows whether it's
// done, or the battery
export type Charge = 'charging' | 'done' | 'off' | 'fault' | 'unknown';
export function chargeOf(chargeState: string | undefined, current?: number, battery?: number): Charge {
  if (chargerTells(chargeState)) return CHARGE_STATES[chargeState]?.dock ?? 'charging';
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

// the mower stands and won't move by itself: idle with nothing running, no emergency and no drive announced (MowBite OS from
// api 120, robot_state.announced). anything there but null counts as announced
export const standsCalmly = (s: {current_state: string; current_sub_state?: string; emergency: number; announced?: unknown}) =>
  plainIdle(s) && !s.emergency && (s.announced ?? null) === null;

// MowBite OS's calibration drive runs: the mower drives by itself, without the blade
export const inCalibration = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'IDLE' && s.current_sub_state === CALIBRATING;

// MowBite OS drives straight ahead to find its heading before it runs a command, idle by its state
export const aligning = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'IDLE' && s.current_sub_state === ALIGNING;

// a job of MowBite OS waits for the lanes of its area, the blade off (api 116)
export const planningLanes = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'MOWING' && s.current_sub_state === 'PLANNING';

// MowBite OS runs as no mower yet, it waits for the choice in the setup (api 57): no driver, no actions
export const choosingPlatform = (s: {current_state: string; current_sub_state?: string}) => s.current_state === 'SETUP' && s.current_sub_state === 'PLATFORM';

// MowBite OS stands in front of an obstacle, the blade off, and mows on by itself. a pause by hand makes it MANUAL
export const heldByObstacle = (s: {current_state: string; pause_reason?: string}) => s.current_state === 'PAUSED' && s.pause_reason === 'OBSTACLE';

// the state in words and its colour, the same on the overview and in the badge next to a page's title (StatusBadge)
export type Tone = 'good' | 'live' | 'warn' | 'error' | 'neutral';
export type Head = {title: string; tone: Tone};

// the drivers' power is off: said instead of the state
export const hardwareOffHead = (): Head => ({title: tr('Hardware off'), tone: 'warn'});

// (one without a text is said by its name)
const STATES: Record<string, {text?: string; tone: Tone}> = {
  // not in the dock and nothing running (that's in stateHead)
  IDLE: {text: 'Waiting on the lawn', tone: 'warn'},
  MOWING: {text: 'Mowing', tone: 'live'},
  DOCKING: {text: 'Heading home', tone: 'live'},
  UNDOCKING: {text: 'Leaving the dock', tone: 'live'},
  AREA_RECORDING: {text: 'Recording an area', tone: 'live'},
  MANUAL_MOWING: {text: 'Mowing by hand', tone: 'live'},
  PAUSED: {text: 'Paused', tone: 'warn'},
  SETUP: {tone: 'warn'},
};
type State = {current_state: string; current_sub_state?: string; pause_reason?: string; emergency: number};
export function stateHead(state: State, docked: boolean, charge: Charge, confirmed?: ChargeConfirmed): Head {
  if (state.emergency) return {title: tr('Emergency'), tone: 'error'};
  if (docked) {
    const {text, warn} = dockText(charge, confirmed);
    return {title: text, tone: warn ? 'warn' : 'good'};
  }
  if (inSetupStep(state)) return {title: tr('Setup step running'), tone: 'live'};
  if (inCalibration(state)) return {title: tr('Calibration drive running'), tone: 'live'};
  if (aligning(state)) return {title: tr('Finding its heading'), tone: 'live'};
  if (planningLanes(state)) return {title: tr('The planner is working out the lanes'), tone: 'live'};
  if (choosingPlatform(state)) return {title: tr('Choose the mower'), tone: 'warn'};
  if (heldByObstacle(state)) return {title: tr('Stopped at an obstacle'), tone: 'warn'};
  const {text, tone} = STATES[state.current_state] ?? {tone: 'neutral'};
  return {title: text ? tr(text) : state.current_state.toLowerCase().replace(/_/g, ' '), tone};
}

// the same with the overview's own words for some. charger: on the station's contacts, docked only while idle there
export function headline(state: State, docked: boolean, charger: boolean, charge: Charge, area: string | undefined, confirmed?: ChargeConfirmed): Head {
  const current = state.current_state;
  const head = stateHead(state, docked, charge, confirmed);
  if (state.emergency) return {...head, title: tr('Emergency stop')};
  // left on in the dock it says so, it's why the map shows
  if (current === 'AREA_RECORDING' && charger) return {...head, title: tr('Recording mode, in the dock')};
  // carried into the dock say, it only counts once it's ended there
  if (current === 'PAUSED' && charger) return {...head, title: tr('Paused, in the dock')};
  if (current === 'MOWING' && area && !planningLanes(state)) return {...head, title: tr('Mowing {area}', {area})};
  return head;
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

