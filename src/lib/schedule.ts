import {clock, localDay} from './dates';
import {describe, isReasonCode, readable, reasonText} from './events';
import {forget, fresh} from './fresh';
import {fmt, tr} from './i18n';
import {topicStore} from './mqttClient';
import {apiBase, mowerFetch} from './mowers';
import {RPC, TOPIC} from './openmower';
import {callRpc, methodsUnknown, rpcMethods, RpcError} from './rpc';
import {sunTimes, type SunTimes} from './sun';
import {containerFetch} from './updates';
import {useSyncExternalStore} from 'react';

// the mowing schedule, kept by MowBite OS itself (schedule.*, see fromOs) or else by the container (docker/schedule.cgi) as simple lines the scheduler
// script reads: enabled, minbattery, skiprain, skipforecast, skipcold, mintemp, tz, one "plan <days> <HH:MM> [areas] [end=HH:MM] [dark=1] [sunset=1]
// [fresh=1] [angle=<deg>]" per start time, "pause <YYYY-MM-DD> all|<areas>" for days off up to and including that day and
// "handstop HH:MM" for the starts by hand. days are 1 = monday .. 7 = sunday like date +%u

export interface Plan {
  days: number[];
  time: string; // HH:MM, local
  // area ids to mow, empty: all active ones (the others get skipped by the scheduler)
  areas: string[];
  // HH:MM, local: a run started by the plan is sent home then
  end?: string;
  // may start and mow in the dark, otherwise it doesn't start then, and goes home at sunset when that comes before the
  // end time
  dark?: boolean;
  // goes home at sunset at the latest
  sunset?: boolean;
  // drops an interrupted job first, so it begins with the first area instead of carrying on
  fresh?: boolean;
  // degrees: the mowing direction turned by this for the start (mower_logic/mow_angle_offset, set before it
  // starts). needs a mower that takes params.set
  angle?: number;
  // words of a newer container (key=value) this app doesn't know, saved again as they came
  more?: string[];
}

// days the schedule leaves out, entirely or some areas, from now up to and including the last day
export interface Pause {
  until: string; // YYYY-MM-DD, local
  areas: 'all' | string[];
}

export interface Schedule {
  enabled: boolean;
  minBattery: number;
  skipRain: boolean;
  skipForecast: boolean;
  // how far ahead the forecast is checked, in hours
  forecastHours: number;
  // not when it's colder than minTemp °C at the garden right now
  skipCold: boolean;
  minTemp: number;
  plans: Plan[];
  pause?: Pause;
  // the time zone the scheduler counts in (POSIX TZ, see posixTz): the one of the device that saved it first, kept
  // after that so a save from a phone abroad doesn't shift every start
  tz?: string;
  // "<lat> <lon>" for the forecast and the sun times, kept when a save doesn't know the mower's position
  pos?: string;
  // HH:MM, local: a start not by the schedule (the app, Home Assistant, OpenMower's page) before it goes home then,
  // also with the schedule switched off. none: no end time for those
  handStop?: string;
  // MowBite OS only, as it answered: whether the schedule may start the mower now and why not (platform_off,
  // data_rollback from api 58), why its clock isn't safe (null: it is) and today's sunrise and sunset (unix s) at its
  // own position
  os?: {available: boolean; reason: string | null; clockReason: string | null; sun: {rise: number | null; set: number | null} | null};
  // lines of a newer container this app doesn't know, saved again as they came
  more?: string[];
}

export const FORECAST_HOURS = [1, 2, 3];
export const COLD_TEMPS = [3, 5, 8, 10];
export const EMPTY_SCHEDULE: Schedule = {
  enabled: false,
  minBattery: 80,
  skipRain: true,
  skipForecast: false,
  forecastHours: 1,
  skipCold: false,
  minTemp: 5,
  plans: [],
};

export const SCHEDULE_PATH = '/cgi-bin/schedule';
const endpoint = () => apiBase() + SCHEDULE_PATH;

export function parseSchedule(text: string): Schedule {
  const s: Schedule = {...EMPTY_SCHEDULE, plans: []};
  for (const line of text.split('\n')) {
    const [key, a, b, ...rest] = line.trim().split(' ');
    switch (key) {
      case 'enabled': s.enabled = a === '1'; break;
      case 'minbattery': s.minBattery = Number(a) || 0; break;
      case 'skiprain': s.skipRain = a === '1'; break;
      case 'skipforecast': s.skipForecast = a === '1'; break;
      case 'forecasthours': if (FORECAST_HOURS.includes(Number(a))) s.forecastHours = Number(a); break;
      case 'skipcold': s.skipCold = a === '1'; break;
      case 'mintemp': if (COLD_TEMPS.includes(Number(a))) s.minTemp = Number(a); break;
      case 'pause': if (a && b) s.pause = {until: a, areas: b === 'all' ? 'all' : b.split(',')}; break;
      case 'tz': if (a) s.tz = a; break;
      case 'pos': if (a && b) s.pos = `${a} ${b}`; break;
      case 'handstop': if (/^\d\d:\d\d$/.test(a ?? '')) s.handStop = a; break;
      case 'plan': {
        if (!a || !b) break;
        const plan: Plan = {days: a.split(',').map(Number), time: b, areas: []};
        for (const r of rest) {
          if (r.startsWith('end=')) plan.end = r.slice(4);
          else if (r === 'dark=1') plan.dark = true;
          else if (r === 'sunset=1') plan.sunset = true;
          else if (r === 'fresh=1') plan.fresh = true;
          else if (/^angle=-?\d{1,3}$/.test(r)) plan.angle = Number(r.slice(6));
          // (a word with = is never a list of areas)
          else if (r.includes('=')) plan.more = [...(plan.more ?? []), r];
          else if (r) plan.areas = r.split(',');
        }
        s.plans.push(plan);
        break;
      }
      // a line the container doesn't know (docker/schedule.cgi) is kept as it is
      default: if (key) s.more = [...(s.more ?? []), line.trim()];
    }
  }
  return s;
}

