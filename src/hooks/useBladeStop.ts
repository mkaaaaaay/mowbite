'use client';

import {tr} from '@/lib/i18n';
import {readMower, writeMower} from '@/lib/mowers';
import {usePlatform} from '@/lib/mowerOs';
import {ACTION} from '@/lib/openmower';
import {useEffect, useSyncExternalStore} from 'react';
import {useBladeOn} from './useBlade';
import {useMowerActions} from './useMowerActions';
import {useMowerStateValue} from './useMowerState';

// An emergency stop that came with the blade of mowing by hand turning: said so on every page in place of how to reset
// it, until the mower is seen without that stop. kept by mower on this device, for a page loaded again in the stop

const KEY = 'bladeStop';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const kept = () => readMower<boolean>(KEY) === true;
// the blade as last seen without an emergency stop (its off can be confirmed along with the stop)
let before = false;

// what's said then
export const afterBladeStop = () =>
  tr("After every emergency stop: don't reset it, switch the mower off completely first, otherwise the blade can start again.");

export const keptAfter = ({kept, stopped, before, turning}: {kept: boolean; stopped: boolean; before: boolean; turning: boolean}) =>
  stopped && (kept || before || turning);

// the blade turning: on OpenMower until the mower confirmed it's off (hooks/useBlade), on MowBite OS by its list
export function useBladeTurning(): boolean {
  const os = usePlatform() === 'os';
  const mayTurn = useBladeOn();
  const {hasAction} = useMowerActions();
  return os ? hasAction(ACTION.recording('stop_manual_mowing')) : mayTurn;
}

const useStopped = () => useMowerStateValue((l) => (l.state ? !!l.state.emergency : null));

// once for the whole app (components/BladeOffWatch): keeps it while the stop lasts, forgets it once the mower is without
export function useBladeStopWatch() {
  const stopped = useStopped();
  const turning = useBladeTurning();
  useEffect(() => {
    if (stopped === null) return;
    if (!stopped) before = turning;
    const now = keptAfter({kept: kept(), stopped, before, turning});
    if (now === kept()) return;
    writeMower(KEY, now || null);
    listeners.forEach((l) => l());
  }, [stopped, turning]);
}

export function useBladeStop(): boolean {
  const stopped = useStopped();
  const turning = useBladeTurning();
  const k = useSyncExternalStore(subscribe, kept, () => false);
  return keptAfter({kept: k, stopped: !!stopped, before, turning});
}
