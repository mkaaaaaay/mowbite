import {RPC} from '../openmower';
import {demoFlags, demoOn, demoTron} from './flags';
import {DEMO_SENSORS, sensor} from './garden';
import {systemSensors} from './system';

// The sensors a mower with MowBite OS has beside DEMO_SENSORS, for the parts switched on: the corrections (Ntrip), the
// cameras (Cameras), the sight of the obstacle detection (Obstacles), how busy the cpu is (Os), what a Tron has instead of
// the temperature of its blade's controller, and how hard it's shaken.
// window.mowbiteDemoSensors lays a test's own values over them by their id, null for a sensor that stopped. sensors.list and
// sensors.history as MowBite OS has them with window.mowbiteDemoExpert

const text = (id: string, name: string) => sensor(id, name, 'UNKNOWN', '', {}, 'STRING');
const INFOS = [
  sensor('accel', 'Acceleration', 'UNKNOWN', 'g'),
  sensor('accel_peak', 'Strongest Shock', 'UNKNOWN', 'g'),
  sensor('battery_temp', 'Battery Temp', 'TEMPERATURE', 'deg.C', {max: 60}),
  sensor('cpu_percent', 'CPU Usage', 'UNKNOWN', '%', {min: 0, max: 100}),
  sensor('os_correction_age', 'RTK Correction Age', 'UNKNOWN', 's', {high: 60}),
  text('os_ntrip_state', 'NTRIP'),
  text('os_obstacle_sight', 'Obstacle Sight'),
  sensor('stereo_fps', 'Stereo Camera Rate', 'UNKNOWN', '1/s'),
  text('stereo_obstacles', 'Stereo Camera Obstacles'),
  text('stereo_state', 'Stereo Camera'),
  text('vision_last', 'Camera AI Detections'),
  sensor('vision_rate', 'Camera AI Rate', 'UNKNOWN', '1/s'),
  text('vision_right_last', 'Camera AI right Detections'),
  sensor('vision_right_rate', 'Camera AI right Rate', 'UNKNOWN', '1/s'),
  text('vision_right_state', 'Camera AI right'),
  text('vision_state', 'Camera AI'),
];
const CORRECTIONS = {os_ntrip_state: 'connected', os_correction_age: '0.340000'};
const CAMERAS = {
  stereo_state: 'ready',
  stereo_fps: '0.000000',
  stereo_obstacles: 'none (4.9/s, 86 ms)',
  vision_state: 'running',
  vision_last: 'none',
  vision_rate: '1.990000',
  vision_right_state: 'running',
  vision_right_last: 'none',
  vision_right_rate: '2.000000',
};

const TRON = {battery_temp: '24.300000', accel: '1.060000', accel_peak: '1.830000'};
const NOT_ON_A_TRON = 'om_mow_esc_temp';

// sight: what the obstacle detection says, undefined without one
const all = (sight?: string): Record<string, string | null> => ({
  ...(demoOn('Ntrip') && CORRECTIONS),
  ...(demoOn('Cameras') && CAMERAS),
  ...systemSensors(),
  ...(demoTron() && TRON),
  ...(sight && {os_obstacle_sight: sight}),
  ...(demoFlags().mowbiteDemoSensors as Record<string, string | null> | undefined),
});
// all of the demo mower's
export const demoSensorInfos = (sight?: string) => [
  ...DEMO_SENSORS.filter((s) => s.sensor_id !== NOT_ON_A_TRON || !demoTron()),
  ...Object.keys(all(sight)).map((id) => INFOS.find((i) => i.sensor_id === id) ?? text(id, id)),
];
export const osSensorValues = (sight?: string) =>
  Object.fromEntries(Object.entries(all(sight)).filter((e): e is [string, string] => e[1] !== null));

type Info = ReturnType<typeof sensor>;
const STEP = 300;
// now: unix s. values: as they go out, a number as its text
export function demoSensorMethods(infos: () => Info[], values: () => Record<string, string>, now: () => number): Record<string, (params: unknown) => unknown> {
  return {
    [RPC.sensorsList]: (params) => {
      const ids = (params as {ids?: string[]} | undefined)?.ids;
      const all = values();
      return infos()
        .filter((i) => !ids || ids.includes(i.sensor_id))
        .map((i) => {
          const v = all[i.sensor_id];
          return {...i, key: i.sensor_id, value: v === undefined ? null : i.value_type === 'STRING' ? v : Number(v), stamp: v === undefined ? null : now() - 0.4};
        });
    },
    // the value it has now, going up and down a bit over the 48 h
    [RPC.sensorsHistory]: (params) => {
      const {sensor_ids, from = now() - 48 * 3600, to = now()} = (params ?? {}) as {sensor_ids?: string[]; from?: number; to?: number};
      const first = Math.floor(from / STEP) * STEP;
      const all = values();
      const sensors = infos().filter((i) => i.value_type === 'DOUBLE' && all[i.sensor_id] !== undefined && (!sensor_ids || sensor_ids.includes(i.sensor_id)));
      return {
        step: STEP,
        from: first,
        to: Math.floor(to),
        truncated: false,
        sensors: sensors.map((i) => ({
          sensor_id: i.sensor_id,
          key: i.sensor_id,
          name: i.sensor_name,
          unit: i.unit,
          points: Array.from({length: Math.floor((to - first) / STEP) + 1}, (_, n) => {
            const t = first + n * STEP;
            const v = Number(all[i.sensor_id]) * (1 + 0.1 * Math.sin(t / 5000));
            return [t, v * 0.98, v, v * 1.03];
          }),
        })),
      };
    },
  };
}