// pos: where to ask for the forecast, only sent when that's switched on
export function serializeSchedule(s: Schedule, pos?: {lat: number; lon: number}): string {
  return [
    `enabled ${s.enabled ? 1 : 0}`,
    `minbattery ${Math.round(s.minBattery)}`,
    `skiprain ${s.skipRain ? 1 : 0}`,
    `skipforecast ${s.skipForecast ? 1 : 0}`,
    `forecasthours ${s.forecastHours}`,
    `skipcold ${s.skipCold ? 1 : 0}`,
    `mintemp ${s.minTemp}`,
    ...(pos ? [`pos ${pos.lat.toFixed(2)} ${pos.lon.toFixed(2)}`] : s.pos ? [`pos ${s.pos}`] : []),
    `tz ${s.tz ?? posixTz()}`,
    ...s.plans
      .filter((p) => p.days.length)
      .map(
        (p) =>
          `plan ${[...p.days].sort().join(',')} ${p.time}${p.areas.length ? ` ${p.areas.join(',')}` : ''}${p.end ? ` end=${p.end}` : ''}${p.dark ? ' dark=1' : ''}${p.sunset ? ' sunset=1' : ''}${p.fresh ? ' fresh=1' : ''}${p.angle !== undefined ? ` angle=${Math.round(p.angle)}` : ''}${planMore(p)}`,
      ),
    ...(s.pause && (s.pause.areas === 'all' || s.pause.areas.length)
      ? [`pause ${s.pause.until} ${s.pause.areas === 'all' ? 'all' : s.pause.areas.join(',')}`]
      : []),
    ...(s.handStop ? [`handstop ${s.handStop}`] : []),
    ...(s.more ?? []),
    '',
  ].join('\n');
}

// a plan's words this app doesn't know, without one for a key it writes itself
function planMore(p: Plan): string {
  const own = [p.end && 'end', p.dark && 'dark', p.sunset && 'sunset', p.fresh && 'fresh', p.angle !== undefined && 'angle'];
  return (p.more ?? [])
    .filter((w) => !own.includes(w.slice(0, w.indexOf('='))))
    .map((w) => ` ${w}`)
    .join('');
}

// the last answer, so a page opened again shows it right away while it asks the mower
let lastSchedule: Schedule | null | undefined;
let lastLog: LogEntry[] | undefined;
export const cachedSchedule = () => lastSchedule;
export const cachedScheduleLog = () => lastLog;

// MowBite OS's schedule in its own words (schedule.get and schedule.set answer with it)
interface OsPlan {
  days: number[];
  time: string;
  areas?: string[];
  end?: string;
  dark: number;
  sunset: number;
  fresh: number;
  angle_offset_deg?: number;
}
interface OsSchedule {
  version: number;
  available: boolean;
  reason?: string | null;
  clock_ok: boolean;
  clock_reason: string | null;
  schedule: {
    enabled: number;
    min_battery: number;
    skip_rain: number;
    skip_forecast: number;
    forecast_hours: number;
    skip_cold: number;
    min_temp: number;
    tz: string;
    plans: OsPlan[];
    pause: Pause | null;
  };
  sun: {rise: number | null; set: number | null} | null;
}

// the version of the stand the page shows (adoptSchedule) or saved last: a change names it, the OS turns it down (-32001)
// when another one came in between, the container with 409
let osVersion: number | undefined;
// the container's: a checksum, none from an older container
let fileVersion: string | undefined;
// what taking a loaded stand sets
const answered = new WeakMap<Schedule, () => void>();
export const adoptSchedule = (s: Schedule | null | undefined) => s && answered.get(s)?.();
// null: rpc.methods has not answered yet, so the container's CGI isn't asked in its place
const onOs = async (): Promise<boolean | null> => {
  const m = await rpcMethods();
  return m ? m.has(RPC.scheduleGet) : methodsUnknown() ? null : false;
};
// the container turned a save down (409): the schedule it has isn't the one that was read
class ScheduleChanged extends Error {}
export const changedElsewhere = (e: unknown) => (e instanceof RpcError && e.code === -32001) || e instanceof ScheduleChanged;

// the container turned a save down, nothing changed: a line it can't read ("bad plan") or times without the zone ("no tz")
export class ScheduleRefused extends Error {
  constructor(readonly why: string) {
    super(`schedule ${why}`);
  }
}

const REFUSED_LINE: Record<string, () => string> = {
  plan: () => tr('a start time'),
  pause: () => tr('a pause'),
  handstop: () => tr('the end of starts by hand'),
  tz: () => tr('the time zone'),
};
export function refusedText(e: ScheduleRefused): string {
  if (!e.why.startsWith('bad ')) return tr("The mower didn't accept the schedule, its time zone was missing. Nothing was changed, this is the schedule on the mower.");
  const line = e.why.slice(4);
  return tr("The mower didn't accept the schedule, it can't read {line} in it. Nothing was changed, this is the schedule on the mower.", {
    line: REFUSED_LINE[line]?.() ?? line,
  });
}

