import {mowerKey, readStored, writeStored} from './mowers';
import type {Kernel, KernelTimes} from './osUpdate';

// The restart of a kernel update or its way back (kernel.restart of update.status, api 115). The mower tells it right
// before and can't be reached then, so the app keeps it on this device for the mower looked at and counts on by its own
// clock, until the mower tells a status without one (useKernelRestart in lib/osUpdate)

// at: by the mower's clock, tells one restart from the next. heard: when it came in here, unix s
export type KernelRestart = NonNullable<Kernel['restart']> & {heard: number; times: KernelTimes};

// back any moment (soon, then late), on its way back by itself (wait), and only the battery helps (battery)
export type RestartStage = 'soon' | 'late' | 'wait' | 'battery';
export function restartStage({heard, times}: KernelRestart, now: number): RestartStage {
  const s = now - heard;
  if (s < times.expected_s) return 'soon';
  if (s < times.guide_after_s) return 'late';
  return s < times.battery_after_s ? 'wait' : 'battery';
}

const KEY = 'kernelRestart';
// one nobody saw the end of isn't shown for ever
const KEEP_S = 86400;
let kept: {key: string; restart: KernelRestart | null} | null = null;

export function keptRestart(): KernelRestart | null {
  const key = mowerKey(KEY);
  if (kept?.key !== key) {
    const v = readStored<KernelRestart>(key);
    const age = Date.now() / 1000 - (v?.heard ?? NaN);
    kept = {key, restart: v?.times && age >= 0 && age < KEEP_S ? v : null};
  }
  return kept.restart;
}

// what a status of the mower says of it. the same one told again (a page opened anew, the broker's kept message) goes
// on counting from the first time
export function tellRestart(kernel: Kernel | null | undefined, now = Date.now() / 1000) {
  const told = kernel?.restart ?? null;
  if (told?.at === keptRestart()?.at) return;
  const restart = told && {...told, heard: now, times: kernel!.times};
  const key = mowerKey(KEY);
  writeStored(key, restart);
  kept = {key, restart};
}
