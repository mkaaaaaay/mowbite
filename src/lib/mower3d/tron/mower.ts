import type {Heads, WheelHeads} from '../models';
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
    battery: [0.003, 0, 0.185],
    left: [0, 0.235, 0.1125],
    right: [0, -0.235, 0.1125],
    antenna: [0.07, 0, 0.325],
    deck: [0.234, 0.125, 0.04],
    head: [0.42, 0, 0.335],
    knives: [0.234, 0.06, 0.045],
    underside: [0.1, -0.13, 0.06],
  },
  // by photos of it: behind the camera, ahead of the battery, ahead of the blade's motor, under the lid behind STOP
  board: {
    main: {at: [0.435, 0, 0.224], size: [0.105, 0.137], stands: true},
    drive: {at: [0.06, 0, 0.135], size: [0.176, 0.092], stands: true},
    cutter: {at: [0.338, 0, 0.126], size: [0.126, 0.082]},
    rtk: {at: [0.192, 0, 0.303], size: [0.093, 0.066], tilt: 0.134},
    gnss: {at: [0.07, 0, 0.318], size: [0.132, 0.132], tilt: 0.1},
    receiver: [0.176, -0.039, 0.309],
  },
  halfTrack: 0.2,
  under: [0.21, 0.2, 0.19],
  wayFrom: [0.6, -0.1],
  halfWay: 0.135,
  battery: {from: [-0.045, -0.086, 0.09], to: [0.051, 0.086, 0.181], along: 1},
  disc: [0.092, 0.135],
  wheelSets: 'tron2',
  discs: {hub: 0.04, blades: 0.0905, of: ['blade', 'steel'], small: 0.22},
  views: {
    start: {yaw: 0.62, pitch: 0.36, distance: 2, target: [0.3, 0, 0.08]},
    below: {yaw: 0.35, pitch: -0.95, distance: 1.75, target: [0.25, 0, 0.1]},
    small: {yaw: 0.52, pitch: 0.42, distance: 1.1, target: [0.25, 0, 0.15]},
  },
};

// the same with the wheels with more rollers and hooks, which are as big
export const TRON_NEW: Mower3d = {
  ...TRON,
  newWheels: {
    heads: () => import('./wheels.json').then((m) => m.default as WheelHeads),
    files: {large: new URL('./wheels-large.bin', import.meta.url), small: new URL('./wheels-small.bin', import.meta.url)},
  },
};
