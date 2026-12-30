import {demoFlags} from './flags';

// The crashes of a mower with MowBite OS for the click tests, set before the page loads (window.mowbiteDemoCrashes).
// counted: how many the updater counts, by part. told: how many of those are in the events, all without it.
// answer: the events asked for never come or fail
interface Crashes {
  counted: Record<string, number>;
  told?: number;
  answer?: 'never' | 'fails';
}
const wanted = () => demoFlags().mowbiteDemoCrashes as Crashes | undefined;
export const demoCounted = (part: string) => wanted()?.counted[part] ?? 0;
export const demoEventsAnswer = () => wanted()?.answer;

const HOUR = 3600;
const KERNEL = ['Unable to handle kernel NULL pointer dereference at virtual address 0000000000000018', 'Kernel panic - not syncing: softlockup: hung tasks'];
const OS = [{reason: 'NODE_STALLED', stalled: {node: 'mowbite_planner', seconds: 12.4, limit: 10}}, {reason: 'OS_CRASH'}];
const STATES = ['MOWING', 'IDLE', 'DOCKING', ''];

// their events, the last one two hours ago
export function demoCrashes(now: number) {
  const {counted = {}, told = Infinity} = wanted() ?? {};
  return Object.entries(counted).flatMap(([part, n]) =>
    Array.from({length: Math.min(n, told)}, (_, i) => {
      const t = Math.floor(now) - (2 + 20 * i) * HOUR;
      return {
        id: `crash-${part}-${i}`,
        t,
        type: 'UNEXPECTED_RESTART',
        severity: 'error',
        resume: 'user',
        hold: true,
        state_before: STATES[i % STATES.length],
        ...(part === 'kernel' ? {reason: 'KERNEL_CRASH', detail: KERNEL[i % KERNEL.length], crashed_at: t - 60} : {detail: 'MowBite OS ended without its own stop', ...OS[i % OS.length]}),
      };
    }),
  );
}
