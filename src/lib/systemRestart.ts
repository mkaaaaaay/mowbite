import {mowerStore} from './mowers';
import type {RebootTimes, RestartTimes, System, SystemId} from './osUpdate';

// The restart into another kernel or base system, or its way back (restart in their rows of update.status). The mower
// tells it right before and can't be reached then, so the app keeps it on this device for the mower looked at and counts on
// by its own clock, until the mower tells a status without one (useSystemRestart in lib/osUpdate)

// at: by the mower's clock, tells one restart from the next. heard: when it came in here, unix s
export type SystemRestart = NonNullable<System['restart']> & {id: SystemId; heard: number; times: RestartTimes};

// back any moment (soon, then late), on its way back by itself (wait), and only the battery helps (battery)
export type RestartStage = 'soon' | 'late' | 'wait' | 'battery';
export function restartStage({heard, times}: {heard: number; times: RebootTimes}, now: number): RestartStage {
  const s = now - heard;
  if (s < times.expected_s) return 'soon';
  if (s < times.guide_after_s) return 'late';
  return s < times.battery_after_s ? 'wait' : 'battery';
}

// one nobody saw the end of isn't shown for ever
const KEEP_S = 86400;
export function stillCounts(heard: number | undefined) {
  const age = Date.now() / 1000 - (heard ?? NaN);
  return age >= 0 && age < KEEP_S;
}
const kept = mowerStore<SystemRestart>('systemRestart', (v) => (v.times && stillCounts(v.heard) ? (v as SystemRestart) : null));
export const keptRestart = kept.get;

// what a status of the mower says of it. the same one told again (a page opened anew, the broker's kept message) goes
// on counting from the first time
export function tellRestart(systems: Pick<System, 'id' | 'restart' | 'times'>[], now = Date.now() / 1000) {
  const told = systems.find((s) => s.restart);
  if (told?.restart?.at === keptRestart()?.at) return;
  kept.set(told ? {...told.restart!, id: told.id, heard: now, times: told.times} : null);
}
