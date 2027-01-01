import type {StopWeek} from './stops';

// what deleting the stop book takes away: the stops, standstills and marks of its weeks (on its own, the demo core uses it)
export const entriesIn = (weeks: readonly StopWeek[]) =>
  weeks.reduce((n, w) => n + w.stops + w.standstills + (w.reasons.find((r) => r.reason === 'MARK')?.count ?? 0), 0);
