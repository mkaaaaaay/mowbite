import {dataText} from './cellular';
import {reasonSentence} from './events';
import {hostError} from './hostOs';
import {hotspotProblems, hotspotRefusal, invalidField, type FieldProblem, type HotspotChange, type HotspotLimits, type HotspotStatus, type Range} from './hotspot';
import {fmt, tr} from './i18n';
import {HOTSPOT_HELD} from './reasonTexts';

// The extender's state in words, the sentence for why it is paused, and the host's refusals as sentences

// the state in one line, also under the group's title
export function hotspotStateText(h: HotspotStatus): string {
  if (h.state === 'off') return tr('Off');
  // held without a reason: it is starting
  if (h.state === 'held') return h.reason ? tr('Paused') : tr('Starting …');
  if (h.devices === 0) return tr('On · no device');
  return h.devices === 1 ? tr('On · 1 device') : tr('On · {n} devices', {n: h.devices});
}

// why a paused one is paused, or an off one for the login, null where there is none. LIMIT is the month's when that is used up, else the day's
export function hotspotReasonText(h: HotspotStatus): string | null {
  if (!h.reason || (h.state !== 'held' && !(h.state === 'off' && h.reason === 'LOGIN'))) return null;
  if (h.reason in HOTSPOT_HELD) return reasonSentence(h.reason, 'HOTSPOT');
  switch (h.reason) {
    case 'LOAD':
      return tr('The mower needs its full computing power right now. The Wi-Fi comes back in a few minutes.');
    case 'LIMIT':
      return h.used_month_mb >= h.limit_month_mb
        ? tr("The mobile data for the mower's Wi-Fi is used up for this month. Raise the limit or wait until next month.")
        : tr("The mobile data for the mower's Wi-Fi is used up for today. Raise the limit or wait until tomorrow.");
    case 'ROAMING':
      return tr('The mower is roaming abroad. To avoid costs, the Wi-Fi stays off over mobile data there.');
    default:
      return tr("The mower's Wi-Fi is paused ({reason}).", {reason: h.reason});
  }
}

export const loginNeeded = () => tr('The Wi-Fi extender only works with the login on. Turn it on in Settings › Mower › Login.');

const rangeText = ([min, max]: Range) => tr('Enter a number from {min} to {max}.', {min: fmt(min), max: fmt(max)});

// the sentence for a field's problem, null where there is none for it (the mower decides then)
export function problemText(field: keyof HotspotChange, problem: FieldProblem, limits: HotspotLimits): string | null {
  if (field === 'password') {
    if (problem === 'CHARS') return tr('Only letters (without accents), digits and punctuation are allowed.');
    if (problem === 'TOO_SHORT') return tr('The password needs at least {min} characters.', {min: limits.password_min});
    return problem === 'TOO_LONG' ? tr('The password can have at most {max} characters.', {max: limits.password_max}) : null;
  }
  if (field === 'ssid') return tr('Use letters, digits and punctuation only, up to {max} characters, no space at the start or end.', {max: limits.ssid_max});
  if (field === 'limit_day_mb' || field === 'limit_month_mb' || field === 'max_devices') return rangeText(limits[field]);
  return null;
}

// the first problem of a change the mower would turn down, as a sentence
export function changeProblem(change: HotspotChange, limits: HotspotLimits): string | null {
  for (const [field, problem] of Object.entries(hotspotProblems(change, limits)) as [keyof HotspotChange, FieldProblem][]) {
    const text = problemText(field, problem, limits);
    if (text) return text;
  }
  return null;
}

// what the host refused, as a sentence; limits: what the app knows of them, null before the first answer
export function hotspotError(e: unknown, change: HotspotChange, limits: HotspotLimits | null): string {
  switch (hotspotRefusal(e)) {
    case 'LOGIN_OPEN':
      return loginNeeded();
    case 'INTERNAL':
      return tr("The mower couldn't save the settings. Try again; if it keeps failing, restart the mower.");
    case 'INVALID': {
      const field = invalidField(e) as keyof HotspotChange | null;
      const problem = field && limits ? hotspotProblems(change, limits)[field] : null;
      return (field && limits && problem && problemText(field, problem, limits)) || hostError(e);
    }
    default:
      return hostError(e);
  }
}

// today's and this month's use
export const hotspotUsage = (h: HotspotStatus) =>
  tr('Today {day} · this month {month}', {day: dataText(h.used_day_mb * 1e6), month: dataText(h.used_month_mb * 1e6)});