export function fromOs(r: OsSchedule): Schedule {
  const s = r.schedule;
  return {
    enabled: s.enabled === 1,
    minBattery: s.min_battery,
    skipRain: s.skip_rain === 1,
    skipForecast: s.skip_forecast === 1,
    forecastHours: s.forecast_hours,
    skipCold: s.skip_cold === 1,
    minTemp: s.min_temp,
    tz: s.tz,
    plans: s.plans.map((p) => ({
      days: p.days,
      time: p.time,
      areas: p.areas ?? [],
      ...(p.end ? {end: p.end} : {}),
      ...(p.dark ? {dark: true} : {}),
      ...(p.sunset ? {sunset: true} : {}),
      ...(p.fresh ? {fresh: true} : {}),
      ...(p.angle_offset_deg !== undefined ? {angle: p.angle_offset_deg} : {}),
    })),
    ...(s.pause ? {pause: s.pause} : {}),
    os: {available: r.available, reason: r.reason ?? null, clockReason: r.clock_ok ? null : (r.clock_reason ?? 'unknown'), sun: r.sun},
  };
}

const planToOs = (p: Plan): OsPlan => ({
  days: [...p.days].sort(),
  time: p.time,
  areas: p.areas,
  ...(p.end ? {end: p.end} : {}),
  dark: p.dark ? 1 : 0,
  sunset: p.sunset ? 1 : 0,
  fresh: p.fresh ? 1 : 0,
  ...(p.angle !== undefined ? {angle_offset_deg: Math.round(p.angle)} : {}),
});

export function toOs(s: Schedule): OsSchedule['schedule'] {
  return {
    enabled: s.enabled ? 1 : 0,
    min_battery: Math.round(s.minBattery),
    skip_rain: s.skipRain ? 1 : 0,
    skip_forecast: s.skipForecast ? 1 : 0,
    forecast_hours: s.forecastHours,
    skip_cold: s.skipCold ? 1 : 0,
    min_temp: s.minTemp,
    tz: s.tz ?? posixTz(),
    plans: s.plans.filter((p) => p.days.length).map(planToOs),
    pause: s.pause && (s.pause.areas === 'all' || s.pause.areas.length) ? s.pause : null,
  };
}

// the schedule as the mower has it now, null: none there (neither MowBite OS's nor the container's). fails when it gives
// no answer
export async function askSchedule(): Promise<Schedule | null> {
  const os = await onOs();
  if (os === null) throw new Error('schedule no answer');
  if (os) {
    const r = await callRpc<OsSchedule>(RPC.scheduleGet);
    const got = fromOs(r);
    answered.set(got, () => (osVersion = r.version));
    return (lastSchedule = got);
  }
  const res = await mowerFetch(endpoint(), {cache: 'no-store'});
  if (res.status >= 500) throw new Error(`schedule ${res.status}`);
  if (!res.ok || !res.headers.get('content-type')?.includes('text/plain')) return (lastSchedule = null);
  const got = parseSchedule(await res.text());
  const v = res.headers.get('x-schedule-version');
  if (v !== null) answered.set(got, () => (fileVersion = v));
  return (lastSchedule = got);
}

// the same for a page to show, without an answer the last one that came. undefined: none came yet
// again: not the answer from a moment ago (the page back from the background)
export function loadSchedule(again = false): Promise<Schedule | null | undefined> {
  if (again) forget('schedule');
  return fresh('schedule', () => askSchedule().catch(() => lastSchedule ?? undefined));
}

// the same as far as the mower keeps it: a page keeps showing its own then (a plan's open question stays)
const kept = (s: Schedule) => JSON.stringify([toOs(s), s.handStop ?? null, s.more ?? [], s.plans.filter((p) => p.days.length).map((p) => p.more ?? [])]);
export const sameSchedule = (a: Schedule, b: Schedule) => kept(a) === kept(b);

// a start time taken out: its place in the list, and how many like it there were
export interface Removed {
  plan: Plan;
  at: number;
  like: number;
}
const countLike = (s: Schedule, plan: Plan) => {
  const words = (p: Plan) => JSON.stringify([planToOs(p), p.more ?? []]);
  return s.plans.filter((p) => words(p) === words(plan)).length;
};
export const removePlan = (s: Schedule, at: number): {schedule: Schedule; removed: Removed} => ({
  schedule: {...s, plans: s.plans.filter((_, i) => i !== at)},
  removed: {plan: s.plans[at], at, like: countLike(s, s.plans[at])},
});
// the schedule with it back and everything else as it is, the same one when it's there already
export const restorePlan = (s: Schedule, {plan, at, like}: Removed): Schedule =>
  countLike(s, plan) < like ? {...s, plans: [...s.plans.slice(0, at), plan, ...s.plans.slice(at)]} : s;

// saveSchedule for a page: once the last change is through, or failed, done is called, so it shows what the mower has
export function scheduleSaver(done: () => void) {
  let open = 0;
  return (s: Schedule, pos?: {lat: number; lon: number}) => {
    open++;
    return saveSchedule(s, pos).finally(() => --open || done());
  };
}

// saved one after another, of a slider's many steps only the last one still waiting goes out
let sending: Promise<void> = Promise.resolve();
let waiting: {s: Schedule; pos?: {lat: number; lon: number}} | null = null;
export function saveSchedule(s: Schedule, pos?: {lat: number; lon: number}): Promise<void> {
  forget('schedule');
  const queued = waiting !== null;
  waiting = {s, pos};
  if (queued) return sending;
  sending = sending
    .catch(() => {})
    .then(async () => {
      const w = waiting!;
      waiting = null;
      const os = await onOs();
      if (os === null) throw new Error('schedule no answer');
      if (os) {
        const params = {schedule: toOs(w.s), ...(osVersion !== undefined ? {version: osVersion} : {})};
        const r = await callRpc<OsSchedule>(RPC.scheduleSet, params);
        osVersion = r.version;
        lastSchedule = fromOs(r);
        return;
      }
      const version = fileVersion !== undefined ? `?v=${fileVersion}` : '';
      const res = await mowerFetch(endpoint() + version, {method: 'POST', body: serializeSchedule(w.s, w.pos)});
      if (res.status === 409) throw new ScheduleChanged();
      if (res.status === 400) throw new ScheduleRefused((await res.text()).trim());
      if (!res.ok) throw new Error(`schedule ${res.status}`);
      fileVersion = res.headers.get('x-schedule-version') ?? undefined;
      // (only once it's on the mower: a page opened while it couldn't be saved shows what the mower has)
      lastSchedule = w.s;
    });
  return sending;
}

