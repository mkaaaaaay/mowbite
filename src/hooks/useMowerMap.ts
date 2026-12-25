'use client';

import {otherFrame, type FrameAnswer, type FrameOpen} from '@/lib/frameOpen';
import {isObj} from '@/lib/mergeChanges';
import {topicStore} from '@/lib/mqttClient';
import {isMowbiteOs, knownSystemInfo} from '@/lib/mowerOs';
import {callRpc, mapChanged, RpcError} from '@/lib/rpc';
import {sha256Hex} from '@/lib/sha256';
import {useSyncExternalStore} from 'react';
import {MAP_CHECK_API, RPC, TOPIC} from '@/lib/openmower';
import {closedRings, openRings} from '@/lib/rings';
import {sameContent} from '@/lib/sameMap';

export interface Point {
  x: number;
  y: number;
}

export interface MapArea {
  id: string;
  properties: {
    name?: string;
    type?: string;
    active?: boolean;
    // drivable but left out when mowing, needs an openmower that knows it (older ones drop it when saving)
    // false: drivable but not mowed, like a navigation area
    mowable?: boolean;
    // with mowable false: the mowing areas it lies in plan around it instead of across, needs an openmower that knows it
    mow_around?: boolean;
    // per area overrides, missing = the mower's global setting
    outline_count?: number;
    outline_overlap_count?: number;
    outline_offset?: number;
    // mm, MowBite OS (map.area_properties lists it): the cutting height for this area while the blade cuts in it
    mow_height_mm?: number;
    angle?: number; // rad
    // rad, the final angle (offset and increment included) stays within, bouncing back at the ends. needs an
    // openmower that knows it
    angle_min?: number;
    angle_max?: number;
    // MowBite Planner settings for this area only (pattern, turns...), on top of the ones for all areas. Only the
    // MowBite Planner reads it, and only a mower_map that keeps properties it doesn't know saves it
    planner?: Record<string, unknown>;
    // m, how far the mower's body keeps off this obstacle, a mowing area not mowed or an inactive one (MowBite Planner),
    // in place of its obstacle_margin. Saved only by a mower_map that keeps properties it doesn't know
    margin?: number;
    // decoration only: a picture standing by itself on the map (a pin), its outline a small square round where it
    // stands (app/map/editing pinSquare). Saved only by a mower_map that keeps properties it doesn't know
    pin?: boolean;
    // the ring was drawn or reshaped by hand, a hard edge. missing: recorded by driving, the path of the mower's middle
    // (map contract, the MowBite Planner reads it). never false
    drawn?: boolean;
    // what a drawn ring of a mowing or navigation area is to the MowBite Planner (map contract, only with drawn): "hard",
    // nothing of the mower past it, or "centre", the path of its middle. anything else counts as hard, missing as what
    // the planner's drawn_edge_default says (app/map/editing drawnEdge)
    drawn_edge?: string;
    // the body that recorded the ring by driving (map contract, MowBite OS writes it), gone once it's reshaped by hand
    recorded_body?: Record<string, unknown>;
  };
  outline: Point[];
  // MowBite OS from api 121: not settled yet how it came about (lib/frameOpen)
  frame_open?: FrameOpen;
}

export interface DockingStation {
  id: string;
  position: Point;
  heading: number;
  frame_open?: FrameOpen;
}

export interface MowerMap {
  areas: MapArea[];
  docking_stations: DockingStation[];
  // MowBite OS from api 121, only ever passed on: a map without it or with another one is turned down
  frame?: string;
}

// kept for the whole run. map/json is retained, it comes again with every reconnect (a phone back from standby): the
// same map stays the same object then, plans and everything else worked out from it stay as they are
let lastPayload: string | null = null;
const store = topicStore<MowerMap | null>(TOPIC.map, null, (payload, prev) => {
  const text = payload.toString();
  if (text === lastPayload && prev) return prev;
  const map = openRings(mapFromMower(JSON.parse(text)));
  lastPayload = text;
  return map;
});

