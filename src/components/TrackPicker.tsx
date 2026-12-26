'use client';

import type {JobInfo, TrackSegment} from '@/hooks/useMowHistory';
import {useDragScroll} from '@/hooks/useDragScroll';
import {clock, dayKey, dayLabel} from '@/lib/dates';
import {RECENT_TRIPS, setWholeJob, useShownTrips} from '@/hooks/useMowerTrack';
import {useMemo, useState} from 'react';
import styles from './TrackPicker.module.css';
import {tr, useLang} from '@/lib/i18n';

function length(points: [number, number][]) {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return m;
}

// live trail or one recorded job, days as chips and the jobs of a day as times
export default function TrackPicker({
  jobs,
  selected,
  segments,
  onSelect,
  onClearLive,
  lastRun,
}: {
  jobs: JobInfo[];
  selected: string | null;
  segments: TrackSegment[] | null | undefined;
  onSelect: (jobId: string | null) => void;
  // shown with the live trail when there's something to clear
  onClearLive?: () => void;
  // the live trail is the last run, none runs now: when it started (unix seconds)
  lastRun?: number | null;
}) {
  useLang();
  const trips = useShownTrips();
  // the page draws again with every bit of the live track, the days only change with the jobs
  const days = useMemo(() => {
    const list: {key: string; date: Date; jobs: JobInfo[]}[] = [];
    for (const j of jobs) {
      const date = new Date(j.timestamp * 1000);
      const key = dayKey(date);
      const last = list[list.length - 1];
      if (last?.key === key) last.jobs.push(j);
      else list.push({key, date, jobs: [j]});
    }
    return list;
  }, [jobs]);

  const selectedDay = days.find((d) => d.jobs.some((j) => j.job_id === selected))?.key ?? null;
  const daysRef = useDragScroll<HTMLDivElement>();
  const [openDay, setOpenDay] = useState<string | null>(selectedDay);
  const day = days.find((d) => d.key === (openDay ?? selectedDay));

  const mowed = segments?.filter((s) => s.attributes.blades).reduce((m, s) => m + length(s.points), 0);
  const driven = segments?.filter((s) => !s.attributes.blades).reduce((m, s) => m + length(s.points), 0);

  return (
    <div className={styles.picker}>
      <span className={styles.title}>{tr('Track')}</span>
      <div className={styles.days} ref={daysRef}>
        <button
          className={selected === null ? styles.on : undefined}
          onClick={() => {
            setOpenDay(null);
            onSelect(null);
          }}
        >
          {tr('Live')}
        </button>
        {days.map((d) => (
          <button
            key={d.key}
            className={d.key === (openDay ?? selectedDay) ? styles.on : d.key === selectedDay ? styles.half : undefined}
            onClick={() => {
              setOpenDay(d.key);
              if (d.jobs.length === 1) onSelect(d.jobs[0].job_id);
            }}
          >
            {dayLabel(d.date)}
          </button>
        ))}
      </div>

      {day && day.jobs.length > 1 && (
        <div className={styles.times}>
          {day.jobs.map((j) => (
            <button key={j.job_id} className={j.job_id === selected ? styles.on : undefined} onClick={() => onSelect(j.job_id)}>
              {clock(j.timestamp)}
            </button>
          ))}
        </div>
      )}

      {selected === null && lastRun && (
        <span className={styles.info}>
          {tr('Shows the last mow ({when}) until the next one starts.', {
            when: `${dayLabel(new Date(lastRun * 1000))}, ${clock(lastRun)}`,
          })}
        </span>
      )}

      {selected === null && trips.shown.length > 0 && (
        <span className={styles.info}>{tr('Earlier trips of this mow lie faded under the track.')}</span>
      )}

      {selected === null && trips.older > 0 && (
        <button className={styles.clear} data-flat aria-pressed={trips.whole} onClick={() => setWholeJob(!trips.whole)}>
          {trips.whole
            ? tr('Only the trips of the last {days} days', {days: RECENT_TRIPS / 86400})
            : tr('Whole mow ({n} older trips)', {n: trips.older})}
        </button>
      )}

      {selected === null && onClearLive && (
        <button className={styles.clear} data-flat onClick={onClearLive} title={tr('Only hides the track here, the mower keeps the recording.')}>
          {tr('Clear live track')}
        </button>
      )}

      {selected && (
        <span className={styles.info}>
          {segments === null || segments === undefined
            ? tr('loading…')
            : tr('{mowed} m mowed, {driven} m driven without the blade', {mowed: Math.round(mowed ?? 0), driven: Math.round(driven ?? 0)})}
        </span>
      )}
    </div>
  );
}
