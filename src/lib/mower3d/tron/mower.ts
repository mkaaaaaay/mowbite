import type {Heads} from '../models';
import type {Mower3d} from '../mower';

// the Airseekers Tron with its station
export const TRON: Mower3d = {
  heads: () => import('./models.json').then((m) => m.default as unknown as Heads),
  files: {
    large: new URL('./large.bin', import.meta.url),
    small: new URL('./small.bin', import.meta.url),
    shadow: new URL('./shadow.bin', import.meta.url),
    station: new URL('./station.bin', import.meta.url),
  },
  look: 'stock',
  dock: {backs: true, rear: [[0, 0.01], [0.12, 0]], plate: [-0.04, 0.185, 0.252]},
  logo: true,
  model: 'airseekers-tron',
  height: 0.33,
  place: {
    blade: [0.234, 0, 0.1],
    battery: [0.05, 0, 0.25],
    left: [0, 0.235, 0.1125],
    right: [0, -0.235, 0.1125],
    antenna: [0.1, 0, 0.325],
    deck: [0.234, 0.125, 0.04],
    head: [0.42, 0, 0.335],
    knives: [0.234, 0.06, 0.045],
    underside: [0.1, -0.13, 0.06],
  },
  board: [0.24, 0, 0.255],
  halfTrack: 0.2,
  under: [0.21, 0.2, 0.19],
  wayFrom: [0.6, -0.1],
  halfWay: 0.135,
  battery: {from: [-0.045, -0.082, 0.146], to: [0.145, 0.082, 0.222], along: 0},
  disc: [0.092, 0.135],
  discs: {hub: 0.04, blades: 0.0905, of: ['blade', 'steel']},
  views: {
    start: {yaw: 0.62, pitch: 0.36, distance: 2, target: [0.3, 0, 0.08]},
    below: {yaw: 0.35, pitch: -0.95, distance: 1.75, target: [0.25, 0, 0.1]},
    small: {yaw: 0.52, pitch: 0.42, distance: 1.1, target: [0.25, 0, 0.15]},
  },
};
