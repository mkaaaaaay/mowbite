'use client';

import {tr} from '@/lib/i18n';
import {manualBlade} from '@/lib/manualMowing';
import {readMower, writeMower} from '@/lib/mowers';
import {usePlatform} from '@/lib/mowerOs';
import {ACTION} from '@/lib/openmower';
import {useEffect, useSyncExternalStore} from 'react';
import {useBladeOn} from './useBlade';
import {useMowerActions} from './useMowerActions';
import {useMowerStateValue} from './useMowerState';

// An emergency stop that came with the blade of mowing by hand turning: said so on every page in place of how to reset
// it, until the mower is seen without that stop. kept by mower on this device, for a page loaded again in the stop

// which blade it was. recording: the one of recording mode, it starts again with the reset unless the mower was off
// before. manual: the one of the mower's own mode (lib/manualMowing), it stays off until it's switched on again
export type BladeStop = 'recording' | 'manual';

const KEY = 'bladeStop';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
// (true: kept by a version that knew recording mode's only)
export const keptKind = (v: unknown): BladeStop | null => (v === 'manual' ? 'manual' : v === 'recording' || v === true ? 'recording' : null);
const kept = () => keptKind(readMower<unknown>(KEY));
// the blade as last seen without an emergency stop (its off can be confirmed along with the stop)
let before: BladeStop | null = null;

// what's said then
export const afterBladeStop = (stop: BladeStop) =>
  stop === 'manual'
    ? tr(
        'Emergency stop while mowing by hand: the blade stays off, also after the reset. Release the mower, then reset the emergency stop. To go on mowing, turn the blade on again.',
      )
    : tr("Emergency stop while mowing by hand: don't reset it, turn the mower off completely first, otherwise the blade can start again.");

// recording mode's blade first: its reset is the one that can start a blade
const first = (...stops: (BladeStop | null)[]): BladeStop | null =>
  stops.includes('recording') ? 'recording' : stops.includes('manual') ? 'manual' : null;

export const keptAfter = ({
  kept,
  stopped,
  before,
  turning,
}: {
  kept: BladeStop | null;
  stopped: boolean;
  before: BladeStop | null;
  turning: BladeStop | null;
}): BladeStop | null => (stopped ? first(kept, before, turning) : null);

// the blade turning: on OpenMower until the mower confirmed it's off (hooks/useBlade), on MowBite OS by its list
export function useBladeTurning(): boolean {
  const os = usePlatform() === 'os';
  const mayTurn = useBladeOn();
  const {hasAction} = useMowerActions();
  return os ? hasAction(ACTION.recording('stop_manual_mowing')) : mayTurn;
}

// which blade turns now, the mower's own mode by what its state reports
function useTurning(): BladeStop | null {
  const recording = useBladeTurning();
  const manual = useMowerStateValue((l) => manualBlade(l.state) === true);
  return recording ? 'recording' : manual ? 'manual' : null;
}

const useStopped = () => useMowerStateValue((l) => (l.state ? !!l.state.emergency : null));

// once for the whole app (components/BladeOffWatch): keeps it while the stop lasts, forgets it once the mower is without
export function useBladeStopWatch() {
  const stopped = useStopped();
  const turning = useTurning();
  useEffect(() => {
    if (stopped === null) return;
    if (!stopped) before = turning;
    const now = keptAfter({kept: kept(), stopped, before, turning});
    if (now === kept()) return;
    writeMower(KEY, now);
    listeners.forEach((l) => l());
  }, [stopped, turning]);
}

export function useBladeStop(): BladeStop | null {
  const stopped = useStopped();
  const turning = useTurning();
  const k = useSyncExternalStore(subscribe, kept, () => null);
  return keptAfter({kept: k, stopped: !!stopped, before, turning});
}
