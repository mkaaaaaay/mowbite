import type {DockingStation, MapArea, MowerMap, Point} from '@/hooks/useMowerMap';
import {isPoint, outlineAt} from './geometry';
import {isObj} from './mergeChanges';

// MowBite OS from api 121: a part of the map it can't tell the frame of.
// points (a dock: position and heading): where it would lie converted
export interface FrameOpen {
  points?: Point[];
  position?: Point;
  heading?: number;
}
// driven: recorded under MowBite OS, it moves; drawn: also from OpenMower, it stays
export type FrameAnswer = 'driven' | 'drawn';

export interface OpenPart {
  id: string;
  dock: boolean;
  name?: string;
  frame: FrameOpen;
}

// a map in another frame than the mower's: from before an update to MowBite OS with api 121 turned it, or a backup of a
// newer one after going back
export const otherFrame = (map: MowerMap | null, mower: MowerMap | null) => !!map && !!mower && map.frame !== mower.frame;
// a map a mower that gives its frame turns down (MAP_FRAME), an empty one needs none
export const frameRefused = (map: MowerMap, mower: MowerMap | null) =>
  mower?.frame !== undefined && otherFrame(map, mower) && map.areas.length + map.docking_stations.length > 0;

export const frameOpen = (p: MapArea | DockingStation | null | undefined): FrameOpen | null =>
  isObj(p?.frame_open) ? p.frame_open : null;

// what still waits for an answer, areas in the map's order, then the docks
export function openParts(map: MowerMap | null): OpenPart[] {
  if (!map) return [];
  const part = (p: MapArea | DockingStation, dock: boolean, name?: string): OpenPart[] => {
    const frame = frameOpen(p);
    return frame ? [{id: p.id, dock, name, frame}] : [];
  };
  return [...map.areas.flatMap((a) => part(a, false, a.properties.name)), ...map.docking_stations.flatMap((d) => part(d, true))];
}

// half the side of the square that stands for a dock on the map, m
const DOCK_HALF_M = 0.3;

// where the part would lie converted: an area's outline, a square turned like it for a dock. null when the mower didn't
// send a usable one
export function convertedOutline(frame: FrameOpen): Point[] | null {
  const {position: at, heading} = frame;
  if (at) {
    const h = DOCK_HALF_M;
    return isPoint(at) && Number.isFinite(heading) ? outlineAt([[h, h], [-h, h], [-h, -h], [h, -h]], at.x, at.y, heading!) : null;
  }
  const points = Array.isArray(frame.points) ? frame.points.filter(isPoint) : [];
  return points.length >= 3 ? points : null;
}
