import {useEffect, useState} from 'react';
import {fmt, tr} from './i18n';
import {apiBase} from './mowers';
import {RPC} from './openmower';
import {callRpc, rpcMethods} from './rpc';
import {containerFetch} from './updates';

// mowing hours, distance and runs as docker/stats.sh counts them (a line per hour), and the maintenance of parts by
// the blade hours since they were last seen to (docker/stats.cgi). MowBite OS counts the same over stats.*
export interface Amounts {
  blade: number; // s the blade turned
  mowed: number; // m driven with the blade on
  driven: number; // m driven without it
  runs: number; // left the dock (or idle) to mow
}

export interface Part {
  key: string; // blade, clean
  dueHours: number; // blade hours from one time to the next
  baseBlade: number; // the total blade seconds when it was last done
  doneAt: number; // unix s, 0: not since counting started
}

export interface Stats {
  since: number; // unix s counting started, 0: nothing counted yet, on MowBite OS also before its clock was set
  total: Amounts;
  hours: ({t: number} & Amounts)[]; // oldest first, the hour going on last
  parts: Part[];
}

const zero = (): Amounts => ({blade: 0, mowed: 0, driven: 0, runs: 0});

// when counting started; null: something is counted, but when isn't known
export const countedSince = (s: Stats): number | null | undefined =>
  s.since > 0 ? s.since : s.total.blade || s.total.mowed || s.total.driven || s.total.runs ? null : undefined;

export function parseStats(text: string): Stats {
  const s: Stats = {since: 0, total: zero(), hours: [], parts: []};
  for (const line of text.split('\n')) {
    const [kind, ...f] = line.trim().split(/\s+/);
    const n = f.map(Number);
    if (n.some((x, i) => (kind !== 'maint' || i > 0) && !Number.isFinite(x))) continue;
    if (kind === 'since' && n.length >= 1) s.since = n[0];
    else if (kind === 'total' && n.length >= 4) s.total = {blade: n[0], mowed: n[1], driven: n[2], runs: n[3]};
    else if (kind === 'hour' && n.length >= 5) s.hours.push({t: n[0], blade: n[1], mowed: n[2], driven: n[3], runs: n[4]});
    else if (kind === 'maint' && f.length >= 4) s.parts.push({key: f[0], dueHours: n[1], baseBlade: n[2], doneAt: n[3]});
  }
  return s;
}

export type Period = 'week' | 'month' | 'year' | 'total';

// when the period began in local time, the week on Monday. ms
export function periodStart(period: Exclude<Period, 'total'>, now = new Date()): number {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (period === 'year') return new Date(y, 0, 1).getTime();
  if (period === 'month') return new Date(y, m, 1).getTime();
  return new Date(y, m, now.getDate() - ((now.getDay() + 6) % 7)).getTime();
}

export function amountsOf(stats: Stats, period: Period, now = new Date()): Amounts {
  if (period === 'total') return stats.total;
  const from = periodStart(period, now) / 1000;
  const sum = zero();
  // utc hours, in a time zone of whole hours they begin on a local hour as well
  for (const h of stats.hours) {
    if (h.t < from) continue;
    sum.blade += h.blade;
    sum.mowed += h.mowed;
    sum.driven += h.driven;
    sum.runs += h.runs;
  }
  return sum;
}

// the blade hours since a part was last seen to, how many it may have and how far that is (1: due)
export interface PartHours {
  key: string;
  used: number;
  most: number;
  fraction: number;
  due: boolean;
}
export function partUse(stats: Stats, part: Part): PartHours {
  const used = Math.max(0, stats.total.blade - part.baseBlade) / 3600;
  const fraction = part.dueHours > 0 ? used / part.dueHours : 0;
  return {key: part.key, used, most: part.dueHours, fraction, due: fraction >= 1};
}
export const hoursText = ({used, most}: PartHours) => tr('{used} of {due} h', {used: fmt(used, used < 10 ? 1 : 0), due: most});

