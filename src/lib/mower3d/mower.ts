import type {Look} from './camera';
import type {Vec3} from './matrix';
import type {Heads} from './models';

// What the 3D view has to know of a mower besides its model: where its values belong, how it drives and what it does to
// the lawn. All in m, from under the middle of its rear axle: ahead, to the left, up

export type PlaceName = 'blade' | 'battery' | 'left' | 'right' | 'antenna' | 'deck' | 'head' | 'knives' | 'underside';

export interface Mower3d {
  // loaded only once it's shown. look: which of the models' colors
  heads: () => Promise<Heads>;
  files: {large: URL; small: URL; shadow: URL; station?: URL};
  look: string;
  // has its maker's logo in this look, to switch off
  logo?: boolean;
  // its sizes as delivered (lib/mowerBody)
  model: string;
  height: number;
  place: Record<PlaceName, Vec3>;
  // sensors that have a place of their own on this one only
  sensorAt?: Record<string, Vec3>;
  // the lower edge of its body where that's not down by the lawn (lib/mower3d/glow)
  edge?: Vec3;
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
  views: {start: Look; below: Look; small: Look};
}
