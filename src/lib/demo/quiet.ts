import {quietProblem, type QuietStatus, type QuietTime} from '../quiet';

// the quiet times of the demo mower: its sun in December, the clock of the phone

const SUNSET = '16:15';
const SUNRISE = '08:30';
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

// whether it is quiet now and the next change
export function quietState<Q extends QuietTime>(quiet: Q, now = new Date()): QuietStatus<Q> {
  if (quiet.mode === 'never') return {quiet, quiet_now: false, quiet_next: null};
  const [from, to] = quiet.mode === 'dark' ? [minutes(SUNSET), minutes(SUNRISE)] : [minutes(quiet.from), minutes(quiet.to)];
  const m = now.getHours() * 60 + now.getMinutes();
  const quietNow = from < to ? m >= from && m < to : m >= from || m < to;
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setHours(0, quietNow ? to : from);
  if (next <= now) next.setDate(next.getDate() + 1);
  return {quiet, quiet_now: quietNow, quiet_next: Math.round(next.getTime() / 1000)};
}

// the mower's checks of the hours and the scope, with its words
export function checkedHours(q: QuietTime): QuietTime {
  if (!['never', 'time', 'dark'].includes(q?.mode)) throw new Error('mode is one of never, time, dark');
  const problem = quietProblem(q);
  if (problem === 'time') throw new Error('from and to are HH:MM');
  if (problem === 'same') throw new Error('from and to must differ');
  if (!['standing', 'always'].includes(q.scope)) throw new Error('scope is standing or always');
  return {mode: q.mode, from: q.from, to: q.to, scope: q.scope};
}

export const checkedPercent = (v: unknown, name: string) => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 100) throw new Error(`${name} is 1 to 100`);
  return v as number;
};