export interface LogEntry {
  t: number;
  what: string;
  detail?: string;
  // a second detail: the battery or the temperature behind leftovers_skip's reason
  more?: string;
  // HH:MM, the time of the plan a start's outcome is about (it's logged later after a wait for the battery, say)
  at?: string;
}

// what the scheduler writes to its log, in words (translated where it's shown)
export const SCHEDULE_LOG_TEXT: Record<string, string> = {
  started: 'Started',
  start_failed: "The mower didn't react to the start, still idle a minute later",
  start_refused: 'Not started, the mower turned it down',
  angle_failed: "The mower didn't accept the mowing direction ({detail}°), it mows as it was set",
  waiting_battery: 'Waiting for the battery ({detail} %)',
  waiting_hold: 'Waiting, an update is running',
  skip_hold: 'Not started: an update was still running after two hours',
  skip_battery: 'Not started: battery only at {detail} % after two hours',
  skip_rain: "Not started: the mower's rain sensor was wet",
  skip_forecast: 'Not started: rain was forecast',
  skip_cold: 'Not started: too cold ({detail} °C)',
  skip_busy: 'Not started: the mower was busy',
  skip_emergency: 'Not started: emergency stop was active',
  skip_offline: "Not started: the mower wasn't reachable",
  skip_dark: 'Not started: it was dark (hedgehogs)',
  stopped_end: 'Sent home, end time reached',
  stopped_dark: 'Sent home at sunset (hedgehogs)',
  stopped_again: 'Sent home again, it carried on by itself after charging',
  skip_paused: 'Not started: paused for today',
  skip_end: 'Not started: the end time came before the battery was charged',
  skip_gone: 'Not started: the start time was changed or removed while it waited',
  skip_no_area: 'Not started: none of the selected areas are set to be mowed anymore',
  paused_area: 'Skipped an area paused for today',
  skipped_area: "Skipped an area that wasn't picked",
  unknown_area: "An area not on the map (an older mow?), left out",
  map_unread: "Skipped an area that wasn't picked, to be safe: the map couldn't be read",
  leftovers_started: 'Started again for the leftovers ({detail} m²)',
  leftovers_little: 'Leftovers too small to go out again ({detail} m²)',
  leftovers_failed: "Leftovers not mowed, the planner didn't answer",
  leftovers_waiting_battery: 'Leftovers: waiting for the battery ({detail} %)',
  undock_failed: 'Undocking failed{reason}, starts again in {more} minutes',
  start_retry: 'Started again (attempt {detail} of {more})',
  stopped_hand: 'Sent home, end time for starts by hand reached',
  skip_clock: "Not started: the mower's clock wasn't confirmed",
  clock_unsynced: "The clock isn't synced anymore, the last sync was less than 3 days ago and still counts",
  skip_missed: 'Not started: the start time passed while the mower was off or its clock jumped',
  skip_no_position: 'Not started: no position for the sun times',
  skip_not_docked: "Not started: the mower wasn't in the dock",
  // MowBite OS's own words
  stopped_paused: 'Sent home, the areas left are paused',
  stopped_rain: 'Sent home because of rain',
  start_canceled: 'Scheduled start canceled',
};

// why MowBite OS's clock isn't safe (clock_reason of schedule.get), in words
export const clockText = (why: string) => reasonText({id: '', t: 0, type: 'MOWING_REFUSED', reason: 'CLOCK_UNSAFE', clock_reason: why});

// MowBite OS: start_failed says why in its detail, an event's type when the run ended before it mowed
const START_FAILED: Record<string, string> = {
  storage: "Not started: the mower couldn't store the start",
  service: "Not started: the mower's logic didn't accept the start",
  timeout: "Not started: the mower didn't get going",
};


// MowBite OS: no weather to check, the start went ahead without it
const WEATHER_UNKNOWN: Record<string, string> = {
  forecast: 'No forecast came, started without it',
  cold: 'No temperature came, started without it',
};

// retry_skip says why a start isn't tried again after a failed undocking
const RETRY_SKIP: Record<string, string> = {
  started: 'Not started again: the mower was started in the meantime',
  off: 'Not started again: the schedule was turned off',
  end: 'Not started again: the end time had come',
  gone: 'Not started again: the start time was changed or removed',
  changed: 'Not started again: the schedule was changed',
  no_area: 'Not started again: none of the selected areas are set to be mowed anymore',
  offline: "Not started again: the mower wasn't reachable",
  emergency: 'Not started again: emergency stop was active',
  busy: 'Not started again: the mower was busy',
  undocked: 'Not started again: the mower was no longer in the dock',
  hold: 'Not started again: an update was running',
  clock: "Not started again: the mower's clock wasn't confirmed",
  paused: 'Not started again: paused for today',
  rain: "Not started again: the mower's rain sensor was wet",
  dark: 'Not started again: it was dark (hedgehogs)',
  battery: 'Not started again: battery only at {more} %',
  forecast: 'Not started again: rain was forecast',
  cold: 'Not started again: too cold ({more} °C)',
  storage: "Not started again: the start couldn't be stored",
};

