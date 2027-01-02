'use client';

import {isObj} from '@/lib/mergeChanges';
import {getMqttClient, onTopic} from '@/lib/mqttClient';
import type {Waiting} from '@/lib/waiting';
import {useSyncExternalStore} from 'react';
import {TOPIC} from '@/lib/openmower';
import {aligning, chargeVolts} from '@/lib/status';
import {lastSensorAt, useSensorValue} from './useMowerSensors';

export interface Announced {
  by: string;
  command: string;
  seconds_left: number;
}

// the whole seconds left until it drives, counted on from the state that said it (at)
export const announcedLeft = (a: Announced, at: number, now: number) => Math.max(0, Math.ceil(a.seconds_left - Math.max(0, now - at) / 1000));

export interface MowerState {
  battery_percentage: number;
  gps_percentage: number;
  current_state: string;
  current_sub_state?: string;
  // MowBite OS: in PAUSED what holds it (MANUAL, OBSTACLE, ...), empty otherwise
  pause_reason?: string;
  // while mowing: the mowing area (in map order), the path of its plan and the pose on that path, -1 otherwise
  current_area?: number;
  current_path?: number;
  current_path_index?: number;
  // MowBite OS (api 105): pieces of the plan left out, and the one of them mowed again now
  left_out?: {path: number; first: number; last: number; retry: boolean}[];
  retry?: {path: number; first: number; last: number; index: number} | null;
  emergency: number;
  // MowBite OS: the bits of the emergency (reasonTexts EMERGENCY_BITS), 0 without one
  emergency_reason?: number;
  is_charging: number;
  rain_detected: number;
  // MowBite OS (api 119): what it waits for to go on or home by itself (lib/waiting), unix s
  waiting?: Waiting | null;
  // MowBite OS (api 120): standing, it says with light and sound that it drives in seconds_left, null otherwise
  announced?: Announced | null;
  // MowBite OS (api 120): 1 once STOP was pressed or the mower was lifted in this emergency (lib/awayRelease)
  emergency_home_only?: number;
  // MowBite OS (api 132): whether it looks behind itself backing out of a strip, off or none it's blind there
  rear_watch?: 'watching' | 'off' | 'none';
  // MowBite OS: 1 while the blade may turn, 0 once it is off (lib/manualMowing reads it while mowing by hand)
  blade_running?: number;
  pose: {
    x: number;
    y: number;
    heading: number;
    pos_accuracy: number;
    // MowBite OS: how far off the heading may be (rad), and 1 once it's known
    heading_accuracy?: number;
    heading_valid?: number;
  };
}

export interface MowerLink {
  // the last state that came, kept while the connection is gone
  state: MowerState | null;
  connected: boolean;
  // connected, but no state for a while: ros stopped, or the wifi is gone and the socket hasn't noticed yet
  stale: boolean;
  // ms, when the last state came
  lastAt: number;
  // just back from the background and connecting again, for a few seconds that's not a lost connection
  resuming: boolean;
  // connected, but no state for longer than OpenMower takes to start again
  overdue: boolean;
  // overdue while the rest of OpenMower answers (its sensors come), only mower_logic sends no state: it isn't running, starting again
  // or waiting for something (the MowBite Planner with OM_PLANNER=external)
  silent: boolean;
  // no connection for a while: the mower is off, elsewhere or the address is wrong
  unreachable: boolean;
}

// mower_logic sends its state once a second, this long without one means none is coming
const STALE_MS = 5000;
// OpenMower starting again takes a while, mower_logic waiting for a planner gives up after 60 s
const SILENT_MS = 20000;
// a first connection takes a few seconds at most
const UNREACHABLE_MS = 12000;

// no state from mower_logic for SILENT_MS, since the last one or since connecting
export const stateOverdue = (connected: boolean, since: number, now = Date.now()) => connected && since > 0 && now - since > SILENT_MS;

// the same while the sensors still come
export function logicSilent(connected: boolean, since: number, sensorsAt: number, now = Date.now()): boolean {
  return stateOverdue(connected, since, now) && sensorsAt > 0 && now - sensorsAt < STALE_MS;
}

// without a connection for UNREACHABLE_MS, since it was lost or first tried
export const outOfReach = (connected: boolean, since: number, now = Date.now()) => !connected && now - since > UNREACHABLE_MS;

// robot_state/json with what every page reads (its state and pose), throws for one without, it's left out then
export function stateFrom(text: string): MowerState {
  const s = JSON.parse(text);
  if (!isObj(s) || typeof s.current_state !== 'string' || !isObj(s.pose)) throw new Error('not a state');
  return s as unknown as MowerState;
}

