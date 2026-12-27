import {afterBladeStop, type BladeStop} from '@/hooks/useBladeStop';
import {explain, resetRefusedText, stopReleaseText, type MowerEvent} from './events';
import {tr} from './i18n';
import type {StopRelease} from './mowerOs';

// what the overview says to do in an emergency stop. refused: MowBite OS didn't let go when it was reset, why and what to
// do instead of the usual words. careful: the job going on with the reset
export function emergencyGuide({
  live,
  refused,
  bladeStop,
  os,
  current,
  stopRelease,
}: {
  live: boolean;
  refused: MowerEvent | null;
  bladeStop: BladeStop | null;
  os: boolean;
  current: string | undefined;
  stopRelease: StopRelease | null | undefined;
}): {refused?: string; steps: string[]; careful?: string} {
  const said = refused ? resetRefusedText(refused) : undefined;
  if (!live) return {refused: said, steps: []};
  const steps = [
    refused && explain(refused),
    bladeStop ? afterBladeStop(bladeStop) : !refused && tr('Free the mower, then reset the emergency stop so it can drive again.'),
    bladeStop !== 'recording' && stopRelease && stopReleaseText(stopRelease),
  ].filter((s): s is string => !!s);
  // OpenMower takes the job up again with the reset, blade and all, unless it was paused by hand before (it tells a job
  // in an emergency stop as paused)
  const mowsOn = !os && !bladeStop && !refused && (current === 'MOWING' || current === 'PAUSED');
  return {refused: said, steps, careful: mowsOn ? tr('Careful: once reset, it may mow on by itself straight away, with the blade running.') : undefined};
}
