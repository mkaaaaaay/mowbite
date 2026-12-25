import {readPaths} from './areaPlan';
import {savePlannerSettings, type PlannerSetting} from './mowerBody';
import {RPC} from './openmower';
import type {PlanPath} from './planProgress';
import {callCommand, callRpc, rpcMethods} from './rpc';
import {saveSettings, settingsStore, type Settings} from './settings';

// the leftovers mowed by themselves with a planner that has the switch: its own setting, or the container's switched on
// before the planner could, which still sends the mower out until the planner's switch is used. one the planner doesn't
// let be set (MowBite OS decides it) is as the planner says
export const leftoversOn = (planner: PlannerSetting, settings: Settings) =>
  planner.value === true || (planner.settable !== false && !!settings.leftovers?.auto);

// the planner's switch: the container's own goes off first, both would send the mower out
export function setLeftoversAuto(on: boolean) {
  const cur = settingsStore.snapshot();
  if (cur.leftovers?.auto) saveSettings({...cur, leftovers: {...cur.leftovers, auto: false}});
  return savePlannerSettings({leftovers_auto: on});
}

// What a finished mow's real track left unmowed, from the MowBite Planner on the mower (planner.leftovers): for
// every active mowing area the passes over the pieces left, how much that is, and nothing where there's nothing to
// do. Armed, the planner gives the mower those passes in place of the plans on the next start for 15 minutes, so
// the mower is started the usual way right after. A job that isn't finished (the latest track, or one by its id)
// is taken as it is

export interface AreaLeftovers {
  id: string;
  m2: number;
  pieces: number;
  passes: number;
  // how much of it the blade went over on that mow (%, down to 0.1), from planner interface 8 on
  mowedPct?: number;
  // why there's nothing to drive, when the planner says
  message?: string;
  // most_left: hardly mowed by that mow, left out of the leftovers. nothing_left: nothing the mower gets to
  reason?: string;
}

export interface Leftovers {
  areas: AreaLeftovers[];
  m2: number;
  passes: number;
  // seconds the mower still takes the passes in place of the plans, 0 when not armed
  armed: number;
  // the track file it looked at
  file?: string;
}

