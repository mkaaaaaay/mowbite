import type {Heads} from '../models';
import type {Mower3d} from '../mower';

// the YardForce Classic 500B. its battery lies across behind the axle
export const CLASSIC: Mower3d = {
  heads: () => import('./models.json').then((m) => m.default as unknown as Heads),
  files: {
    large: new URL('./large.bin', import.meta.url),
    small: new URL('./small.bin', import.meta.url),
    shadow: new URL('./shadow.bin', import.meta.url),
    station: new URL('../nx/station.bin', import.meta.url),
  },
  look: 'stock',
  dock: {
    rear: [[-0.122, 0], [-0.103, 0.0077], [-0.084, 0.0114], [0, 0.0118]],
    front: [[-0.4, 0], [-0.386, 0.0086], [-0.371, 0.0118], [-0.174, 0.0118], [-0.153, 0.0057], [0, 0.0072]],
    plate: [0.217, 0.306, 0.225],
  },
  logo: true,
  model: 'yf-classic500',
  height: 0.246,
  place: {
    blade: [0.18, 0, 0.1],
    battery: [-0.05, 0, 0.1],
    left: [0, 0.18, 0.0975],
    right: [0, -0.18, 0.0975],
    antenna: [0.3, 0, 0.205],
    deck: [0.18, 0.125, 0.04],
    head: [0.12, 0, 0.24],
    knives: [0.18, 0.06, 0.04],
    underside: [0.12, -0.13, 0.06],
  },
  sensorAt: {om_mow_esc_temp: [0.12, 0, 0.2]},
  board: [0.12, 0, 0.17],
  addsAntenna: true,
  halfTrack: 0.157,
  under: [0.184, 0.275, 0.19],
  wayFrom: [0.49, -0.157],
  halfWay: 0.09,
  battery: {from: [-0.083, -0.08, 0.075], to: [-0.017, 0.08, 0.121], along: 1},
  disc: [0.062, 0.09],
  views: {
    start: {yaw: 0.62, pitch: 0.36, distance: 1.75, target: [0.19, 0, 0.07]},
    below: {yaw: 0.35, pitch: -0.95, distance: 1.5, target: [0.184, 0, 0.08]},
    small: {yaw: 0.52, pitch: 0.42, distance: 1.05, target: [0.18, 0, 0.09]},
  },
};
