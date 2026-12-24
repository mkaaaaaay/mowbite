// What a click test sets on window before the page loads or while it runs: MowBite OS's parts the demo has behind a
// switch (window.mowbiteDemoLights and so on) and the reason for the next refusal

type Flags = Record<string, unknown>;
export const demoFlags = (): Flags => (typeof window === 'undefined' ? {} : (window as unknown as Flags));
export type DemoPart = 'Lights' | 'Sounds' | 'Cameras' | 'Undo' | 'Geometry' | 'Updates' | 'Incidents' | 'Ntrip' | 'Host' | 'Erase' | 'DockTest' | 'Calibration' | 'Os' | 'Planner' | 'Setup' | 'Assign' | 'Obstacles' | 'Stops' | 'NoQuiet' | 'Login' | 'Talk' | 'Count' | 'Frame';
export const demoOn = (part: DemoPart) => !!demoFlags()[`mowbiteDemo${part}`];
