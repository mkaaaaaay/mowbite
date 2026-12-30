import {afterBladeStop, type BladeStop} from '@/hooks/useBladeStop';
import {explain, resetRefusedText, stopReleaseText, type MowerEvent} from './events';
import type {StopRelease} from './mowerOs';

// what the overview says to do in an emergency stop. refused: MowBite OS didn't let go when it was reset, why and what to do
export function emergencyGuide({
  live,
  refused,
  bladeStop,
  stopRelease,
}: {
  live: boolean;
  refused: MowerEvent | null;
  bladeStop: BladeStop | null;
  stopRelease: StopRelease | null | undefined;
}): {refused?: string; steps: string[]} {
  const said = refused ? resetRefusedText(refused) : undefined;
  if (!live) return {refused: said, steps: []};
  const steps = [
    refused && explain(refused),
    bladeStop && afterBladeStop(bladeStop),
    bladeStop !== 'recording' && stopRelease && stopReleaseText(stopRelease),
  ].filter((s): s is string => !!s);
  return {refused: said, steps};
}
