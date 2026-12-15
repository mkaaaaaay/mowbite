import {RPC} from './openmower';
import {callRpc} from './rpc';

// What docking by the position of MowBite OS learned at the station from dockings with RTK fix, and its last tries
// (docking.*, api 96)

export interface StationOffset {
  // m past the recorded station along its way in, m left of its line, deg turned off its heading
  along: number;
  across: number;
  heading: number;
}
export interface DockLearned {
  active: boolean;
  // the offset the line uses, null without one or beyond the limits
  station: StationOffset | null;
  // the median of the samples, also beyond the limits
  station_median: StationOffset | null;
  contact_along: number | null;
  odometry_offset: number | null;
  samples: {station: number; contact: number; odometry: number};
  limits: {along: number; across: number; heading: number; contact_margin: number; odometry: number};
}
export interface DockTry {
  t: number | null;
  job_id: string | null;
  try: number;
  guide: 'position' | 'marker';
  result: 'docked' | 'retry' | 'failed' | 'aborted';
  reason: string | null;
  rtk: {approach: string | null; gate: string | null} | null;
  nudges?: number;
  realigns?: string[];
  redock?: boolean;
}

// tries shown in the settings, the newest first
export const DOCK_TRIES_SHOWN = 10;
// samples it needs before it uses the station's offset
export const DOCK_SAMPLES_NEEDED = 3;

export const loadDockLearned = () => callRpc<DockLearned>(RPC.dockingLearned);
export const loadDockTries = () => callRpc<{tries: DockTry[]}>(RPC.dockingHistory, {limit: DOCK_TRIES_SHOWN}).then((r) => [...r.tries].reverse());
export const resetDockLearned = () => callRpc<object>(RPC.dockingLearnedReset);

// the median beyond its limits: the mower docks clearly beside the recorded station
export const beyondLimits = (l: DockLearned) =>
  !!l.station_median &&
  (Math.abs(l.station_median.along) > l.limits.along || Math.abs(l.station_median.across) > l.limits.across || Math.abs(l.station_median.heading) > l.limits.heading);