type Answer = {
  file?: unknown;
  armed?: unknown;
  areas?: Record<
    string,
    {paths?: unknown; left_m2?: unknown; mowed_pct?: unknown; message?: unknown; reason?: unknown; stats?: {leftovers?: {left_m2?: unknown; pieces?: unknown; passes?: unknown}} | null}
  >;
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function readLeftovers(answer: Answer): Leftovers {
  const areas = Object.entries(answer.areas ?? {}).map(([id, a]): AreaLeftovers => {
    const st = a?.stats?.leftovers ?? null;
    const paths = Array.isArray(a?.paths) ? a.paths.length : 0;
    const message = typeof a?.message === 'string' && a.message ? a.message : undefined;
    const reason = typeof a?.reason === 'string' && a.reason ? a.reason : undefined;
    const pct = a?.mowed_pct;
    return {
      id,
      m2: num(st?.left_m2 ?? a?.left_m2),
      pieces: num(st?.pieces),
      passes: num(st?.passes) || paths,
      ...(typeof pct === 'number' && pct >= 0 && pct <= 100 ? {mowedPct: pct} : {}),
      ...(message ? {message} : {}),
      ...(reason ? {reason} : {}),
    };
  });
  return {
    areas,
    // what there are passes for: an area with a message (most of it left, nothing to do) doesn't count
    m2: areas.reduce((s, a) => s + (a.passes > 0 ? a.m2 : 0), 0),
    passes: areas.reduce((s, a) => s + a.passes, 0),
    armed: Math.max(0, num(answer.armed)),
    ...(typeof answer.file === 'string' ? {file: answer.file} : {}),
  };
}

// armed from the card while it was gone (the page left, the connection lost), not started: the card says so again until
// the planner lets them go. per mow (jobId), null: nothing armed any more
let armedAway: {jobId?: string; found: Leftovers; until: number} | null = null;
export function keepArmed(jobId: string | undefined, found: Leftovers | null, now = Date.now() / 1000) {
  armedAway = found ? {jobId, found, until: now + found.armed} : null;
}
export function stillArmed(jobId: string | undefined, now = Date.now() / 1000): {found: Leftovers; seconds: number} | null {
  return armedAway && armedAway.jobId === jobId && armedAway.until > now ? {found: armedAway.found, seconds: armedAway.until - now} : null;
}

// the start after the planner armed the leftovers (kept armed until the mower is seen mowing): not when the card is gone or the request called off meanwhile (the
// planner keeps them ready for a while, the card says so again) and not offline (the start would be dropped without a word)
export function startArmed(
  jobId: string | undefined,
  armed: Leftovers,
  {gone, connected, start}: {gone: () => boolean; connected: () => boolean; start: () => void},
): 'away' | 'offline' | 'started' {
  if (gone()) {
    keepArmed(jobId, armed);
    return 'away';
  }
  if (!connected()) return 'offline';
  start();
  keepArmed(jobId, armed);
  return 'started';
}

// a start the mower didn't take within this long (s): the card says so, with what's still armed
export const START_WAIT_S = 30;
// the card after its start: once the mower is seen mowing it's gone, else notStarted gets what's still armed then.
// returns the call-off
export function watchStart(jobId: string | undefined, notStarted: (away: {found: Leftovers; seconds: number} | null) => void): () => void {
  const t = setTimeout(() => notStarted(stillArmed(jobId)), START_WAIT_S * 1000);
  return () => clearTimeout(t);
}

// null when the mower has no MowBite Planner that knows it. Planning every area takes the mower a while. arming goes out
// only while connected, a later one would leave the next start just the leftovers
export async function askLeftovers(req: {jobId?: string; arm?: boolean} = {}): Promise<Leftovers | null> {
  const known = await rpcMethods();
  if (known && !known.has(RPC.plannerLeftovers)) return null;
  const params: Record<string, unknown> = {};
  if (req.jobId) params.job_id = req.jobId;
  if (req.arm) params.arm = true;
  return readLeftovers(await (req.arm ? callCommand<Answer> : callRpc<Answer>)(RPC.plannerLeftovers, params, 180000));
}

// the areas the MowBite Planner gave mower_logic the leftover passes for in place of their plans: it logs that when it
// hands them out ("area <id>, the leftovers: …"), arming them alone doesn't say they're driven
export function leftoverAreas(lines: readonly {msg: string}[]): Set<string> {
  return new Set(lines.flatMap((l) => /area (\S+), the leftovers:/.exec(l.msg)?.[1] ?? []));
}

// whether the mower got the leftover passes for an area it started on at `since` (unix s): the planner's lines from a
// moment before, mower_logic fetches the plan right before it starts the area. once known it isn't asked again
const handedOut = new Map<string, Promise<boolean>>();
export function leftoversHandedOut(areaId: string, since: number): Promise<boolean> {
  const key = `${areaId} ${since}`;
  let p = handedOut.get(key);
  if (!p) {
    p = (async () => {
      if (!(await rpcMethods())?.has(RPC.plannerLog)) return false;
      const a = await callRpc<{lines?: {msg: string}[]}>(RPC.plannerLog, {since: since - 10}, 20000);
      return leftoverAreas(a?.lines ?? []).has(areaId);
    })();
    handedOut.set(key, p);
    const asked = p;
    // a no right after the start may only be early, a failed answer isn't kept
    asked.then(
      (yes) => !yes && Date.now() / 1000 - since < 120 && handedOut.delete(key),
      () => handedOut.delete(key),
    );
  }
  return p;
}

// the leftover passes of one area as the planner gave them to mower_logic for the leftovers of `jobId`, worked out
// again from the same track, map and settings: current_path counts these. null when there are none (or no planner)
const passes = new Map<string, Promise<PlanPath[] | null>>();
export function leftoverPaths(jobId: string, areaId: string): Promise<PlanPath[] | null> {
  const key = `${jobId} ${areaId}`;
  let p = passes.get(key);
  if (!p) {
    p = (async () => {
      if ((await rpcMethods())?.has(RPC.plannerLeftovers) === false) return null;
      const a = await callRpc<{areas?: Record<string, Parameters<typeof readPaths>[0]>}>(
        RPC.plannerLeftovers,
        {job_id: jobId, area_id: areaId},
        180000,
      );
      const area = a?.areas?.[areaId];
      const paths = area ? readPaths(area) : [];
      return paths.length ? paths : null;
    })();
    passes.set(key, p);
    p.catch(() => passes.delete(key));
  }
  return p;
}
