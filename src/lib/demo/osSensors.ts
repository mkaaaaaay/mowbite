import {demoFlags, demoOn} from './flags';
import {sensor} from './garden';

// The sensors a mower with MowBite OS has beside DEMO_SENSORS, for the parts switched on: the corrections (Ntrip), the
// cameras (Cameras) and the sight of the obstacle detection (Obstacles). window.mowbiteDemoSensors lays a test's own
// values over them by their id, null for a sensor that stopped

const text = (id: string, name: string) => sensor(id, name, 'UNKNOWN', '', {}, 'STRING');
const INFOS = [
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

// sight: what the obstacle detection says, undefined without one
const all = (sight?: string): Record<string, string | null> => ({
  ...(demoOn('Ntrip') && CORRECTIONS),
  ...(demoOn('Cameras') && CAMERAS),
  ...(sight && {os_obstacle_sight: sight}),
  ...(demoFlags().mowbiteDemoSensors as Record<string, string | null> | undefined),
});
export const osSensorInfos = (sight?: string) => Object.keys(all(sight)).map((id) => INFOS.find((i) => i.sensor_id === id) ?? text(id, id));
export const osSensorValues = (sight?: string) =>
  Object.fromEntries(Object.entries(all(sight)).filter((e): e is [string, string] => e[1] !== null));
