import type {Heads} from '../models';
import type {Mower3d} from '../mower';

// the John Deere Tango E5, also sold as the SABO MOWiT 500F. it has no antenna, GPS is shown at the front of its hood
export const TANGO: Mower3d = {
  heads: () => import('./models.json').then((m) => m.default as unknown as Heads),
  files: {
    large: new URL('./large.bin', import.meta.url),
    small: new URL('./small.bin', import.meta.url),
    shadow: new URL('./shadow.bin', import.meta.url),
    station: new URL('./station.bin', import.meta.url),
  },
  look: 'deere',
  dock: {
    rear: [[-0.218, 0], [-0.208, 0.0019], [-0.134, 0.0067], [-0.102, 0.0082]],
    front: [[-0.621, 0], [-0.611, 0.0016], [-0.515, 0.0072], [-0.375, 0.0072], [-0.317, 0.0062]],
    plate: [0.253, 0.446, 0.309],
  },
  logo: true,
  model: 'jd-tango-e5-series',
  height: 0.361,
  place: {
    blade: [0.216, 0, 0.14],
    battery: [0, 0, 0.13],
    left: [0, 0.255, 0.11],
    right: [0, -0.255, 0.11],
    antenna: [0.3, 0, 0.307],
    deck: [0.216, 0.17, 0.07],
    head: [0.067, 0, 0.358],
    knives: [0.216, 0.1, 0.075],
    underside: [0.03, -0.12, 0.08],
  },
  sensorAt: {om_mow_esc_temp: [0.1, 0, 0.25]},
  edge: [0.125, 0.17, 0.215],
  board: [0.1, 0, 0.22],
  halfTrack: 0.23,
  under: [0.185, 0.36, 0.24],
  wayFrom: [0.57, -0.205],
  halfWay: 0.152,
  battery: {from: [-0.045, -0.085, 0.1], to: [0.045, 0.085, 0.16], along: 1},
  disc: [0.03, 0.152],
  views: {
    start: {yaw: 0.62, pitch: 0.36, distance: 2.2, target: [0.2, 0, 0.09]},
    below: {yaw: 0.35, pitch: -0.95, distance: 1.9, target: [0.19, 0, 0.1]},
    small: {yaw: 0.52, pitch: 0.42, distance: 1.25, target: [0.19, 0, 0.14]},
    docked: {
      start: {yaw: 2.622, pitch: 0.36, distance: 2.2, target: [0.1, 0, 0.1]},
      small: {yaw: 2.622, pitch: 0.42, distance: 1.25, target: [0.1, 0, 0.14]},
    },
  },
};
export const MOWIT: Mower3d = {...TANGO, look: 'red'};
// the Series II
export const MOWIT2: Mower3d = {...TANGO, look: 'anthracite'};
