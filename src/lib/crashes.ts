import type {MowerEvent} from './events';
import {daysBack, forgetToday, historyDays, historyOf} from './history';
import {incidentOf} from './incidents';

// The crashes behind a part's count (crashes_since_install of update.status): the mower only counts there, what happened
// is in its events. The parts it writes any for, with the reasons that count
const REASONS: Record<string, readonly string[]> = {kernel: ['KERNEL_CRASH'], os: ['OS_CRASH', 'NODE_STALLED']};
export const tellsCrashes = (component: string) => component in REASONS;

// incident: the one the mower kept about it
export interface Crash {
  event: MowerEvent;
  incident?: string;
}

// a kernel's crash was before the start that tells it
export const crashedAt = ({event}: Crash) => event.crashed_at ?? event.t;

// the last n of a part since then (unix s, null: not known), the newest first. day by day back, no further than needed
export async function crashesOf(component: string, n: number, since: number | null): Promise<Crash[]> {
  forgetToday();
  const files = await historyDays();
  const found: Crash[] = [];
  for (const day of daysBack(files, since)) {
    if (found.length >= n) break;
    const events = (await historyOf(day, files)) ?? [];
    for (const event of events)
      if (event.type === 'UNEXPECTED_RESTART' && REASONS[component].includes(event.reason as string) && event.t >= (since ?? 0))
        found.push({event, incident: incidentOf(event, events)});
  }
  return found.sort((a, b) => b.event.t - a.event.t).slice(0, n);
}
