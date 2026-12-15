'use client';

import {DRIVING, useMowerStateValue} from '@/hooks/useMowerState';
import {useTrailJob, useTrailJobStart} from '@/hooks/useMowerTrack';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {parseEvent} from '@/lib/events';
import {onTopic} from '@/lib/mqttClient';
import {
  forgetPhotos,
  loadObstacles,
  lostSince,
  mergeObstacles,
  sameObstacles,
  seenOnJob,
  SIGHT_LOST_MS,
  detectionGone,
  sightLost,
  sinceOf,
  withoutObstacle,
  type Obstacle,
  type ObstacleList,
} from '@/lib/obstacles';
import {RPC, TOPIC} from '@/lib/openmower';
import {onMethodsChanged} from '@/lib/rpc';
import {useEffect, useMemo, useState, useSyncExternalStore} from 'react';

// the obstacles the mower's sensors saw, for all who show them: the whole list once, then the ones seen since at each
// OBSTACLE_SEEN and every 10 s while the mower drives (a missed event), cleared at OBSTACLES_CLEARED. a circle it
// drives around ends without an event: while one is shown, at OBSTACLE_AVOIDED and when it stops driving, the whole
// list. without vision.obstacles.* in the methods the list goes and the sensors count as without sight, it's read again once
// they're back
export type ObstacleHead = Omit<ObstacleList, 'obstacles'>;
interface State {
  obstacles?: Obstacle[];
  head?: ObstacleHead;
  // since when the sensors don't see, by this app's clock
  lostAt?: number;
}

const POLL_MS = 10000;
let now: State = {};
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  now = {...now, ...next};
  if ('head' in next) now.lostAt = lostSince(now.head?.sight, now.lostAt, Date.now());
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

// a whole read or a clear makes older answers stale: one asked before it could bring back what's gone
let generation = 0;
const circles = () => !!now.obstacles?.some((o) => o.keep_out_r);
function read(whole = !now.obstacles || circles()) {
  const n = whole ? ++generation : generation;
  loadObstacles(whole ? undefined : sinceOf(now.obstacles!)).then(
    ({obstacles, ...head}) => {
      if (n !== generation) return;
      const list = mergeObstacles(whole ? [] : now.obstacles!, Array.isArray(obstacles) ? obstacles : []);
      // (each answer to since has the newest again: the same list and head draw nothing anew)
      const same = now.obstacles && sameObstacles(now.obstacles, list) && JSON.stringify(now.head) === JSON.stringify(head);
      if (!same) set({head, obstacles: list});
    },
    () => {},
  );
}

// gone on the mower: from here too, whoever cleared it, with their photos
export function forget(id: number | null) {
  generation++;
  if (!now.obstacles) return;
  forgetPhotos(now.obstacles, id);
  set({obstacles: withoutObstacle(now.obstacles, id)});
}

let started = false;
function start() {
  if (started) return;
  started = true;
  onTopic(TOPIC.events, (payload) => {
    const text = payload.toString();
    if (!text.includes('OBSTACLE')) return;
    const e = parseEvent(text);
    if (e?.type === 'OBSTACLE_SEEN') read();
    else if (e?.type === 'OBSTACLE_AVOIDED') read(true);
    else if (e?.type === 'OBSTACLES_CLEARED') forget(e.obstacle_id ?? null);
    else if (e?.type === 'OBSTACLE_SIGHT' && now.head)
      set({head: {...now.head, sight: e.ok ? {ok: true, reason: null} : {ok: false, reason: e.reason ?? null, source: e.source}}});
  });
  onMethodsChanged((m) => {
    if (m && !m.has(RPC.obstaclesList)) {
      generation++;
      set({obstacles: undefined, head: detectionGone(now.head)});
    } else read(true);
  });
  read(true);
}

// one timer for all that show them while the mower drives
let pollers = 0;
let timer: ReturnType<typeof setInterval> | undefined;
function poll() {
  if (pollers++ === 0) timer = setInterval(() => read(), POLL_MS);
  return () => {
    if (--pollers > 0) return;
    clearInterval(timer);
    if (circles()) read(true);
  };
}

// on: the mower has an obstacle sensor (vision.obstacles.* in rpc.methods)
export function useObstacles() {
  const methods = useRpcMethods();
  const driving = useMowerStateValue((l) => DRIVING.has(l.state?.current_state ?? ''));
  const on = !!methods?.has(RPC.obstaclesList);
  const s = useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  );
  useEffect(() => {
    if (on) start();
  }, [on]);
  useEffect(() => (on && driving ? poll() : undefined), [on, driving]);
  return {on, obstacles: on ? s.obstacles : undefined, head: on ? s.head : undefined};
}

// only what the list says about the sensors (levels, sight), without its polling while the mower drives
export function useObstacleHead() {
  const on = !!useRpcMethods()?.has(RPC.obstaclesList);
  const head = useSyncExternalStore(
    subscribe,
    () => now.head,
    () => now.head,
  );
  useEffect(() => {
    if (on) start();
  }, [on]);
  return on ? head : undefined;
}

// the entries of the job the trail shows
export function useJobObstacles() {
  const all = useObstacles().obstacles;
  const job = useTrailJob();
  const start = useTrailJobStart();
  return useMemo(() => seenOnJob(all, job, start), [all, job, start]);
}

// the sensors' sight once it's been gone for a few seconds, with obstacle_mode not off; undefined while they see
export function useSightLost() {
  // (the head stays after the detection is gone, as without sight)
  useObstacles();
  const head = useSyncExternalStore(
    subscribe,
    () => now.head,
    () => now.head,
  );
  const lostAt = useSyncExternalStore(
    subscribe,
    () => now.lostAt,
    () => now.lostAt,
  );
  const [, tick] = useState(0);
  const waiting = !!head && lostAt !== undefined;
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => tick((x) => x + 1), Math.max(0, lostAt! + SIGHT_LOST_MS - Date.now()));
    return () => clearTimeout(t);
  }, [waiting, lostAt]);
  // eslint-disable-next-line react-hooks/purity -- the timer above draws it again once the time is over
  return sightLost(head, lostAt, Date.now());
}