// the parts the container keeps (docker/stats.sh), what seeing to them is called
export const PARTS: Record<string, {label: string; done: string; ask: string}> = {
  blade: {label: 'Blades', done: 'Changed', ask: 'Blades changed? Their hours start again from 0.'},
  clean: {label: 'Cleaning', done: 'Cleaned', ask: 'Cleaned it? The hours start again from 0.'},
};

const partsUsed = (stats: Stats) => stats.parts.filter((p) => PARTS[p.key]).map((p) => partUse(stats, p));
export const dueParts = (stats: Stats) => partsUsed(stats).filter((p) => p.due);

// blade hours until the next part is due, 0 when one is, null without any
export function nextDue(stats: Stats): number | null {
  const left = partsUsed(stats).map((p) => Math.max(0, p.most - p.used));
  return left.length ? Math.min(...left) : null;
}

export const STATS_PATH = '/cgi-bin/stats';
const endpoint = () => apiBase() + STATS_PATH;

// what stats.get, stats.part_done and stats.part_due answer
type OsAmounts = {blade_s: number; mowed_m: number; driven_m: number; runs: number};
export interface OsStats {
  since: number;
  from: number;
  total: OsAmounts;
  hours: ({t: number} & OsAmounts)[];
  parts: {key: string; due_h: number; base_blade_s: number; done_at: number}[];
}

const amounts = (a: OsAmounts): Amounts => ({blade: a.blade_s, mowed: a.mowed_m, driven: a.driven_m, runs: a.runs});

export const fromOs = (r: OsStats): Stats => ({
  since: r.since,
  total: amounts(r.total),
  hours: r.hours.map((h) => ({t: h.t, ...amounts(h)})),
  parts: r.parts.map((p) => ({key: p.key, dueHours: p.due_h, baseBlade: p.base_blade_s, doneAt: p.done_at})),
});

// the hours the periods need from MowBite OS: since the week or the year began, whichever came first, a day more for
// the time zone. unix s
export const osFrom = (now = new Date()) => Math.floor(Math.min(periodStart('year', now), periodStart('week', now)) / 1000) - 86400;

const statsOnOs = async () => !!(await rpcMethods())?.has(RPC.statsGet);

// a change answers without the hours, so they're asked for again after it. hours false: none, the parts and totals only
async function askOs(change?: {method: string; params: object}, hours = true): Promise<Stats | null> {
  try {
    if (change) await callRpc(change.method, change.params);
    return fromOs(await callRpc<OsStats>(RPC.statsGet, {from: hours ? osFrom() : Math.floor(Date.now() / 1000)}));
  } catch {
    return null;
  }
}

async function ask(query = '', post = false): Promise<Stats | null> {
  try {
    const res = await containerFetch(endpoint() + query, {method: post ? 'POST' : 'GET', cache: 'no-store'});
    if (!res?.ok || !res.headers.get('content-type')?.includes('text/plain')) return null;
    return parseStats(await res.text());
  } catch {
    return null;
  }
}

// null: not served, an older container or MowBite not running as one, MowBite OS before stats.get. hours false: MowBite
// OS leaves them out (the container has them anyway)
export const loadStats = async (hours = true) => ((await statsOnOs()) ? askOs(undefined, hours) : ask());

// the part was seen to now: its blade hours start from 0
export const partDone = async (key: string) =>
  (await statsOnOs()) ? askOs({method: RPC.statsPartDone, params: {part: key}}) : ask(`?done=${encodeURIComponent(key)}`, true);

// after how many blade hours it's due again
export async function setPartDue(key: string, hours: number) {
  const h = Math.min(10000, Math.max(1, Math.round(hours)));
  return (await statsOnOs()) ? askOs({method: RPC.statsPartDue, params: {part: key, hours: h}}) : ask(`?due=${encodeURIComponent(key)}&h=${h}`, true);
}

// for the dashboard: the parts' blade hours, asked now and then (none while not enabled)
export function usePartHours(enabled: boolean): PartHours[] {
  const [parts, setParts] = useState<PartHours[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const get = () =>
      void loadStats(false).then((s) => {
        if (alive) setParts(s ? partsUsed(s) : []);
      });
    get();
    const every = setInterval(get, 10 * 60000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, [enabled]);
  return enabled ? parts : [];
}
