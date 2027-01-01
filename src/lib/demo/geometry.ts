import type {WheelSetId} from '../mower3d/models';
import type {BladeSize, Geometry} from '../mowerBody';
import {CALIBRATED_KEYS, RPC} from '../openmower';
import {demoFlags, demoOn} from './flags';
import type {ShapePart} from '../robotShape';
import {TRON_SHAPE, TRON_WHEELS} from '../tronShape';

// The sizes of a mower with MowBite OS for the click tests (robot.geometry.*), like mowbite_logic answers them, with the
// Tron's platform values. The demo is an OpenMower and keeps none, a test switches them on before the page loads
// (window.mowbiteDemoGeometry). window.mowbiteDemoCalibFixed: the platform's calibration_fixed, none without it.
// window.mowbiteDemoDiscs: its two blade discs to choose from (blade_sizes), none without it. window.mowbiteDemoWheelSets:
// its two sets of wheels (wheel_sets), none without it. window.mowbiteDemoGeometryRefused: why it takes no change

type Key = {value: number | number[][] | ShapePart[]; type?: string; unit?: string; min?: number; max?: number; settable?: boolean};
const PLATFORM: Record<string, Key> = {
  robot_width: {value: 0.47, min: 0.1, max: 1.5},
  robot_front: {value: 0.6, min: 0, max: 1.5},
  robot_rear: {value: 0.12, min: 0, max: 1.5},
  robot_outline: {value: []},
  mower_width: {value: 0.281, min: 0.05, max: 1.5},
  blade_ahead: {value: 0.23, min: -1.5, max: 1.5},
  blade_offset: {value: 0, min: -0.75, max: 0.75},
  antenna_x: {value: 0, min: -0.6, max: 0.6},
  antenna_y: {value: 0, min: -0.3, max: 0.3},
  track: {value: TRON_WHEELS.track, min: 0.15, max: 0.8},
  ticks_per_m: {value: 1000, unit: '1/m', min: 100, max: 10000},
  // (how the IMU sits against the platform's value, 5° each way)
  imu_roll: {value: 0, unit: 'rad', min: -0.087, max: 0.087},
  imu_pitch: {value: 0, unit: 'rad', min: -0.087, max: 0.087},
  wheel_radius: {value: TRON_WHEELS.wheel_radius, min: 0.02, max: 0.5, settable: false},
  wheel_width: {value: TRON_WHEELS.wheel_width, min: 0.01, max: 0.3, settable: false},
  robot_shape: {value: TRON_SHAPE, type: 'shape', settable: false},
  // made up, the Tron's file has none yet: a station the mower drives onto forwards, under its front
  dock_footprint: {value: [[0.95, 0.28], [0.3, 0.28], [0.3, -0.28], [0.95, -0.28]], settable: false},
};

const DISCS: BladeSize[] = [
  {id: 'small', value: 0.22},
  {id: 'large', value: PLATFORM.mower_width.value as number},
];

// a refusal with the OS's code and data (the demo passes them on)
const refuse = (reason: string, message: string, data: object = {}) => Object.assign(new Error(message), {code: -32602, data: {reason, message, ...data}});

// the platform's number sizes by key, what a mower without the switch drives with
export const platformSizes = (): Record<string, number> =>
  Object.fromEntries(Object.entries(PLATFORM).flatMap(([k, p]) => (typeof p.value === 'number' ? [[k, p.value]] : [])));

