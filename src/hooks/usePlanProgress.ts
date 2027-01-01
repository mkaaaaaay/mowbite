'use client';

import {mowerPaths, planRefusal} from '@/lib/areaPlan';
import type {MowerEvent} from '@/lib/events';
import {eventsOfDay, fileDay, historyDays} from '@/lib/history';
import {leftoverPaths} from '@/lib/leftovers';
import {bladeSeconds, jobDays, saveRate, savedRate, splitPlan, withDaysBefore, type PlanPath, type PlanProgress} from '@/lib/planProgress';
import {useEffect, useMemo, useState} from 'react';
import {useLeftoversSource} from './useLeftoversBefore';
import {useLeftoverRun} from './useLeftoverRun';
import type {MowerMap} from './useMowerMap';
import type {MowerState} from './useMowerState';
import {useRunningJob} from './useMowerTrack';

// no plan or none in time (the planner busy, the connection gone): asked again this long after
const PLAN_AGAIN_MS = 60000;

// how far the mower got with the area it's mowing, when it can hand out its plan (planner.plan or mowing.plan).
// events: the day's, for the time left (without them none). leftovers: it drives the leftover passes of the last mow
// in place of the plan, the progress is along those then (the planner works them out again), none when it can't
export function usePlanProgress(
  state: MowerState | null,
  map: MowerMap | null,
  events: MowerEvent[] | undefined,
): (PlanProgress & {areaId: string; secondsLeft: number | null; leftovers?: true}) | null {
  // current_area counts the mowing areas in map order, inactive ones included. paused it keeps the area and the path
  const areaId =
    (state?.current_state === 'MOWING' || state?.current_state === 'PAUSED') && map && (state.current_area ?? -1) >= 0
      ? map.areas.filter((a) => a.properties.type === 'mow')[state.current_area!]?.id
      : undefined;
  // checked every 10 s while timed
  const [now, setNow] = useState(() => Date.now() / 1000);
  const timed = !!areaId && !!events;
  useEffect(() => {
    if (!timed) return;
    const every = setInterval(() => setNow(Date.now() / 1000), 10000);
    return () => clearInterval(every);
  }, [timed]);
  // a job going on from days before: its events from then count too (when it started on the area, the blade time)
  const today = fileDay(new Date(now * 1000));
  const [daysBack, setDaysBack] = useState<{today: string; events: MowerEvent[]} | null>(null);
  useEffect(() => {
    if (!timed) return;
    let alive = true;
    historyDays()
      .then((files) => jobDays(today, async (day) => (await eventsOfDay(files, day)).events))
      .then(
        (events) => alive && setDaysBack({today, events}),
        () => alive && setDaysBack({today, events: []}),
      );
    return () => {
      alive = false;
    };
  }, [timed, today]);
  const before = daysBack?.today === today ? daysBack.events : null;
  const running = useRunningJob();
  const jobEvents = useMemo(() => events && withDaysBefore(before ?? [], events, running), [events, before, running]);
  const leftovers = useLeftoverRun(areaId, jobEvents);
  // when it started on the area: its plan is from then
  const since = areaId ? jobEvents?.filter((e) => e.type === 'AREA' && e.area_id === areaId).pop()?.t : undefined;
  // the mow they're the leftovers of
  const source = useLeftoversSource(leftovers);
  const [plan, setPlan] = useState<{areaId: string; paths: PlanPath[]; leftovers: boolean} | null>(null);

  useEffect(() => {
    if (!areaId || !map || (leftovers && !source)) return;
    let gone = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      void (leftovers ? leftoverPaths(source!, areaId) : mowerPaths(areaId, map, since))
        // (the planner's no stays one)
        .then((paths) => ({paths, open: !paths}), (e: unknown) => ({paths: null, open: !planRefusal(e)}))
        .then(({paths, open}) => {
          if (gone) return;
          setPlan(paths && {areaId, paths, leftovers});
          if (open) again = setTimeout(ask, PLAN_AGAIN_MS);
        });
    ask();
    return () => {
      gone = true;
      clearTimeout(again);
    };
    // again when the map changes, the plan might have too
  }, [areaId, map, leftovers, source, since]);

  const path = state?.current_path ?? -1;
  const pose = state?.current_path_index ?? 0;
  // by content: every robot_state brings new arrays, the plan is split again only when they change
  const outKey = JSON.stringify([state?.left_out ?? [], state?.retry ?? null]);
  const [leftOut, retry] = useMemo(() => JSON.parse(outKey) as [NonNullable<MowerState['left_out']>, MowerState['retry']], [outKey]);
  const progress = useMemo(
    () =>
      areaId && plan?.areaId === areaId && plan.leftovers === leftovers && path >= 0
        ? splitPlan(plan.paths, path, pose, leftovers ? [] : leftOut, retry)
        : null,
    [areaId, plan, leftovers, path, pose, leftOut, retry],
  );

  // time left from how fast the plan got done while the blades ran in this area (event history), the same on every
  // device, once the days before are there. a rate from a good while of mowing is kept for the editor
  const seconds = areaId && jobEvents && before ? bladeSeconds(jobEvents, areaId, now) : 0;
  const rate = !leftovers && progress && seconds > 60 && progress.doneLength > 5 ? progress.doneLength / seconds : null;
  useEffect(() => {
    if (rate && seconds > 600) saveRate(rate);
  }, [rate, seconds]);

  return useMemo(() => {
    if (!areaId) return null;
    if (leftovers && !progress) return {done: [], todo: [], doneLength: 0, todoLength: 0, unmowedLength: 0, fraction: 0, areaId, secondsLeft: null, leftovers: true};
    if (!progress) return null;
    const r = rate ?? savedRate();
    return {...progress, areaId, secondsLeft: r ? (progress.todoLength - progress.unmowedLength) / r : null, ...(leftovers ? {leftovers: true as const} : {})};
  }, [progress, rate, areaId, leftovers]);
}