// map/json in the shape the app relies on: what's missing empty, an area, a point or a dock that isn't an object left
// out. throws for one that isn't a map at all, the one before stays then
export function mapFromMower(m: unknown): MowerMap {
  if (!isObj(m)) throw new Error('not a map');
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
  return {
    ...m,
    areas: list(m.areas).map((a) => ({...a, properties: isObj(a.properties) ? a.properties : {}, outline: list(a.outline)}) as unknown as MapArea),
    docking_stations: list(m.docking_stations).filter((d) => isObj(d.position)) as unknown as DockingStation[],
  };
}

export function useMowerMap(): MowerMap | null {
  return useSyncExternalStore(store.subscribe, store.get, store.initial);
}

// f once the mower's map has the content of map, at once when it has it already. outside react, so also while the page
// asking is hidden behind another one (its effects stop there). before: the mower's map before it got this one, see
// sameContent. what it returns calls it off
export function whenMowerHas(map: MowerMap, f: () => void, before?: MowerMap | null): () => void {
  const has = () => {
    const now = store.get();
    return !!now && sameContent(now, map, before);
  };
  if (has()) {
    f();
    return () => {};
  }
  const off = store.subscribe(() => {
    if (!has()) return;
    off();
    f();
  });
  return off;
}

const shaOf = (text: string) => sha256Hex(new TextEncoder().encode(text));
// of the map/json text last read, null before the first one
export const mowerMapSha = async () => (lastPayload === null ? null : shaOf(lastPayload));

// says how an area or a dock came about; once more when another map came meanwhile, the answer stays true
export async function confirmFrame(id: string, as: FrameAnswer): Promise<void> {
  const send = async (read: string) => callRpc(RPC.mapFrameConfirm, {id, as, expected_sha256: await shaOf(read)});
  const read = lastPayload;
  if (read === null) throw new Error('no map yet');
  try {
    await send(read);
  } catch (e) {
    if (!mapChanged(e) || lastPayload === null || lastPayload === read) throw e;
    await send(lastPayload);
  }
}

// map.replace takes the same shape as map/json, outlines closed like the mower records them. it can take the mower a
// while (its planner plans the areas again after a change), so it's waited for a minute. MowBite OS also gets the SHA-256
// of the map last read and turns the map down (-32001) when another one came meanwhile. edits: made on the mower's own
// map, they only go back to one in the same frame
export async function saveMap(map: MowerMap, {edits = false} = {}): Promise<unknown> {
  const info = knownSystemInfo();
  const now = store.get();
  // MowBite OS before api 121 doesn't look at the frame and would take the areas shifted. OpenMower's has always been
  // the one of api 121, an empty map needs none
  const empty = !map.areas.length && !map.docking_stations.length;
  if (!empty && otherFrame(map, now) && (edits || now?.frame !== undefined || isMowbiteOs(info)))
    throw new RpcError(RPC.replaceMap, -32000, 'map in another frame', {event: 'MAP_REFUSED', reason: 'MAP_FRAME'});
  const read = lastPayload;
  const check = read !== null && isMowbiteOs(info) && (info!.api ?? 0) >= MAP_CHECK_API;
  const params = check ? [closedRings(map), {expected_sha256: await shaOf(read)}] : [closedRings(map)];
  try {
    return await callRpc(RPC.replaceMap, params, 60_000);
  } catch (e) {
    if (!(check && mapChanged(e) && (await mowerHasSoon(map)))) throw e;
    // sent again after the connection dropped, the first one stored it already
    return 'stored';
  }
}

// a backup MowBite OS keeps put back by itself (lib/osBackups), the map there is goes into the backups first. map: what's in it
export async function restoreKept(id: string, map: MowerMap): Promise<void> {
  const expected_sha256 = await mowerMapSha();
  if (expected_sha256 === null) throw new Error('no map yet');
  try {
    await callRpc(RPC.mapBackupRestore, {id, expected_sha256}, 60_000);
  } catch (e) {
    if (!(mapChanged(e) && (await mowerHasSoon(map)))) throw e;
  }
}

// the mower's map comes again after a reconnect, the answer to a call can be there first
const SAME_MAP_WAIT_MS = 5000;
function mowerHasSoon(map: MowerMap): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve(false);
    }, SAME_MAP_WAIT_MS);
    const off = whenMowerHas(map, () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}
