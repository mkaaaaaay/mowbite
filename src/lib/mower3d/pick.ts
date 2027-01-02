import {TRON_PLATFORM} from '../openmower';
import type {WheelSetId} from './models';

// Which mower the 3D view shows. Here without the mowers themselves (./mowers), the dashboard asks before it loads them

// tron2: with its new wheels
export type MowerKey = 'tron' | 'tron2' | 'nx' | 'punisher' | 'classic' | 'sa650' | 'tango' | 'mowit' | 'mowit2';

const NX_SIZES = ['yf-nx-series', 'yf-nx'];
const TANGO_SIZES = ['jd-tango-e5-series', 'jd-tango-e5'];
// models: whose sizes it has (lib/mowerBody), icon: the one on the map that looks like it. of several with the same sizes
// the first is the one as delivered
const PICKS: {key: MowerKey; models: string[]; icon: string}[] = [
  {key: 'tron', models: ['airseekers-tron'], icon: 'tron'},
  {key: 'nx', models: NX_SIZES, icon: 'nx100'},
  {key: 'punisher', models: NX_SIZES, icon: 'punisher'},
  {key: 'classic', models: ['yf-classic500'], icon: 'yf500'},
  {key: 'sa650', models: ['yf-sa650'], icon: 'sa650'},
  {key: 'tango', models: TANGO_SIZES, icon: 'jd-tango'},
  {key: 'mowit', models: TANGO_SIZES, icon: 'sabo-mowit'},
  {key: 'mowit2', models: TANGO_SIZES, icon: 'sabo-mowit-2'},
];

// the map's icon that looks like a mower MowBite OS runs as (setup.platforms). the NX60i has none of its own, the NX100's
// stands in
export const PLATFORM_ICONS: Record<string, string | undefined> = {[TRON_PLATFORM]: 'tron', yardforce_nx60i: 'nx100'};
// which one that is, null for one that's not in 3D
export const mowerOfPlatform = (platform: string) => pickMower(null, null, PLATFORM_ICONS[platform]);

// the mowers a MowBite OS for the NX60i's board can be set to (its step model), all of them the same body
const PROFILE_ICONS: Record<string, string | undefined> = {nx60i: 'nx100', nx80i: 'nx100', nx100i: 'nx100'};
export const mowerOfProfile = (profile: string) => pickMower(null, null, PROFILE_ICONS[profile]);
// which one has a model's sizes, the one that's shown now where that fits. null for one that's not in 3D
export const mowerOfModel = (model: string, now: MowerKey | null | undefined, icon: string | undefined) =>
  now && PICKS.some((p) => p.key === (now === 'tron2' ? 'tron' : now) && p.models.includes(model)) ? now : pickMower(null, model, icon);

// a Tron by its platform, else the mower whose sizes are set, in the look of the map's icon. the icon alone only while the
// sizes are nobody's. null: there's none in 3D. wheels: those the user said are on a Tron
export function pickMower(platform: string | null, model: string | null, icon: string | undefined, wheels: WheelSetId | null = null): MowerKey | null {
  if (platform === TRON_PLATFORM) return wheels === 'new' ? 'tron2' : 'tron';
  const same = PICKS.filter((p) => !model || p.models.includes(model));
  return (same.find((p) => p.icon === icon) ?? (model ? same[0] : undefined))?.key ?? null;
}