// methods: robot.geometry.*; values: the number sizes as they count now
// jobOpen: a mow is open, the blade's width stays then. changed: the sizes have another version
export function demoGeometry(jobOpen: () => boolean = () => false, changed: () => void = () => {}): {
  methods: Record<string, (params: unknown) => unknown>;
  values: () => Record<string, number>;
  fixed: () => string[];
  confirmed: (key: string) => boolean;
  wheelSet: () => WheelSetId | null;
} {
  let entries: Record<string, number | number[][]> = {};
  // when the user set or confirmed a key (unix s), the setup program asks for each
  const confirmed: Record<string, number> = {};
  let version = 1;
  const flagged = demoFlags().mowbiteDemoCalibFixed;
  const fixedDefault = Array.isArray(flagged) ? (flagged as string[]) : [];
  let fixed: string[] | null = null;
  const sets: WheelSetId[] = demoOn('WheelSets') ? ['old', 'new'] : [];
  let wheelSet: WheelSetId | null = null;
  const get = (): Geometry => ({
    platform: 'airseekers_tron',
    version,
    blade_sizes: demoOn('Discs') ? DISCS : [],
    wheel_sets: sets.map((id) => ({id})),
    wheel_set: wheelSet,
    calibration_fixed: {value: fixed ?? fixedDefault, default: fixedDefault, stored: fixed !== null},
    settings: Object.fromEntries(
      Object.entries(PLATFORM).map(([k, p]) => [
        k,
        {
          value: k in entries ? entries[k] : p.value,
          default: p.value,
          stored: k in entries,
          type: p.type ?? (Array.isArray(p.value) ? 'points' : 'number'),
          unit: p.unit ?? 'm',
          ...(p.min !== undefined && {min: p.min, max: p.max}),
          settable: p.settable !== false,
          ...(p.settable !== false && {confirmed: confirmed[k] ?? null}),
        },
      ]),
    ),
  });
  const methods: Record<string, (params: unknown) => unknown> = {
    [RPC.geometry]: get,
    [RPC.geometrySet]: (params) => {
      const {version: v, settings = {}, reset = [], confirm = [], calibration_fixed: fixing, wheel_set: said} = (params ?? {}) as {
        version?: number;
        settings?: Record<string, unknown>;
        reset?: string[];
        confirm?: string[];
        calibration_fixed?: unknown;
        wheel_set?: WheelSetId;
      };
      const why = demoFlags().mowbiteDemoGeometryRefused;
      if (typeof why === 'string') throw refuse(why, 'The geometry stays as it is');
      if (v !== version) throw refuse('VERSION', `The geometry is at version ${version} now, not ${v}: read it again`, {key: 'version', version});
      if (fixing !== undefined && (!Array.isArray(fixing) || fixing.some((k) => !CALIBRATED_KEYS.includes(k))))
        throw refuse('INVALID_VALUE', 'calibration_fixed names calibrated keys only', {key: 'calibration_fixed'});
      const fixedNext = reset.includes('calibration_fixed') ? null : fixing !== undefined ? CALIBRATED_KEYS.filter((k) => (fixing as string[]).includes(k)) : fixed;
      if (said !== undefined && !sets.includes(said)) throw refuse('INVALID_VALUE', 'wheel_set is none of wheel_sets', {key: 'wheel_set'});
      const wheelSetNext = reset.includes('wheel_set') ? null : (said ?? wheelSet);
      if (jobOpen() && ('mower_width' in settings || reset.includes('mower_width'))) throw refuse('JOB_OPEN', 'A mow is open', {key: 'mower_width'});
      const next = {...entries};
      for (const k of reset) if (k !== 'calibration_fixed' && k !== 'wheel_set') delete next[k];
      for (const [k, value] of Object.entries(settings)) {
        const p = PLATFORM[k];
        if (!p) throw refuse('UNKNOWN_KEY', `${k} is no key of the geometry`, {key: k});
        if (p.settable === false) throw refuse('NOT_SETTABLE', `${k} is set in the file of the platform, not here`, {key: k});
        if (Array.isArray(p.value)) {
          if (!Array.isArray(value)) throw refuse('INVALID_VALUE', 'robot_outline must be a list of [x, y] pairs', {key: k});
        } else if (typeof value !== 'number') throw refuse('INVALID_VALUE', `${k} must be a number`, {key: k});
        else if (value < p.min! || value > p.max!) throw refuse('OUT_OF_RANGE', `${k} is outside ${p.min} to ${p.max}`, {key: k, min: p.min, max: p.max});
        next[k] = value as number | number[][];
      }
      // the box has to cover the drive wheels from above (an outline isn't checked here)
      const now = (k: string) => (k in next ? next[k] : PLATFORM[k].value) as number;
      const wheels = {wheel_radius: now('wheel_radius'), wheel_width: now('wheel_width'), track: now('track')};
      const left = now('robot_width') < wheels.track + wheels.wheel_width ? 'robot_width' : ['robot_rear', 'robot_front'].find((k) => now(k) < wheels.wheel_radius);
      if (left) throw refuse('WHEELS_OUTSIDE', 'The body leaves out the drive wheels', {key: left, ...wheels});
      const asked = [...confirm, ...Object.keys(settings)].filter((k) => PLATFORM[k]?.settable !== false && PLATFORM[k] && !confirmed[k]);
      // another list counts as a change of the sizes
      const listChanged = JSON.stringify(fixedNext ?? fixedDefault) !== JSON.stringify(fixed ?? fixedDefault);
      const differs = JSON.stringify(next) !== JSON.stringify(entries) || asked.length > 0 || listChanged || wheelSetNext !== wheelSet;
      if (differs) version++;
      for (const k of asked) confirmed[k] = Math.floor(Date.now() / 1000);
      entries = next;
      fixed = fixedNext;
      wheelSet = wheelSetNext;
      if (differs) changed();
      return get();
    },
  };
  const values = () => ({...platformSizes(), ...Object.fromEntries(Object.entries(entries).flatMap(([k, v]) => (typeof v === 'number' ? [[k, v]] : [])))});
  return {methods, values, fixed: () => fixed ?? fixedDefault, confirmed: (key) => !!confirmed[key], wheelSet: () => wheelSet};
}
