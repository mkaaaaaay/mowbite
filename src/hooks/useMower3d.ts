import {pickMower, type MowerKey} from '@/lib/mower3d/pick';
import {picked3d} from '@/lib/mower3d/parts';
import {modelOf, useMowerBody, usePlannerSettings} from '@/lib/mowerBody';
import {useOsPlatform, usePlatform} from '@/lib/mowerOs';
import {TRON_PLATFORM} from '@/lib/openmower';
import {settingsStore} from '@/lib/settings';
import {useSyncExternalStore} from 'react';
import {useWheelSet} from './useGeometry';

// the maker's logo is shown on it
export const useMowerLogo = () => useSyncExternalStore(settingsStore.subscribe, () => picked3d(settingsStore.snapshot()).logo, () => true);

// the mower the 3D view shows, null for one it doesn't have, undefined until it's known which one it is
export function useMower3d(): MowerKey | null | undefined {
  const os = usePlatform();
  const platform = useOsPlatform();
  const body = useMowerBody();
  const planner = usePlannerSettings();
  const tron = platform === TRON_PLATFORM;
  const wheels = useWheelSet(tron);
  const {icons} = useSyncExternalStore(settingsStore.subscribe, settingsStore.snapshot, settingsStore.serverSnapshot);
  // (its platform and the planner's sizes come before the icon, a Tron is told by its platform alone)
  if (!os || (os === 'os' && !platform) || (tron ? wheels === undefined : !body && planner === undefined)) return undefined;
  return pickMower(platform, modelOf(body ?? undefined), icons?.mower, wheels);
}
