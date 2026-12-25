import type {MowerMap} from '@/hooks/useMowerMap';
import {loadUpdate, type UpdateState} from '../autoUpdate';
import {BATTERY_PATH} from '../battery';
import {callLog} from '../callLog';
import {dayPieces} from '../dates';
import {mergePlanner, readKeptPlan, readKeptPlanner, type KeptPlan, type PlannerLine} from '../diagnosis';
import type {MowerEvent} from '../events';
import {gpsLog, type GpsSample} from '../gpslog';
import {historyIn} from '../history';
import {loadPlannerSettings, type PlannerSettings} from '../mowerBody';
import {loadKept} from '../mowerParams';
import {defaultNotify, parseNotify, type NotifyConfig} from '../notify';
import {RPC} from '../openmower';
import {halves, rosLog, type RosLogLine} from '../roslog';
import {callRpc, rpcMethods} from '../rpc';
import {SCHEDULE_PATH} from '../schedule';
import {STATS_PATH} from '../stats';
import {SYSTEM_PATH} from '../system';
import {cgi, notThere} from '../updates';
import type {OsMethod} from './fields';

// What a support package reads, only from the mower looked at and only what the app asks for anyway. Each source has
// its own time limit and is stopped after it, at most three run at once, and one that fails or hangs is left out with
// its reason.

export type Why = 'no answer' | 'not on this mower';

export interface Collected {
  methods: string[] | null;
  version: unknown;
  updater: UpdateState | null;
  planner: PlannerSettings | null;
  kept: Record<string, number | boolean> | null;
  schedule: string | null;
  system: string | null;
  stats: string | null;
  battery: string | null;
  sensors: string | null;
  events: MowerEvent[] | null;
  ros: RosLogLine[] | null;
  plannerLines: PlannerLine[] | null;
  gps: GpsSample[] | null;
  plans: KeptPlan[] | null;
  // as the run left the dock
  startMap: MowerMap | null;
  startParams: Record<string, unknown> | null;
  startPlanner: PlannerSettings | null;
  // only for the known values, never in the package
  notify: NotifyConfig | null;
  // MowBite OS's answers by method (fields OS)
  os: Partial<Record<OsMethod, unknown>>;
  // the tracks of the jobs in the window (position.history), oldest first
  tracks: {job_id: string; track: unknown}[] | null;
  // this page's last calls to the mower, the ones for the package among them
  calls: ReturnType<typeof callLog>;
  missing: Record<string, Why>;
}

const TIME_MS = 15000;
const AT_ONCE = 3;
// the newest plans in the window, a plan is up to a few 100 KB
const MAX_PLANS = 12;
// the newest tracks of jobs in the window, one is up to 900 KB
const MAX_TRACKS = 12;

class NotHere extends Error {}

const text = async (path: string, signal?: AbortSignal) => (await (await cgi(path, {signal})).text()).trim();

// the planner's lines in [from, to]: what the container kept, a day at a time, and what the planner still has. null
// when there are none at all
export async function plannerLog(from: number, to: number, signal?: AbortSignal): Promise<PlannerLine[] | null> {
  const [kept, live] = await halves(
    (async () => {
      const days: PlannerLine[][] = [];
      for (const [a, b] of dayPieces(from, to)) days.push(readKeptPlanner(await text(`/cgi-bin/plannerlog?from=${a}&to=${b}`, signal)));
      return days.flat();
    })(),
    callRpc<{lines?: PlannerLine[]}>(RPC.plannerLog, {since: from}, 20000).then((a) => a?.lines ?? []),
  );
  return mergePlanner(kept ?? [], live);
}

// what the container kept as the run starting at t left the dock: the map, OpenMower's parameters or the planner's answer
export async function keptSnapshot(t: number, kind: 'map' | 'params' | 'planner', signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  const kept = (await (await cgi(`/cgi-bin/gpslog?snapshot=${Math.round(t)}&kind=${kind}`, {signal, container: false})).text()).trim();
  return kept ? (JSON.parse(kept) as Record<string, unknown>) : null;
}

