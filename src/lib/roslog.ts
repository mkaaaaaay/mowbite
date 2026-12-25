import type {MowerEvent} from './events';
import {dayPieces} from './dates';
import {apiBase, mowerFetch} from './mowers';
import {RPC} from './openmower';
import {callRpc, rpcMethods} from './rpc';
import {cgi, notThere} from './updates';

// the ros warnings and errors around a problem: what the mower has in memory (logs.recent, gone after it
// restarts) and what the container kept of it (docker/logkeeper.sh, 14 days)

export interface RosLogLine {
  level: 'WARN' | 'ERROR' | 'FATAL';
  t: number; // unix seconds
  text: string;
}

// the mower keeps this many in memory, all of them are asked for and cut to the moment here
export const CAPACITY = 1000;

// the time of the oldest log line there is, kept by the container or still in the mower's memory. null when there's
// no log at all. asked once per page, again when nothing came (no connection at the time)
let since: Promise<number | null> | null = null;
export function rosLogSince(): Promise<number | null> {
  const asking = (since ??= (async () => {
    const [stored, live] = await Promise.all([
      mowerFetch(`${apiBase()}/cgi-bin/roslog?oldest`, {cache: 'no-store'})
        .then(async (res) => (res.ok ? Number((await res.text()).trim()) || null : null))
        .catch(() => null),
      rpcMethods().then((m) =>
        m?.has(RPC.logs)
          ? callRpc(RPC.logs, {limit: CAPACITY})
              .then((a) => (Array.isArray(a) && typeof a[0]?.t === 'number' ? a[0].t : Date.now() / 1000))
              .catch(() => null)
          : null,
      ),
    ]);
    const times = [stored, live].filter((t): t is number => t !== null);
    return times.length ? Math.min(...times) : null;
  })());
  void asking.then((t) => t === null && since === asking && (since = null));
  return asking;
}

// "<unix time> <LEVEL> <node>: <message>" per line, as logkeeper.sh writes them
export function readKeptLog(text: string): RosLogLine[] {
  const out: RosLogLine[] = [];
  for (const line of text.split('\n')) {
    const m = line.match(/^([0-9.]+) (WARN|ERROR|FATAL) \/?(.*)$/);
    if (m) out.push({level: m[2] as RosLogLine['level'], t: Number(m[1]), text: m[3].replace(/^: /, '')});
  }
  return out;
}

