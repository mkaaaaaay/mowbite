import {clock, dayKey, nearClock} from './dates';
import {tr} from './i18n';
import type {QuietStatus, QuietTime} from './quiet';

// the words for a quiet time's state, apart from lib/quiet: the demo core runs without react
export type QuietKind = 'light' | 'sound';
// what a quiet time does now, for the chip of its card and the line under the group's title: on until, from when, or
// not working. null without one or without a time to tell
export interface QuietShown {
  state: 'now' | 'next' | 'off';
  chip: string;
  hint: string;
}
// today just the time, later with the day
const nextTime = (t: number) => (dayKey(new Date(t * 1000)) === dayKey(new Date()) ? clock(t) : nearClock(t));

export function quietShown(s: QuietStatus<QuietTime>): QuietShown | null {
  if (!s.quiet || s.quiet.mode === 'never') return null;
  if (s.quiet_off_reason) return {state: 'off', chip: tr('Not in effect right now'), hint: tr('Quiet time not in effect right now')};
  const time = s.quiet_next ? nextTime(s.quiet_next) : null;
  if (s.quiet_now) return time ? {state: 'now', chip: tr('Now · until {time}', {time}), hint: tr('Quiet time now, until {time}', {time})} : {state: 'now', chip: tr('Now'), hint: tr('Quiet time now')};
  return time ? {state: 'next', chip: tr('From {time}', {time}), hint: tr('Quiet time from {time}', {time})} : null;
}

// why it isn't working, and that the lights or sounds stay as usual meanwhile
export const quietOffText = (reason: NonNullable<QuietStatus<QuietTime>['quiet_off_reason']>, kind: QuietKind) =>
  `${tr(reason === 'no_datum' ? "Not in effect right now: the mower doesn't know where it is yet, so it has no sunset times either." : "Not in effect right now: the mower's clock isn't set reliably yet.")} ${tr(kind === 'light' ? 'Until then it shines as usual.' : 'Until then it plays as usual.')}`;
