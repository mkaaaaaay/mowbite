import type {Look} from './camera';
import type {Vec3} from './matrix';
import type {Heads, ModelSize, WheelHeads} from './models';
import type {MowerKey} from './pick';

// What the 3D view has to know of a mower besides its model: where its values belong, how it drives and what it does to
// the lawn. All in m, from under the middle of its rear axle: ahead, to the left, up

export type PlaceName = 'blade' | 'battery' | 'left' | 'right' | 'antenna' | 'deck' | 'head' | 'knives' | 'underside';

// heights (m) of a wheel by where the mower's point is, seen from its place on the contacts: further out first
export type Rise = readonly (readonly [number, number])[];
export interface Docking {
  // it backs in
  backs?: boolean;
  // how high the drive wheels and the front ones stand on the plate
  rear: Rise;
  front?: Rise;
  // the plate on the lawn: its middle, half as long and wide
  plate: readonly [number, number, number];
}

// one of its boards: the middle of its back, how wide and how long or high it is (m). it lies with its parts up, its front down by
// that much (rad), or stands with them ahead
export interface Board {
  at: Vec3;
  size: readonly [number, number];
  tilt?: number;
  stands?: boolean;
}
// gnss: its antenna, which has the rtk board's receiver beside it
export type BoardName = 'main' | 'drive' | 'cutter' | 'rtk' | 'gnss';
export type Boards = Record<BoardName, Board> & {receiver: Vec3};

export interface Mower3d {
  // loaded only once it's shown. look: which of the models' colors
  heads: () => Promise<Heads>;
  files: {large: URL; small: URL; shadow: URL; station: URL};
  look: string;
  // it has these in place of the wheels in its files
  newWheels?: {heads: () => Promise<WheelHeads>; files: Record<ModelSize, URL>};
  // sold with more than one set of wheels: the entry whose models have them all
  wheelSets?: MowerKey;
  // how it stands in its station
  dock: Docking;
  // has its maker's logo in this look, to switch off
  logo?: boolean;
  // its sizes as delivered (lib/mowerBody)
  model: string;
  height: number;
  place: Record<PlaceName, Vec3>;
  // its boards, just a point where nobody measured them: about there
  board: Vec3 | Boards;
  // OpenMower puts a GPS antenna on it, the model has none
  addsAntenna?: boolean;
  // sensors that have a place of their own on this one only
  sensorAt?: Record<string, Vec3>;
  // the lower edge of its body where that's not down by the lawn (lib/mower3d/glow)
  edge?: Vec3;
  // the bar in the handle under it that sets off the emergency stop: its edges ahead and behind at their left end, as far
  // to the right
  grip?: {front: Vec3; rear: Vec3};
  halfTrack: number;
  // the short grass under it: the middle, half as long and wide
  under: readonly [number, number, number];
  // where the way it takes begins ahead of it and behind it, and half its width
  wayFrom: readonly [number, number];
  halfWay: number;
  // the battery inside, a box that fills along x (0) or y (1)
  battery: {from: Vec3; to: Vec3; along: 0 | 1};
  // the ring its blades blur to
  disc: readonly [number, number];
  // its blade disc where it comes in more than one size: how far out the hub reaches, which is the same on all, and from
  // where on what's made of these is a blade or its screw. small: how big across the one is that has a shape of its own
  discs?: {hub: number; blades: number; of: readonly string[]; small: number};
  // docked: in its station, where that hides the mower from the front
  views: {start: Look; below: Look; small: Look; docked?: {start: Look; small: Look}};
}

// the mower's own boards, null where nobody measured them
export const ownBoards = ({board}: Mower3d): Boards | null => ('main' in board ? board : null);