// leftovers_skip says why in its detail (battery and cold with their value after it), else the state the mower was in
const LEFTOVERS_SKIP: Record<string, string> = {
  dark: "Leftovers not mowed, it's dark",
  rain: "Leftovers not mowed, it's raining",
  emergency: 'Leftovers not mowed, emergency stop',
  battery: 'Leftovers not mowed, battery only at {more} % after six hours',
  end: "Leftovers not mowed, the end time had been reached",
  paused: 'Leftovers not mowed, paused for today',
  forecast: 'Leftovers not mowed, rain was forecast',
  cold: 'Leftovers not mowed, too cold ({more} °C)',
  hold: 'Leftovers not mowed, an update was running',
  off: 'Leftovers not mowed, turned off in the meantime',
  undocked: "Leftovers not mowed, the mower wasn't in the dock",
  clock: "Leftovers not mowed, the mower's clock wasn't confirmed",
  storage: "Leftovers not mowed, the start couldn't be stored",
};

// starts left out for the clock, a time passed unnoticed, the position or the dock (MowBite OS, the container for some)
const OS_SKIPS = ['skip_clock', 'skip_missed', 'skip_no_position', 'skip_not_docked'];

// how a log line is marked: a start that went out, one left out for a reason worth a look (not a pause asked for, an
// area skipped as planned or a start time changed meanwhile), or neither
const BAD = new Set([
  'start_failed',
  'start_refused',
  'angle_failed',
  'skip_battery',
  'skip_rain',
  'skip_forecast',
  'skip_cold',
  'skip_emergency',
  'skip_offline',
  'skip_dark',
  'skip_end',
  'skip_no_area',
  'skip_hold',
  'unknown_area',
  'map_unread',
  'leftovers_failed',
  'undock_failed',
  ...OS_SKIPS,
]);
// not tried again because someone started it meanwhile, switched the schedule off or it was busy otherwise: on purpose
const RETRY_SKIP_FINE = new Set(['started', 'off', 'busy']);
export const logTone = ({what, detail}: Pick<LogEntry, 'what' | 'detail'>): 'good' | 'bad' | null =>
  what === 'started' || what === 'leftovers_started' || what === 'start_retry'
    ? 'good'
    : BAD.has(what) ||
        (what === 'retry_skip' && !RETRY_SKIP_FINE.has(detail ?? '')) ||
        (what === 'start_canceled' && detail !== 'rpc')
      ? 'bad'
      : null;

// the words that say why in their detail, other: for a detail without its own
const BY_DETAIL: Record<string, {texts: Record<string, string>; other?: string}> = {
  leftovers_skip: {texts: LEFTOVERS_SKIP, other: "Leftovers not mowed, the mower wasn't ready"},
  retry_skip: {texts: RETRY_SKIP, other: 'Not started again'},
  weather_unknown: {texts: WEATHER_UNKNOWN, other: 'No weather came, started without it'},
  start_failed: {texts: START_FAILED},
};

// a log line in words (english, translated where it's shown). {reason}: why undocking failed, in words
export function scheduleLogText(l: LogEntry): string {
  const by = BY_DETAIL[l.what];
  const said = by && (by.texts[l.detail ?? ''] ?? by.other);
  if (said) return said;
  if (l.what === 'started_by_hand') return l.detail ? 'Started by hand, goes home at {detail}' : 'Started by hand';
  // a plan's start after its last try, the leftovers' after the first
  if (l.what === 'start_failed' && l.detail === 'undock')
    return l.at ? 'Not started: undocking failed again{reason}' : 'Not started: undocking failed{reason}';
  return SCHEDULE_LOG_TEXT[l.what] ?? l.what;
}

// OpenMower's reason a failed undocking came with (UNDOCKING_FAILED: path_failed, no_gps), in words in brackets. empty
// for none
function undockReason(l: LogEntry): string {
  const r = l.what === 'undock_failed' ? l.detail : l.what === 'start_failed' && l.detail === 'undock' ? l.more : undefined;
  return r && r !== 'unknown' ? ` (${reasonText({id: '', t: l.t, type: 'UNDOCKING_FAILED', reason: r})})` : '';
}

// a log line as shown, translated. a number with decimals in its detail (a temperature, m²) keeps them, with the
// language's decimal comma
export function scheduleLogLine(l: LogEntry): string {
  // MowBite OS says why: its reason and the value it's about (the battery, the position's accuracy, what it was busy with)
  if (l.what === 'start_refused' && l.detail) {
    const n = l.more !== undefined && l.more !== '' && Number.isFinite(Number(l.more)) ? Number(l.more) : undefined;
    const e = {id: '', t: l.t, type: 'MOWING_REFUSED', reason: l.detail, battery_voltage: n, accuracy: n, state: l.more, clock_reason: l.more};
    return `${tr(SCHEDULE_LOG_TEXT.start_refused)}: ${reasonText(e)}`;
  }
  if (l.what === 'skip_clock' && l.detail) return `${tr('Not started')}: ${clockText(l.detail)}`;
  // MowBite OS: the run ended before it mowed, the event it ended with; who canceled an announced start
  if (l.what === 'start_failed' && isReasonCode(l.detail)) return `${tr('Not started')}: ${describe({id: '', t: l.t, type: l.detail!}).text}`;
  if (l.what === 'start_canceled' && l.detail) return describe({id: '', t: l.t, type: 'SCHEDULE_START_CANCELED', source: l.detail}).text;
  const local = (v = '') => {
    const decimals = /^-?\d+\.(\d+)$/.exec(v)?.[1].length;
    return decimals ? fmt(Number(v), decimals) : v;
  };
  return tr(scheduleLogText(l), {detail: local(l.detail), more: local(l.more), reason: undockReason(l)});
}

// how a start the schedule tried ended: started, or why not
const START_OUTCOMES = new Set([
  'started',
  'start_failed',
  'start_refused',
  'skip_battery',
  'skip_rain',
  'skip_forecast',
  'skip_cold',
  'skip_busy',
  'skip_emergency',
  'skip_offline',
  'skip_dark',
  'skip_paused',
  'skip_end',
  'skip_gone',
  'skip_no_area',
  'skip_hold',
  'undock_failed',
  'start_retry',
  'retry_skip',
  ...OS_SKIPS,
  'start_canceled',
]);

