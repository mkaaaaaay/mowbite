import {DASH_RPM, type DashKey} from '../dashboard';
import type {Settings} from '../settings';

// what the 3D view shows and the dashboard's model with it, to switch off: by their key, on the dashboard (as in
// lib/dashboard) and in the view (dashboard.hidden3d)
export const PARTS_3D = [
  {label: 'Speed', dash: 'speed', view: 'speed'},
  {label: 'GPS accuracy', dash: 'gps', view: 'gps'},
  {label: 'Blade Speed', dash: DASH_RPM, view: 'rpm'},
  {label: 'Battery', view: 'battery'},
  {label: 'Voltage', dash: 'battery', view: 'voltage'},
  {label: 'Wi-Fi', dash: 'wifi', view: 'wifi'},
  {label: 'Mobile data', view: 'cell'},
  {label: 'Tilt (bubble level)', view: 'tilt'},
  {label: 'Track', view: 'track'},
] as const satisfies readonly {label: string; dash?: DashKey | typeof DASH_RPM; view: string}[];
export type ViewKey = (typeof PARTS_3D)[number]['view'];

const OFF_AT_FIRST: readonly string[] = ['voltage', 'cell'] satisfies ViewKey[];

// what's picked for the 3D view and the model: what the view leaves out, the light of the sun, the weather, its maker's logo
export function picked3d({dashboard, weather}: Settings): {off: readonly string[]; sun: boolean; weather: boolean; logo: boolean} {
  const {hidden3d = OFF_AT_FIRST, sun3d = true, weather3d = true, logo3d = true} = dashboard ?? {};
  return {off: hidden3d, sun: sun3d, weather: !!weather && weather3d, logo: logo3d};
}
// what a value of the dashboard is called round the model, undefined for one without a name of its own there
export const nameRound = (key: string): string | undefined => PARTS_3D.find((p) => 'dash' in p && p.dash === key)?.label;
