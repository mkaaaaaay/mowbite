import {reasonSentence} from './events';
import {hostError} from './hostOs';
import {hotspotRefusal, type HotspotStatus} from './hotspot';
import {tr} from './i18n';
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

// what the mower switches it off for by itself, until it's turned on again
const SWITCHED_OFF = ['LOGIN', 'ROUTER_SILENT'];
// why a paused one is paused, or why the mower switched it off, null where there is none
export function hotspotReasonText(h: HotspotStatus): string | null {
  if (!h.reason || (h.state !== 'held' && !(h.state === 'off' && SWITCHED_OFF.includes(h.reason)))) return null;
  if (h.reason in HOTSPOT_HELD) return reasonSentence(h.reason, 'HOTSPOT');
  return tr("The mower's Wi-Fi is paused ({reason}).", {reason: h.reason});
}

export const loginNeeded = () => tr('The Wi-Fi extender only works with the login on. Turn it on in Settings › Mower › Login.');

// what the host refused, as a sentence
export function hotspotError(e: unknown): string {
  switch (hotspotRefusal(e)) {
    case 'LOGIN_OPEN':
      return loginNeeded();
    case 'INTERNAL':
      return tr("The mower couldn't save the settings. Try again; if it keeps failing, restart the mower.");
    default:
      return hostError(e);
  }
}