// The last start the schedule tried, when it didn't come off and it's less than 12 hours ago. A pause for the day
// was asked for, busy means it was out already and a start time changed while it waited was changed on purpose, none
// of them is worth a word.
// the start the schedule tried last when it still waits for the battery (less than two hours, nothing came of it yet)
export function waitingStart(log: LogEntry[], now = Date.now() / 1000): LogEntry | null {
  let last: LogEntry | null = null;
  for (const l of log) if ((START_OUTCOMES.has(l.what) || l.what === 'waiting_battery') && (!last || l.t > last.t)) last = l;
  return last?.what === 'waiting_battery' && now - last.t < 7200 ? last : null;
}

// Started by hand after it, it was seen to.
export function missedStart(log: LogEntry[], now = Date.now() / 1000): LogEntry | null {
  let last: LogEntry | null = null;
  for (const l of log) if (START_OUTCOMES.has(l.what) && (!last || l.t > last.t)) last = l;
  if (!last || now - last.t > 12 * 3600) return null;
  if (last.what === 'start_refused' && last.detail === 'BUSY') return null;
  if (last.what === 'retry_skip' && RETRY_SKIP_FINE.has(last.detail ?? '')) return null;
  // canceled by hand on purpose
  if (last.what === 'start_canceled' && last.detail === 'rpc') return null;
  if (log.some((l) => l.what === 'started_by_hand' && l.t >= last.t)) return null;
  return ['started', 'start_retry', 'skip_paused', 'skip_busy', 'skip_gone'].includes(last.what) ? null : last;
}

export function loadScheduleLog(): Promise<LogEntry[]> {
  return fresh('schedule-log', loadLog);
}

// MowBite OS's log, oldest first, detail and more as their values (null for none)
interface OsLogEntry {
  t: number;
  what: string;
  detail: string | number | null;
  more: string | number | null;
  at: string | null;
}
const word = (v: string | number | null) => (v === null || v === '' ? undefined : String(v));

async function loadLog(): Promise<LogEntry[]> {
  const os = await onOs();
  if (os === null) return lastLog ?? [];
  if (os) {
    try {
      const {entries} = await callRpc<{entries: OsLogEntry[]}>(RPC.scheduleLog, {limit: 100});
      return (lastLog = entries
        .map(({t, what, detail, more, at}) => {
          const [d, m] = [word(detail), word(more)];
          return {t, what, ...(d ? {detail: d} : {}), ...(m ? {more: m} : {}), ...(at ? {at} : {})};
        })
        .reverse());
    } catch {
      return lastLog ?? [];
    }
  }
  try {
    const res = await containerFetch(`${endpoint()}?log`, {cache: 'no-store'});
    if (!res) return [];
    if (!res.ok) return lastLog ?? [];
    return (lastLog = (await res.text())
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const words = l.split(' ');
        const at = words.find((w) => w.startsWith('at='))?.slice(3);
        const [t, what, detail, more] = words.filter((w) => !w.startsWith('at='));
        return {t: Number(t), what, detail, ...(more ? {more} : {}), ...(at ? {at} : {})};
      })
      .reverse());
  } catch {
    return lastLog ?? [];
  }
}

// whether the next start would go as things are now (mowbite/schedule/ready), why not as the word the log would
// write. only shown, the start checks again. null without a start to come
export interface Ready {
  ok: boolean;
  reason: string | null;
}
export const READY_TEXT: Record<string, string> = {
  skip_offline: "the mower's logic isn't answering",
  skip_clock: "the mower's clock isn't confirmed",
  skip_paused: 'paused',
  skip_no_area: 'none of its areas is mowed',
  skip_emergency: 'emergency stop',
  skip_busy: 'the mower is busy',
  skip_not_docked: 'not in the dock',
  skip_rain: 'the rain sensor is wet',
  skip_dark: "it's dark",
  skip_no_position: 'no position for the sun times',
  waiting_battery: 'waits for the battery',
  waiting_hold: 'waits for an update',
};
const ready = topicStore<Ready | null>(TOPIC.scheduleReady, null, (payload) => {
  if (!payload.length) return null;
  const r = JSON.parse(payload.toString());
  return {ok: r.ok === true, reason: typeof r.reason === 'string' ? r.reason : null};
});
export const useScheduleReady = () => useSyncExternalStore(ready.subscribe, ready.get, ready.initial);
export const readyText = (r: Ready) =>
  r.ok ? tr('Ready to start right now') : tr('Not ready to start right now: {why}', {why: READY_TEXT[r.reason ?? ''] ? tr(READY_TEXT[r.reason!]) : readable(r.reason ?? '?')});

// who started a run beginning at start (unix time), in words, from the schedule's log: its own starts and the ones by
// hand it saw (the app, Home Assistant, OpenMower's page). a start is logged right before the mower leaves the dock, one
// by hand right after. null without a line that fits: the mower's button, OpenMower carrying on after charging, a log
// too old
const STARTED_BY: Record<string, string> = {
  started: 'Started by the schedule',
  start_retry: 'Started again by the schedule: undocking had failed',
  leftovers_started: 'Started by MowBite for the leftovers',
  started_by_hand: 'Started by hand',
};
export function startedBy(start: number, log: readonly LogEntry[]): string | null {
  let best: LogEntry | null = null;
  for (const l of log) if (STARTED_BY[l.what] && l.t >= start - 90 && l.t <= start + 30 && (!best || l.t > best.t)) best = l;
  return best ? STARTED_BY[best.what] : null;
}

