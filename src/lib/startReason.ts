import {reasonText} from './events';
import {tr} from './i18n';
import {REASONS} from './reasonTexts';

// shorter than in an event: that nothing starts is said already
const SHORTER: Record<string, string> = {STORAGE_NOT_WRITABLE: "the mower can't write to its storage"};
// the emergency stop and the restored map have cards of their own
const ELSEWHERE = ['EMERGENCY', 'DATA_ROLLBACK'];

// the line under a start MowBite OS doesn't take right now, by the reason it gives at the action. null without one
export function noStartText(reason: string | null): string | null {
  if (reason === null || ELSEWHERE.includes(reason)) return null;
  if (!Object.hasOwn(REASONS, reason)) return tr("Can't start right now.");
  const short = SHORTER[reason];
  const why = short ? tr(short) : reasonText({id: '', t: 0, type: 'MOWING_REFUSED', reason});
  // a reason of several sentences brings its full stop along
  return tr("Can't start right now: {reason}.", {reason: why.replace(/\.$/, '')});
}
