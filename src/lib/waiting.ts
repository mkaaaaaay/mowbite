import {clock} from './dates';
import {tr} from './i18n';

// MowBite OS waits to act by itself (robot_state.waiting): to go on with the open job after charging, rain or heat, or,
// left standing on the lawn (unattended), to drive home. from: the earliest it does, null while that's open
export interface Waiting {
  for: string;
  since: number;
  from: number | null;
  until: number;
}

const WAITS_FOR: Record<string, string> = {
  charge: 'Charging. Then it will continue mowing on its own.',
  rain: "Waiting until it's dry. Then it will continue mowing on its own.",
  heat: 'Cooling down. Then it will continue mowing on its own.',
};

// the line about it, null without one. inDock: on the contacts and at rest, on the way there it doesn't charge yet
export function waitingText(w: Waiting | null | undefined, inDock: boolean, now: number): string | null {
  if (!w) return null;
  if (w.for === 'unattended') return w.from === null ? null : tr('If nobody comes, it will drive to the dock on its own after {t}.', {t: clock(w.from)});
  if (!inDock || !Object.hasOwn(WAITS_FOR, w.for)) return null;
  return [tr(WAITS_FOR[w.for]), w.from !== null && w.from > now && tr('Not before {t}.', {t: clock(w.from)})].filter(Boolean).join(' ');
}