// when the run going on goes home (docker/schedule.cgi ?run): its end time, sunset or the time for starts by hand.
// null when none is to come, also from a container without it (that one answers with the schedule)
export interface RunStop {
  at: number;
  why: 'end' | 'dark' | 'hand';
}
export function parseRunStop(text: string): RunStop | null {
  const m = /^(\d+) (end|dark|hand)\s*$/.exec(text);
  return m ? {at: Number(m[1]), why: m[2] as RunStop['why']} : null;
}
// as the dashboard says it
export const runStopText = (stop: RunStop): string =>
  tr(stop.why === 'dark' ? 'goes home at sunset, {time}' : 'goes home at {time}', {time: clock(stop.at)});
export async function loadRunStop(): Promise<RunStop | null> {
  try {
    const res = await containerFetch(`${endpoint()}?run`, {cache: 'no-store'});
    return res?.ok ? parseRunStop(await res.text()) : null;
  } catch {
    return null;
  }
}

// At night hedgehogs and other animals are out and curl up instead of running away, a start time in
// the dark has to be confirmed on the schedule page. With the sun times of the day it's the real
// night, without them 6 pm to 6 am.
export const NIGHT_FROM = '18:00';
export const NIGHT_TO = '06:00';
// A sunset after midnight comes before sunrise by the clock, then it's dark only between the two.
export function isNightTime(time: string, sun?: {rise: string; set: string} | null): boolean {
  const [from, to] = sun ? [sun.set, sun.rise] : [NIGHT_FROM, NIGHT_TO];
  return from <= to ? from <= time && time < to : time >= from || time < to;
}

// A plan reaches into the dark with its start or its end in the dark, or a sunset in between (an end not after the
// start is the next day's). Not allowed in the dark, the scheduler then doesn't start in the dark and sends the run
// home at the first sunset (stop_time in docker/scheduler.sh).
export function reachesDark({time, end}: Pick<Plan, 'time' | 'end'>, sun?: {rise: string; set: string} | null): boolean {
  if (isNightTime(time, sun)) return true;
  if (!end) return false;
  const set = sun ? sun.set : NIGHT_FROM;
  return isNightTime(end, sun) || (end > time ? time < set && set < end : time < set || set < end);
}

// the plan with other times: the yes to the dark goes when the times no longer reach into it, the question comes again
// when they do later
export function withTimes(plan: Plan, times: Pick<Plan, 'time' | 'end'>, sun?: {rise: string; set: string} | null): Plan {
  const {dark, ...rest} = plan;
  return {...rest, ...times, ...(dark && reachesDark(times, sun) ? {dark} : {})};
}

// a day tapped on a plan: on or off, the last one stays (a plan without a day never starts). null when it stays
export function toggleDay(days: number[], day: number): number[] | null {
  if (!days.includes(day)) return [...days, day];
  return days.length > 1 ? days.filter((d) => d !== day) : null;
}

// the areas a plan mows on a day: the ones it picks (none picked: all) of those mowed, without the ones paused then.
// mowable: the ids of the mowing areas the mower mows
export function planAreas(p: Plan, mowable: readonly string[], pause: Pause | undefined, day: string): string[] {
  const picked = p.areas.length ? mowable.filter((id) => p.areas.includes(id)) : [...mowable];
  if (!pause || day > pause.until) return picked;
  return pause.areas === 'all' ? [] : picked.filter((id) => !pause.areas.includes(id));
}

// the first minute after the gap a time of day (minutes) fell into: at, the date that time became, back minute by minute
function gapEnd(at: Date, time: number): Date {
  let t = at;
  for (let back = new Date(t.getTime() - 6e4); back.getDate() === at.getDate() && back.getHours() * 60 + back.getMinutes() >= time; ) {
    t = back;
    back = new Date(t.getTime() - 6e4);
  }
  return t;
}

// the next start as a date, looking a week ahead from now. days paused for all areas don't count, and with the
// sun times neither do starts in the dark that the scheduler leaves out (not marked dark): the same for every day, or
// each day's own. with the mowable areas (ids) neither does a start with none of its areas left to mow, the scheduler
// leaves that one out too. by the schedule's clock: the date's own fields read its time (scheduleNow)
export function nextStart(
  s: Schedule,
  from = new Date(),
  sun?: {rise: string; set: string} | null | ((day: Date) => {rise: string; set: string} | null),
  mowable?: readonly string[],
): Date | null {
  if (!s.enabled) return null;
  const now = scheduleNow(s.tz, from);
  // a pause on: a week after its last day
  const today = localDay(now);
  // (a date that isn't one: none)
  const paused = (s.pause && s.pause.until >= today ? Math.round((Date.parse(s.pause.until) - Date.parse(today)) / 864e5) + 1 : 0) || 0;
  let best: Date | null = null;
  for (let add = 0; add <= 7 + paused; add++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);
    const dow = ((day.getDay() + 6) % 7) + 1;
    // a pause of the whole schedule leaves those days out
    if (s.pause?.areas === 'all' && localDay(day) <= s.pause.until) continue;
    for (const p of s.plans) {
      if (!p.days.includes(dow)) continue;
      if (sun !== undefined && !p.dark && isNightTime(p.time, typeof sun === 'function' ? sun(day) : sun)) continue;
      if (mowable?.length && !planAreas(p, mowable, s.pause, localDay(day)).length) continue;
      const [h, m] = p.time.split(':').map(Number);
      let at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
      // the hour the clock skips when summer time begins: the scheduler starts at its end
      if (at.getHours() !== h || at.getMinutes() !== m) at = gapEnd(at, h * 60 + m);
      if (at > now && (!best || at < best)) best = at;
    }
    // (day by day: the first one with a start has the next)
    if (best) return best;
  }
  return best;
}

