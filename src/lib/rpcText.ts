import {BOX_MISSING} from './auth/login';
import {NOT_FROM_AWAY} from './away';
import {OTHER_MOWER} from './homeMower';
import {describe, reasonSentence, type MowerEvent} from './events';
import {fmt, tr} from './i18n';
import {providerGone} from './mowerOs';
import {mapChanged, MAX_RPC_BYTES, RpcError} from './rpc';

// MowBite OS turned the call down while the MowBite Updater updates it (reason HOLD in the error's data, until when),
// in the reason's words as a sentence. null for any other error
export function holdText(e: unknown): string | null {
  if (!(e instanceof RpcError) || e.data?.reason !== 'HOLD') return null;
  const until = typeof e.data.until === 'number' ? e.data.until : undefined;
  return reasonSentence('HOLD', 'HOLD', {until});
}

// a call MowBite OS turned down as an event of its own (-32600 or -32000 with data.event, COMMAND_REFUSED for those that only come
// in the answer), null for any other error
export function refusalEvent(e: unknown): MowerEvent | null {
  if (!(e instanceof RpcError) || (e.code !== -32600 && e.code !== -32000) || typeof e.data?.event !== 'string') return null;
  const d = e.data;
  return {...d, id: typeof d.event_id === 'string' ? d.event_id : '', t: Date.now() / 1000, type: d.event as string};
}

// (HOME_ONLY says it all by itself)
const refusedText = (refused: MowerEvent) =>
  refused.type === 'REQUEST_REFUSED' && refused.reason === 'HOME_ONLY' ? tr(ONLY_AT_HOME) : describe(refused, undefined, true).text;
export const ONLY_AT_HOME = "This only works while you're connected to the mower at home.";
export const OTHER_MOWER_TEXT = 'A different mower is responding at this address.';
// a secret that an older MowBite Host doesn't take under the password (auth/login boxMissing)
export const HOST_TOO_OLD = 'With a password set, this needs a MowBite Host update first.';
const heldText = (e: unknown) =>
  !(e instanceof Error) ? null : e.message === BOX_MISSING ? tr(HOST_TOO_OLD) : e.message === NOT_FROM_AWAY ? tr(ONLY_AT_HOME) : e.message === OTHER_MOWER ? tr(OTHER_MOWER_TEXT) : null;

// the part of MowBite OS that answers the call is gone for now (mowerOs' providerGone), null for any other error
const goneText = (e: unknown): string | null =>
  providerGone(e) ? tr("A part of MowBite OS isn't running right now ({method}). Try again in a moment.", {method: (e as RpcError).method}) : null;

// what went wrong with a call to the mower, in words
export function rpcErrorText(e: unknown): string {
  const said = holdText(e) ?? goneText(e) ?? heldText(e);
  if (said) return said;
  const refused = refusalEvent(e);
  if (refused) return refusedText(refused);
  if (e instanceof RpcError) {
    if (e.code === -32601) return tr("Your mower's software doesn't offer this ({method}).", {method: e.method});
    if (e.code === 'timeout') return tr("The mower didn't answer.");
    if (mapChanged(e))
      return tr('The map on the mower changed meanwhile (a recording, the planner or another device). Look at the map, then save again.');
    if (e.code === 'too_large')
      return tr('Too big to send to the mower ({size} MB, at most {max} MB). For a map: reduce the points of big areas.', {
        size: fmt(Number(e.message) / 1e6, 1),
        max: fmt(MAX_RPC_BYTES / 1e6, 1),
      });
  }
  return e instanceof Error ? e.message : tr('failed');
}

// a call from a card that failed (a change of a setting, a check): the mower's own words, no answer as such
export function answerError(e: unknown): string {
  const refused = refusalEvent(e);
  if (refused) return refusedText(refused);
  return holdText(e) ?? goneText(e) ?? heldText(e) ?? (e instanceof RpcError && e.code !== 'timeout' ? e.message : tr('The mower did not answer.'));
}
