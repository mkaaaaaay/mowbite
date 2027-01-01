import type {MowerMap} from '@/hooks/useMowerMap';
import {biggest} from './gardenLife';
import type {GardenThing} from './gardenLook';
import {PICTURES} from './gardenPictures';
import type {Bounds} from './mapFrame';

// dragging.areaId while a point of the line being drawn is dragged
export const PENDING = '__pending';
// dragging.areaId while a handle of the picture of the area being edited is dragged (index 0 turns it, 1 sizes it)
export const THING = '__thing';
// what's dragged, with the bounds of the map frozen so it doesn't rescale under the cursor
export type Dragging = {areaId: string; index: number; bounds: Bounds};
// a point of an area dragged: the map and its bounds as they were when it was picked up, until the garden of the map it
// was let go on is worked out
export type Held = {map: MowerMap; bounds: Bounds};

// a point of an outline or of a line being drawn, or the middle of an edge (a new point there)
export type Handle = {mid: boolean; index: number; x: number; y: number};
export type Press = {pointerId: number; clientX: number; clientY: number; pointerType: string};
// the fingers on the map, and the pan or pinch they do: how far apart they were and their middle (client px) at the last
// move
export type Pointers = Map<number, {x: number; y: number}>;
export type Gesture = {moved: boolean; pinchDist: number | null; pinchMid?: [number, number]};
// the point tapped, it gets a delete button
export type Active = {areaId: string; index: number};

// the picture of the area being edited in the garden style, with a handle to turn it (above it, a cantilever parasol's out
// past its canopy) and one to make it bigger or smaller (at its corner), a dashed frame round it
export type ThingHandles = NonNullable<ReturnType<typeof thingHandles>>;
export function thingHandles(thing: GardenThing | undefined, k: number) {
  const pic = thing ? PICTURES[thing.look] : undefined;
  if (!thing || !pic || pic.fill || !thing.places.length) return null;
  const pl = biggest(thing.places);
  const a = (pl.deg * Math.PI) / 180;
  const at = (u: number, v: number): [number, number] => [pl.cx + u * Math.cos(a) - v * Math.sin(a), pl.cy + u * Math.sin(a) + v * Math.cos(a)];
  // a parasol reaches over its area: no frame, its handles out by its canopy
  const reaches = !!pic.turn && !!pic.over;
  return {
    pl,
    reaches,
    frame: reaches ? null : [at(-pl.w / 2, -pl.h / 2), at(pl.w / 2, -pl.h / 2), at(pl.w / 2, pl.h / 2), at(-pl.w / 2, pl.h / 2)],
    turn: pic.round ? null : reaches ? at(pl.w * 1.18, 0) : at(0, -pl.h / 2 - 16 * k),
    size: reaches ? at(pl.w * 1.1, pl.w * 0.55) : at(pl.w / 2 + 7 * k, pl.h / 2 + 7 * k),
  };
}