// a line of logs.recent, the node without its slash
export interface RpcLogLine extends Omit<RosLogLine, 'text'> {
  node: string;
  msg: string;
}
// logs.recent answers [{t, level, node, msg}], oldest first
export function rpcLogLines(answer: unknown): RpcLogLine[] {
  if (!Array.isArray(answer)) return [];
  const out: RpcLogLine[] = [];
  for (const e of answer) {
    const level = String(e?.level ?? '').toUpperCase();
    if (typeof e?.t !== 'number') continue;
    if (level !== 'WARN' && level !== 'ERROR' && level !== 'FATAL') continue;
    out.push({level, t: e.t, node: typeof e.node === 'string' ? e.node.replace(/^\//, '') : '', msg: typeof e.msg === 'string' ? e.msg : ''});
  }
  return out;
}
export const readRpcLog = (answer: unknown, from: number, to: number): RosLogLine[] =>
  rpcLogLines(answer)
    .filter((l) => l.t >= from && l.t <= to)
    .map(({level, t, node, msg}) => ({level, t, text: node ? `${node}: ${msg}` : msg}));

// whether a warning or error the mower still has in memory says this, false on one without logs.recent
export async function rosLogHas(text: string): Promise<boolean> {
  if (!(await rpcMethods())?.has(RPC.logs)) return false;
  return readRpcLog(await callRpc(RPC.logs, {limit: CAPACITY}), 0, Infinity).some((l) => l.text.includes(text));
}

// two halves of a log, the kept lines and those still in memory: one is enough, an error only when both fail (the one
// that isn't "not on this mower" first)
export async function halves<A, B>(a: Promise<A>, b: Promise<B>): Promise<[A | null, B | null]> {
  const [x, y] = await Promise.allSettled([a, b]);
  if (x.status === 'rejected' && y.status === 'rejected') throw notThere(x.reason) ? y.reason : x.reason;
  return [x.status === 'fulfilled' ? x.value : null, y.status === 'fulfilled' ? y.value : null];
}

// what ros said in [from, to]: what the container kept, a day at a time, and what the mower still has in memory
export async function rosLog(from: number, to: number, signal?: AbortSignal): Promise<RosLogLine[]> {
  const [stored, live] = await halves(
    (async () => {
      const days: RosLogLine[][] = [];
      for (const [a, b] of dayPieces(from, to)) days.push(readKeptLog(await (await cgi(`/cgi-bin/roslog?t=${a}&before=0&after=${b - a}`, {signal})).text()));
      return days.flat();
    })(),
    callRpc(RPC.logs, {since: from, limit: CAPACITY}).then((a) => readRpcLog(a, from, to)),
  );
  return mergeRosLog(stored ?? [], live ?? []);
}

// what ros said from a bit before to a bit after the moment
export const rosLogAround = (t: number, before = 120, after = 60) => rosLog(t - before, t + after).catch((): RosLogLine[] => []);

// the kept lines and those still in memory: the newest minute isn't kept yet, older ones may be in both
export function mergeRosLog(stored: readonly RosLogLine[], live: readonly RosLogLine[]): RosLogLine[] {
  const seen = new Set<string>();
  return [...stored, ...live]
    .filter((l) => {
      const key = `${l.t} ${l.text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.t - b.t);
}

// mower_comms_v2 logs every change of the emergency stop's reasons as a warning, "Emergency reason changed from:
// 'LATCH' to: 'LATCH, COLLISION'", the clearing only as info, so it isn't kept. v1 mowers log it differently
const REASON_CHANGE = /Emergency reason changed from: '([A-Z_, ]*)' to: '([A-Z_, ]*)'/;

// the event comes a moment after the log line
const SINCE_SLACK = 5; // s

// when the emergency stop on now began by the mower's events (oldest first), undefined while they don't say
export function emergencySince(events: readonly MowerEvent[] | undefined): number | undefined {
  const last = events?.filter((e) => e.type === 'EMERGENCY').pop();
  return last?.emergency ? last.t : undefined;
}

// the reasons of the latest emergency stop in the lines (oldest first): all that came up since it began out of none,
// without LATCH, which only holds it until it's reset. since: when the one on now began (the mower's clock), lines from
// before belong to an earlier one. null when the lines don't say
export function emergencyReasons(lines: readonly RosLogLine[], since?: number): string[] | null {
  let reasons: Set<string> | null = null;
  for (const l of lines) {
    if (since !== undefined && l.t < since - SINCE_SLACK) continue;
    const m = l.text.match(REASON_CHANGE);
    if (!m) continue;
    if (!reasons || !m[1].trim()) reasons = new Set();
    for (const r of m[2].split(',').map((x) => x.trim())) if (r && r !== 'LATCH') reasons.add(r);
  }
  return reasons?.size ? [...reasons] : null;
}

// the same, but null unless the lines have it from its beginning on, out of none and with a reason: what came up before the
// first line, or a reason gone again before it was logged, isn't known otherwise. mower_comms_v2 logs a line where it reports
// the emergency, so the last one to begin is the one on now
export function reasonsFromStart(lines: readonly RosLogLine[]): string[] | null {
  const from = lines.findLastIndex((l) => l.text.match(REASON_CHANGE)?.[1].trim() === '');
  if (from < 0 || !emergencyReasons(lines.slice(from, from + 1))) return null;
  return emergencyReasons(lines.slice(from));
}