const NONE: MowerLink = {state: null, connected: false, stale: false, lastAt: 0, resuming: false, overdue: false, silent: false, unreachable: false};
const RESUME_MS = 8000;
// one store for every page, so remounting doesn't flash "waiting" or "connection lost"
let link = NONE;
let started = false;
let resumedAt = 0;
let connectedAt = 0;
// since when there's no connection
let downAt = 0;
const listeners = new Set<() => void>();
// each state as it comes
const hears = new Set<(s: MowerState) => void>();
// undocking or docking, when it last said so
let onWay = {state: '', at: 0};

function update(patch: Partial<MowerLink>) {
  if ((Object.keys(patch) as (keyof MowerLink)[]).every((k) => link[k] === patch[k])) return;
  link = {...link, ...patch};
  listeners.forEach((l) => l());
}

function start() {
  if (started) return;
  started = true;
  const c = getMqttClient();
  downAt = Date.now();
  c.on('connect', () => {
    connectedAt = Date.now();
    update({connected: true, unreachable: false});
  });
  // (each try that fails closes too)
  c.on('close', () => {
    if (link.connected) downAt = Date.now();
    update({connected: false});
  });
  if (c.connected) {
    connectedAt = Date.now();
    update({connected: true});
  }
  onTopic(TOPIC.robotState, (payload) => {
    let state: MowerState;
    try {
      state = stateFrom(payload.toString());
    } catch {
      // ignore malformed payloads
      return;
    }
    if (state.current_state === 'UNDOCKING' || state.current_state === 'DOCKING') onWay = {state: state.current_state, at: Date.now()};
    // back once a state comes over a connection made after the return, one still queued on the old one doesn't count
    const back = link.resuming && connectedAt >= resumedAt;
    update({
      state,
      lastAt: Date.now(),
      stale: false,
      overdue: false,
      silent: false,
      ...(back ? {resuming: false} : {}),
    });
    hears.forEach((l) => l(state));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    resumedAt = Date.now();
    update({resuming: true});
  });
  setInterval(() => {
    // counted from the later of the last state and the connection, after connecting the sensors can come first
    const since = Math.max(link.state ? link.lastAt : 0, connectedAt);
    update({
      stale: !!link.state && Date.now() - link.lastAt > STALE_MS,
      resuming: link.resuming && Date.now() - resumedAt < RESUME_MS,
      overdue: !link.resuming && stateOverdue(link.connected, since),
      silent: !link.resuming && logicSilent(link.connected, since, lastSensorAt()),
      // back from the background it's tried anew
      unreachable: outOfReach(link.connected, Math.max(downAt, resumedAt)),
    });
  }, 1000);
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMowerState(): MowerLink {
  return useSyncExternalStore(
    subscribe,
    () => link,
    () => NONE,
  );
}

// what a page needs of the state: it's only drawn again when that changes, not every second. select returns
// something comparable with ===, e.g. a boolean, or a part of the state as it came
export function useMowerStateValue<T>(select: (link: MowerLink) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => select(link),
    () => select(NONE),
  );
}

// in the docking station, like isDocked (lib/status): idle there and charging, or the charge voltage there while the
// charging has paused (full)
export function useDocked(): boolean {
  const idle = useMowerStateValue((l) => l.state?.current_state === 'IDLE');
  const charging = useMowerStateValue((l) => !!l.state?.is_charging);
  const voltage = useSensorValue('om_v_charge', chargeVolts);
  return idle && (charging || voltage);
}

// not on a job: no mowing, docking, undocking or recording that a map change could break off, wherever it stands
export function useIdle(): boolean {
  return useMowerStateValue((l) => l.state?.current_state === 'IDLE');
}

// connected and the state is current: only then is what's shown real and a command goes out right away
export const isLive = (l: MowerLink) => l.connected && !l.stale;
// the same outside a page, for a command as it goes out: the age of the last state right now (the mark above is set
// once a second, late after the background), never without a state come
export function liveNow(): boolean {
  start();
  return link.connected && !!link.state && Date.now() - link.lastAt <= STALE_MS;
}
// the last state as it is now, outside a page and without following it
export function stateNow(): MowerState | null {
  start();
  return link.state;
}
// each state that comes from now on, outside a page. returns the stop
export function onState(l: (s: MowerState) => void): () => void {
  start();
  hears.add(l);
  return () => void hears.delete(l);
}
// which of undocking and docking it was at up to a moment ago, null for neither
export const onWayJustNow = (): string | null => (Date.now() - onWay.at <= STALE_MS ? onWay.state : null);
// the states in which the mower is out: paused counts too, it's standing somewhere on the lawn then. recording drives
// with gps as well
const DRIVING = new Set(['MOWING', 'PAUSED', 'DOCKING', 'UNDOCKING', 'AREA_RECORDING']);
export const isOut = (s: MowerState) => DRIVING.has(s.current_state) || aligning(s);