// The browser's time zone as a POSIX TZ string, which is what the container's date understands
// (it has no zoneinfo). The daylight saving rule is read off this year's two switches.
export function posixTz(): string {
  const year = new Date().getFullYear();
  const off = (t: number) => -new Date(t).getTimezoneOffset(); // minutes east of UTC
  const pad = (n: number) => String(n).padStart(2, '0');
  const name = (m: number) => `<${m < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(m) / 60))}${pad(Math.abs(m) % 60)}>`;
  // posix counts west as positive
  const offset = (m: number) => {
    const a = Math.abs(m);
    return `${m > 0 ? '-' : ''}${Math.floor(a / 60)}${a % 60 ? `:${pad(a % 60)}` : ''}`;
  };
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const switches: {at: number; from: number; to: number}[] = [];
  let prev = off(start);
  for (let t = start; t < end; t += 3600e3) {
    const o = off(t);
    if (o !== prev) switches.push({at: t, from: prev, to: o});
    prev = o;
  }
  if (switches.length !== 2) return `${name(off(start))}${offset(off(start))}`;
  const std = Math.min(off(start), off(Date.UTC(year, 6, 1)));
  const dst = Math.max(off(start), off(Date.UTC(year, 6, 1)));
  const rule = (sw: {at: number; from: number}) => {
    // wall clock time just before the switch
    const local = new Date(sw.at + sw.from * 60e3);
    const month = local.getUTCMonth() + 1;
    const day = local.getUTCDate();
    const daysInMonth = new Date(Date.UTC(local.getUTCFullYear(), month, 0)).getUTCDate();
    const week = day + 7 > daysInMonth ? 5 : Math.ceil(day / 7);
    const min = local.getUTCMinutes();
    return `M${month}.${week}.${local.getUTCDay()}/${local.getUTCHours()}${min ? `:${pad(min)}` : ''}`;
  };
  const toDst = switches.find((s) => s.to === dst)!;
  const toStd = switches.find((s) => s.to === std)!;
  return `${name(std)}${offset(std)}${name(dst)}${offset(dst)},${rule(toDst)},${rule(toStd)}`;
}

// a schedule saved in another time zone than this device's, its times are then the schedule's (posixTz is costly, not
// for every render)
export const inOtherZone = (tz: string | undefined) => !!tz && tz !== posixTz();

// HH:MM, H or -H:MM as minutes
const minutes = (t: string) => {
  const [h, m = 0] = t.replace('-', '').split(':').map(Number);
  return (t.startsWith('-') ? -1 : 1) * (h * 60 + m);
};
// a zone's name in brackets or in letters, its offset, and the summer time's with the two switches (2:00 without a time)
const POSIX_TZ =
  /^(?:<[^>]*>|[A-Za-z]{3,})([+-]?[\d:]+)(?:(?:<[^>]*>|[A-Za-z]{3,})([+-]?[\d:]+)?,M(\d+)\.(\d)\.(\d)(?:\/([\d:]+))?,M(\d+)\.(\d)\.(\d)(?:\/([\d:]+))?)?$/;
// a time zone not in the form posixTz writes: its times can't be worked out here, they're counted in this device's
export const tzUnreadable = (tz: string | undefined) => !!tz && !POSIX_TZ.test(tz);

// The offset of a POSIX time zone (posixTz's or one with names in letters), in minutes east of UTC at that instant, this
// device's for anything else (tzUnreadable).
export function tzOffset(tz: string | undefined, at = new Date()): number {
  const z = tz ? POSIX_TZ.exec(tz) : null;
  if (!z) return -at.getTimezoneOffset();
  // posix counts west as positive
  const std = -minutes(z[1]);
  if (!z[3]) return std;
  // summer time an hour ahead when it doesn't say
  const dst = z[2] ? -minutes(z[2]) : std + 60;
  const year = at.getUTCFullYear();
  // the switch on the d-th weekday (0 sunday) of week w (5: the last) of month m, at that time by the clock until then
  const switchAt = (m: string, w: string, d: string, time: string, before: number) => {
    const first = new Date(Date.UTC(year, Number(m) - 1, 1)).getUTCDay();
    let day = 1 + ((Number(d) - first + 7) % 7) + (Number(w) - 1) * 7;
    if (day > new Date(Date.UTC(year, Number(m), 0)).getUTCDate()) day -= 7;
    return Date.UTC(year, Number(m) - 1, day) + (minutes(time) - before) * 60e3;
  };
  const start = switchAt(z[3], z[4], z[5], z[6] ?? '2', std);
  const end = switchAt(z[7], z[8], z[9], z[10] ?? '2', dst);
  const t = at.getTime();
  return (start < end ? start <= t && t < end : t < end || t >= start) ? dst : std;
}

// now (or at an instant) by the schedule's clock, as a date whose own fields read that time: on a phone in another
// time zone too
export const scheduleNow = (tz: string | undefined, at = new Date()) =>
  new Date(at.getTime() + (tzOffset(tz, at) + at.getTimezoneOffset()) * 60e3);

// MowBite OS's sunrise and sunset of today (unix s) as HH:MM by the schedule's clock, null without both
export function osSun(s: Schedule): SunTimes | null {
  const sun = s.os?.sun;
  if (!sun?.rise || !sun.set) return null;
  const hhmm = (t: number) => scheduleNow(s.tz, new Date(t * 1000)).toTimeString().slice(0, 5);
  return {rise: hhmm(sun.rise), set: hhmm(sun.set)};
}

// a day's sunrise and sunset at the garden by the schedule's clock, the day a date of scheduleNow's
export const daySun = (tz: string | undefined, pos: {lat: number; lon: number}) => (day: Date) => {
  // the offset at that day's noon by the schedule's clock, not the device's
  const noon = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return sunTimes(pos.lat, pos.lon, day, tzOffset(tz, new Date(noon - tzOffset(tz, new Date(noon)) * 60e3)));
};
