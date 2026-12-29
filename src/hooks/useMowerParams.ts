'use client';

import {isObj} from '@/lib/mergeChanges';
import {onTopic} from '@/lib/mqttClient';
import {useSyncExternalStore} from 'react';
import {paramName, PARAM_FIELDS} from '@/lib/mowerParams';
import {OWN_LOGIC, PARAM, PARAM_DEFAULTS, TOPIC} from '@/lib/openmower';

export type MowerParams = Record<string, unknown>;

const EMPTY: MowerParams = {};
let params: MowerParams = EMPTY;
let started = false;
const listeners = new Set<() => void>();

function start() {
  if (started) return;
  started = true;
  onTopic(TOPIC.params, (payload) => {
    try {
      params = paramsFrom(payload.toString(), params);
    } catch {
      return;
    }
    listeners.forEach((l) => l());
  });
}

// params/json as an object of params, one that isn't keeps the ones before. MowBite OS's own names of mower_logic's
// settings by OpenMower's
export function paramsFrom(text: string, before: MowerParams): MowerParams {
  const p = JSON.parse(text);
  if (!isObj(p)) return before;
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k.startsWith(OWN_LOGIC) ? PARAM.mowerLogic(k.slice(OWN_LOGIC.length)) : k, v]));
}

// the mower's params as they are now, outside react
export function knownParams(): MowerParams {
  start();
  return params;
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ros params of the mower, keys like "/mower_logic/tool_width"
export function useMowerParams(): MowerParams {
  return useSyncExternalStore(
    subscribe,
    () => params,
    () => EMPTY,
  );
}

// a number param, or mower_logic's default when the mower's list came without it (see PARAM_DEFAULTS), MowBite OS's own
// where it has another (osDef). nothing before the list arrived, a default shown then could be wrong
// mower_logic's mow_angle_offset in rad, and whether it takes the place of each area's direction
export function angleOffsetOf(params: MowerParams): {angleOffset: number; angleAbsolute: boolean} {
  return {angleOffset: ((numParam(params, PARAM.mowAngleOffset) ?? 0) * Math.PI) / 180, angleAbsolute: params[PARAM.mowAngleOffsetIsAbsolute] === true};
}

export function numParam(params: MowerParams, key: string, os = false): number | undefined {
  const v = params[key];
  if (typeof v === 'number') return v;
  if (params === EMPTY) return undefined;
  return (os ? PARAM_FIELDS.find((f) => paramName(f.key) === key)?.osDef : undefined) ?? PARAM_DEFAULTS[key];
}

// how high the mower cuts (mm): the one set, else its blade's own
export const cutHeight = (params: MowerParams, blade: {default_mm: number} | null | undefined) => numParam(params, paramName('mow_height_mm'), true) || blade?.default_mm;

// where the antenna sits from the middle between the wheels, nothing until the list has both values
export function antennaOffset(params: MowerParams): {x: number; y: number} | undefined {
  const x = numParam(params, PARAM.antennaX);
  const y = numParam(params, PARAM.antennaY);
  return x === undefined || y === undefined ? undefined : {x, y};
}

const datums = new WeakMap<MowerParams, {lat: number; lon: number} | undefined>();

// gps datum, v2 keeps it under /ll/services/gps/, v1 under the gps driver, so match by the end of the key. the same
// object again for the same params
export function datumFromParams(params: MowerParams): {lat: number; lon: number} | undefined {
  if (datums.has(params)) return datums.get(params);
  const datum = findDatum(params);
  datums.set(params, datum);
  return datum;
}

// the datum as the mower's params have it now, outside react (a backup notes it). undefined before they came
export const knownDatum = () => (params === EMPTY ? undefined : datumFromParams(params));

function findDatum(params: MowerParams): {lat: number; lon: number} | undefined {
  let lat: number | undefined;
  let lon: number | undefined;
  for (const [k, v] of Object.entries(params)) {
    if (typeof v !== 'number') continue;
    if (k.endsWith('/datum_lat')) lat = v;
    if (k.endsWith('/datum_long') || k.endsWith('/datum_lon')) lon = v;
  }
  return lat !== undefined && lon !== undefined && (lat !== 0 || lon !== 0) ? {lat, lon} : undefined;
}
