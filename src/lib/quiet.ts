// a quiet time of the lights or the sounds of a mower with MowBite OS: at set hours or from sunset to sunrise, while it
// stands or always. the mower keeps and switches it by itself
export interface Hours {
  from: string; // HH:MM, the time zone of the schedule
  to: string;
}
export interface QuietTime extends Hours {
  mode: 'never' | 'time' | 'dark';
  scope: 'standing' | 'always';
}
// what light.get_profile and sound.list tell of it
export interface QuietStatus<Q extends QuietTime> {
  quiet?: Q;
  quiet_now?: boolean;
  // why it can't start now (no place for the sun times, a clock it can't trust)
  quiet_off_reason?: 'no_datum' | 'clock_unsafe';
  // unix s of the next start or end
  quiet_next?: number | null;
}
export const QUIET_HOURS: QuietTime = {mode: 'never', from: '22:00', to: '07:00', scope: 'standing'};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
// what the mower refuses: a time that isn't HH:MM, a start the same as the end (only where the hours count)
export const hoursProblem = ({from, to}: Hours): 'time' | 'same' | null => (!HHMM.test(from) || !HHMM.test(to) ? 'time' : from === to ? 'same' : null);
export const quietProblem = (q: QuietTime) => (q.mode === 'time' ? hoursProblem(q) : null);
// a percentage as the mower takes it, a whole number within 1..100
export const percent = (v: number) => Math.min(100, Math.max(1, Math.round(v)));
