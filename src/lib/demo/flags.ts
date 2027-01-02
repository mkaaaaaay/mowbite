import {TRON_PLATFORM} from '../openmower';

// What a click test sets on window before the page loads or while it runs: MowBite OS's parts the demo has behind a
// switch (window.mowbiteDemoLights and so on) and the reason for the next refusal

type Flags = Record<string, unknown>;
export const demoFlags = (): Flags => (typeof window === 'undefined' ? {} : (window as unknown as Flags));
export type DemoPart = 'Lights' | 'Live' | 'Sounds' | 'Cameras' | 'Undo' | 'Geometry' | 'Updates' | 'OwnPlanner' | 'Incidents' | 'Ntrip' | 'Host' | 'Erase' | 'DockTest' | 'Calibration' | 'Trial' | 'Os' | 'Planner' | 'PlannerFull' | 'Layout' | 'Setup' | 'Assign' | 'Imu' | 'Inputs' | 'Obstacles' | 'Stops' | 'NoQuiet' | 'Login' | 'Talk' | 'Count' | 'Frame' | 'Backups' | 'Expert' | 'BoardFirmware' | 'ModelNews' | 'Discs' | 'WheelSets' | 'SizeSteps' | 'UpdateStep' | 'ProfileSteps';
export const demoOn = (part: DemoPart) => !!demoFlags()[`mowbiteDemo${part}`];
// (window.mowbiteDemoPlatform)
export const demoTron = () => demoFlags().mowbiteDemoPlatform === TRON_PLATFORM;
// the demo mower's id with its login set, here for lib/mqttClient, which loads the demo itself only when it's picked
export const DEMO_MOWER_ID = 'demoLoginMowerId000001';
