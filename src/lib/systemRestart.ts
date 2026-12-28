import {mowerKey, readStored, writeStored} from './mowers';
import type {RestartTimes, System, SystemId} from './osUpdate';

// The restart into another kernel or base system, or its way back (restart in their rows of update.status). The mower
// tells it right before and can't be reached then, so the app keeps it on this device for the mower looked at and counts on
// by its own clock, until the mower tells a status without one (useSystemRestart in lib/osUpdate)

// at: by the mower's clock, tells one restart from the next. heard: when it came in here, unix s
export type SystemRestart = NonNullable<System['restart']> & {id: SystemId; heard: number; times: RestartTimes};

// back any moment (soon, then late), on its way back by itself (wait), and only the battery helps (battery)
export type RestartStage = 'soon' | 'late' | 'wait' | 'battery';
export function restartStage({heard, times}: SystemRestart, now: number): RestartStage {
  const s = now - heard;
  if (s < times.expected_s) return 'soon';
  if (s < times.guide_after_s) return 'late';
  return s < times.battery_after_s ? 'wait' : 'battery';
}

const KEY = 'systemRestart';
// one nobody saw the end of isn't shown for ever
const KEEP_S = 86400;
let kept: {key: string; restart: SystemRestart | null} | null = null;

export function keptRestart(): SystemRestart | null {
  const key = mowerKey(KEY);
  if (kept?.key !== key) {
    const v = readStored<SystemRestart>(key);
    const age = Date.now() / 1000 - (v?.heard ?? NaN);
    kept = {key, restart: v?.times && age >= 0 && age < KEEP_S ? v : null};
  }
  return kept.restart;
}

// what a status of the mower says of it. the same one told again (a page opened anew, the broker's kept message) goes
// on counting from the first time
export function tellRestart(systems: Pick<System, 'id' | 'restart' | 'times'>[], now = Date.now() / 1000) {
  const told = systems.find((s) => s.restart);
  if (told?.restart?.at === keptRestart()?.at) return;
  const restart = told ? {...told.restart!, id: told.id, heard: now, times: told.times} : null;
  const key = mowerKey(KEY);
  writeStored(key, restart);
  kept = {key, restart};
}
