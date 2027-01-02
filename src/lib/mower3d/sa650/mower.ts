import type {Heads} from '../models';
import type {Mower3d} from '../mower';

// the YardForce SA650. its battery lies across behind the axle, GPS is shown on its hood
export const SA650: Mower3d = {
  heads: () => import('./models.json').then((m) => m.default as unknown as Heads),
  files: {
    large: new URL('./large.bin', import.meta.url),
    small: new URL('./small.bin', import.meta.url),
    shadow: new URL('./shadow.bin', import.meta.url),
    station: new URL('./station.bin', import.meta.url),
  },
  look: 'stock',
  dock: {
    rear: [[-0.148, 0], [-0.129, 0.0077], [-0.109, 0.0115], [0, 0.0118]],
    front: [[-0.416, 0], [-0.403, 0.0086], [-0.388, 0.0118], [-0.191, 0.0118], [-0.17, 0.0057], [0, 0.0073]],
    plate: [0.191, 0.306, 0.225],
  },
  logo: true,
  model: 'yf-sa650',
  height: 0.256,
  place: {
    blade: [0.178, 0, 0.1],
    battery: [-0.055, 0, 0.1],
    left: [0, 0.19, 0.098],
    right: [0, -0.19, 0.098],
    antenna: [0.24, 0, 0.25],
    deck: [0.178, 0.125, 0.04],
    head: [0.07, 0, 0.255],
    knives: [0.178, 0.06, 0.04],
    underside: [0.12, -0.13, 0.06],
  },
  sensorAt: {om_mow_esc_temp: [0.12, 0, 0.2]},
  board: [0.12, 0, 0.17],
  addsAntenna: true,
  halfTrack: 0.1625,
  under: [0.134, 0.275, 0.19],
  wayFrom: [0.45, -0.18],
  halfWay: 0.09,
  battery: {from: [-0.071, -0.074, 0.054], to: [-0.038, 0.074, 0.094], along: 1},
  disc: [0.062, 0.09],
  views: {
    start: {yaw: 0.62, pitch: 0.36, distance: 1.75, target: [0.15, 0, 0.075]},
    below: {yaw: 0.35, pitch: -0.95, distance: 1.5, target: [0.134, 0, 0.08]},
    small: {yaw: 0.52, pitch: 0.42, distance: 1.05, target: [0.14, 0, 0.1]},
  },
};
