import type {Heads} from '../models';
import type {Mower3d} from '../mower';

// the YardForce NX60, NX80 and NX100 as delivered. its battery lies across behind the axle
export const NX: Mower3d = {
  heads: () => import('./models.json').then((m) => m.default as unknown as Heads),
  files: {
    large: new URL('./large.bin', import.meta.url),
    small: new URL('./small.bin', import.meta.url),
    shadow: new URL('./shadow.bin', import.meta.url),
    station: new URL('./station.bin', import.meta.url),
  },
  look: 'stock',
  // the station of the NX and the Classic, its contacts 0.337 ahead of the axle
  dock: {
    rear: [[-0.165, 0], [-0.145, 0.008], [-0.125, 0.0116]],
    front: [[-0.422, 0], [-0.414, 0.0085], [-0.401, 0.0143], [-0.394, 0.0151], [-0.197, 0.0151], [-0.176, 0.0084], [0, 0.0182]],
    plate: [0.174, 0.306, 0.225],
  },
  logo: true,
  model: 'yf-nx-series',
  height: 0.26,
  place: {
    blade: [0.187, 0, 0.1],
    battery: [-0.06, 0, 0.1],
    left: [0, 0.185, 0.097],
    right: [0, -0.185, 0.097],
    antenna: [-0.07, 0, 0.255],
    deck: [0.187, 0.125, 0.04],
    head: [0.1, 0, 0.25],
    knives: [0.187, 0.06, 0.037],
    underside: [0.1, -0.13, 0.06],
  },
  sensorAt: {om_mow_esc_temp: [0.1, 0, 0.2]},
  grip: {front: [-0.05, 0.057, 0.036], rear: [-0.063, 0.057, 0.034]},
  board: [0.1, 0, 0.17],
  addsAntenna: true,
  halfTrack: 0.1625,
  under: [0.135, 0.27, 0.18],
  wayFrom: [0.43, -0.157],
  halfWay: 0.11,
  battery: {from: [-0.093, -0.09, 0.065], to: [-0.027, 0.09, 0.111], along: 1},
  disc: [0.062, 0.09],
  views: {
    start: {yaw: 0.62, pitch: 0.36, distance: 1.7, target: [0.16, 0, 0.07]},
    below: {yaw: 0.35, pitch: -0.95, distance: 1.45, target: [0.135, 0, 0.08]},
    small: {yaw: 0.52, pitch: 0.42, distance: 1.02, target: [0.14, 0, 0.095]},
  },
};
// the same all in black, with the antenna on its lid and a skull on the front
export const PUNISHER: Mower3d = {...NX, look: 'punisher', logo: false, addsAntenna: false, place: {...NX.place, antenna: [-0.07, 0, 0.3]}};