// the plans the container kept of the areas started in [from, to], the newest max of them; one that can't be read is left out
export async function keptPlans(from: number, to: number, signal?: AbortSignal, max = Infinity): Promise<KeptPlan[]> {
  const list = (await (await cgi(`/cgi-bin/gpslog?plans&from=${Math.floor(from)}&to=${Math.ceil(to)}`, {signal, container: false})).text())
    .split('\n')
    .map((l) => l.trim().split(' '))
    .filter((p) => p.length === 2)
    .slice(-max);
  const plans: KeptPlan[] = [];
  for (const [t, id] of list) {
    const plan = await cgi(`/cgi-bin/gpslog?plan=${t}-${id}`, {signal, container: false})
      .then((r) => r.json())
      .then((a) => readKeptPlan(Number(t), id, a), () => null);
    if (plan) plans.push(plan);
  }
  return plans.sort((a, b) => a.t - b.t);
}

// MowBite OS's methods a package reads besides the logs, events and tracks, by the source they're shown as, with their
// params for the window; fields.OS decides what of each answer goes in
const osReads = (from: number, to: number): [string, OsMethod, object, number?][] => [
  ['version', RPC.systemInfo, {}],
  ['updater', RPC.updateStatus, {}],
  ['system', RPC.systemStats, {}],
  ['geometry', RPC.geometry, {}],
  ['stats', RPC.statsGet, {from: Math.floor(from / 3600) * 3600}],
  ['stop book', RPC.statsStops, {client: 'app'}],
  ['incidents', RPC.incidentsList, {}],
  // the first answer of the 48 h may take a while (sensorHistory)
  ['sensors', RPC.sensorsHistory, {client: 'app', from: Math.floor(from), to: Math.ceil(to)}, 60000],
  ['obstacles', RPC.obstaclesList, {client: 'app', since: from}],
  ['setup', RPC.setupGet, {}],
  ['firmware measurement', RPC.setupFirmwareExport, {}],
  ['cameras', RPC.cameraList, {}],
];

// the jobs of the window with a track: begun in it or named by its events, the newest max of them, oldest first
export function jobsIn(list: unknown, events: readonly MowerEvent[], from: number, to: number, max = MAX_TRACKS): string[] {
  const named = new Set(events.map((e) => e.job_id).filter(Boolean));
  if (!Array.isArray(list)) return [];
  return list
    .filter((j): j is {job_id: string; timestamp: number} => typeof j?.job_id === 'string' && typeof j.timestamp === 'number')
    .filter((j) => named.has(j.job_id) || (j.timestamp >= from && j.timestamp <= to))
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-max)
    .map((j) => j.job_id);
}

// at most AT_ONCE jobs at a time, in the order given
async function inTurn(jobs: (() => Promise<void>)[]): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) await jobs[next++]();
  };
  await Promise.all(Array.from({length: Math.min(AT_ONCE, jobs.length)}, worker));
}

export interface CollectInput {
  from: number;
  to: number;
  // the run's own events, else the mower's history in the window
  events?: MowerEvent[];
  // the run's start, for what the container kept as it left the dock
  start?: number;
  os: boolean;
  // each source as it's done, for the sheet
  progress?: (source: string, result: 'done' | Why) => void;
}

export async function collect(c: CollectInput): Promise<Collected> {
  const {from, to, start} = c;
  const missing: Record<string, Why> = {};
  const methods = rpcMethods();
  const days = dayPieces(from, to).length;
  const out: Omit<Collected, 'missing' | 'calls'> = {
    methods: null,
    version: null,
    updater: null,
    planner: null,
    kept: null,
    schedule: null,
    system: null,
    stats: null,
    battery: null,
    sensors: null,
    events: c.events ?? null,
    ros: null,
    plannerLines: null,
    gps: null,
    plans: null,
    startMap: null,
    startParams: null,
    startPlanner: null,
    notify: null,
    os: {},
    tracks: null,
  };

  // a source that doesn't answer in its time is stopped, so it doesn't go on taking a turn of the three
  const source = (name: string, run: (signal: AbortSignal) => Promise<unknown>, ms = TIME_MS) => async () => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), ms);
    const late = new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(stop.signal.reason)));
    try {
      await Promise.race([run(stop.signal), late]);
      c.progress?.(name, 'done');
    } catch (e) {
      const why: Why = !stop.signal.aborted && (e instanceof NotHere || notThere(e)) ? 'not on this mower' : 'no answer';
      missing[name] = why;
      c.progress?.(name, why);
    } finally {
      clearTimeout(timer);
    }
  };
  const has = async (method: string) => !!(await methods)?.has(method);

  // MowBite OS: its methods, one it doesn't offer is left out as not on this mower
  const osJobs = () => [
    source(
      'track',
      async () => {
        // the events source's answers, kept a while (lib/fresh)
        const ids = jobsIn(await callRpc(RPC.jobs), c.events ?? (await historyIn(from, to)), from, to);
        const tracks: Collected['tracks'] = [];
        for (const job_id of ids) tracks.push({job_id, track: await callRpc(RPC.jobTrack, {job_id}, 20000)});
        out.tracks = tracks;
      },
      TIME_MS * (MAX_TRACKS + 2),
    ),
    ...osReads(from, to).map(([name, method, params, ms]) =>
      source(name, async () => void (out.os[method] = await callRpc(method, params, ms)), ms && ms + 5000),
    ),
  ];
  // OpenMower: what its container keeps
  const containerJobs = () => [
    source('version', async (signal) => (out.version = await (await cgi('/cgi-bin/version', {signal})).json())),
    source('updater', async (signal) => {
      out.updater = await loadUpdate(signal);
      if (!out.updater) throw new NotHere();
    }),
    source('kept parameters', async (signal) => {
      out.kept = (await loadKept(signal))?.values ?? null;
      if (!out.kept) throw new NotHere();
    }),
    source('schedule', async (signal) => (out.schedule = await text(SCHEDULE_PATH, signal))),
    source('system', async (signal) => (out.system = await text(SYSTEM_PATH, signal))),
    source('stats', async (signal) => (out.stats = await text(STATS_PATH, signal))),
    source('battery', async (signal) => (out.battery = await text(BATTERY_PATH, signal))),
    source('sensors', async (signal) => (out.sensors = await text('/cgi-bin/sensors', signal))),
    // only for the known values: no progress, not missing when it fails
    async () => {
      out.notify = await text('/cgi-bin/notify', AbortSignal.timeout(TIME_MS)).then(
        (t) => parseNotify(t, defaultNotify('en', '')),
        () => null,
      );
    },
  ];

  const jobs = [
    // the long ones first; the gps log and what the container kept of a run aren't on MowBite OS yet, they're left out
    // there as not on this mower
    source('gps log', async (signal) => (out.gps = await gpsLog(from, to, signal)), TIME_MS * days),
    source('plans', async (signal) => (out.plans = await keptPlans(from, to, signal, MAX_PLANS)), TIME_MS * (MAX_PLANS + 1)),
    source('mower log', async (signal) => (out.ros = await rosLog(from, to, signal)), TIME_MS * days),
    source('planner log', async (signal) => (out.plannerLines = await plannerLog(from, to, signal)), TIME_MS * days),
    ...(c.events ? [] : [source('events', async () => (out.events = await historyIn(from, to)), TIME_MS * (days + 2))]),
    ...(c.os ? osJobs() : containerJobs()),
    source('planner settings', async () => {
      if (!(await has(RPC.plannerSettings))) throw new NotHere();
      out.planner = await loadPlannerSettings(true);
    }),
    ...(start === undefined
      ? []
      : [
          source('map at the start', async (signal) => (out.startMap = (await keptSnapshot(start, 'map', signal)) as MowerMap | null)),
          source('parameters at the start', async (signal) => (out.startParams = await keptSnapshot(start, 'params', signal))),
          // the planner's answer to planner.settings: {result: {...}}
          source('planner at the start', async (signal) => {
            out.startPlanner = ((await keptSnapshot(start, 'planner', signal))?.result as PlannerSettings | undefined) ?? null;
          }),
        ]),
  ];
  await inTurn(jobs);
  const list = await methods;
  return {...out, methods: list ? [...list].sort() : null, calls: callLog(), missing};
}
