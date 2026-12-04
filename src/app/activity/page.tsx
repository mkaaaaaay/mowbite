'use client';

import {TitleMark} from '@/components/Logo';
import {TitleRow} from '@/components/TopWeather';
import {clock, dayKey, dayLabel, duration, parseDay} from '@/lib/dates';
import {ParamFix} from '@/components/MowerParamSettings';
import {describe, eventSource, explain, groupRuns, isReasonCode, noteworthy, rawLine, OUTCOMES, withState, type Entry, type MowerEvent, type Run} from '@/lib/events';
import {useDragScroll} from '@/hooks/useDragScroll';
import {eventsOfDay, historyDays, localDays, onEventsDeleted, type DayEvents} from '@/lib/history';
import {useMowbiteOs, useOpenMower} from '@/lib/mowerOs';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {RosLogAround} from '@/components/RosLog';
import {Blackbox, IncidentOf} from '@/components/Incidents';
import {GpsAround} from '@/components/GpsLog';
import {SupportButton} from '@/components/SupportPackage';
import MowingStats from '@/components/MowingStats';
import StopBook from '@/components/StopBook';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {Suspense, useEffect, useRef, useState} from 'react';
import styles from './page.module.css';
import {fmt, tr, useLang} from '@/lib/i18n';
import {PARAM, PATHS} from '@/lib/openmower';
import {numParam, useMowerParams} from '@/hooks/useMowerParams';
import {cachedScheduleLog, loadScheduleLog, startedBy, type LogEntry} from '@/lib/schedule';


// newest first like the runs, the state each one came in is worked out in time order first. progress: only what
// happened, without the problems
function Timeline({events, progress = false}: {events: MowerEvent[]; progress?: boolean}) {
  const os = useMowbiteOs();
  return (
    <ol className={styles.timeline}>
      {withState(events).reverse().map(({event, state}) => {
        const {text, severity} = describe(event, state, os);
        if (progress && severity !== 'info') return null;
        return (
          <li key={event.id} className={styles[severity]}>
            <span className={styles.time}>{clock(event.t, true)}</span>
            <span>{text}</span>
          </li>
        );
      })}
    </ol>
  );
}

// the events carry a position, so we can at least tell whether it moved and whether gps was there
function problemFacts(run: Run, e: MowerEvent, next?: Run): string[] {
  const facts: string[] = [];
  const first = run.events[0];
  if (e.x !== undefined && first.x !== undefined && e.y !== undefined && first.y !== undefined) {
    const d = Math.hypot(e.x - first.x, e.y - first.y);
    facts.push(d < 0.1 ? tr("Hadn't moved ({cm} cm)", {cm: Math.round(d * 100)}) : tr('{m} m from where the run started', {m: fmt(d, 1)}));
  }
  const gps = run.events.filter((g) => g.type === 'GPS' && g.t <= e.t).pop();
  facts.push(gps ? (gps.available ? tr('GPS fix') : tr('no GPS fix')) : tr('GPS still off'));
  if (e.type === 'UNDOCKING_FAILED' && next && next.start - e.t < 600) {
    const worked = next.outcome !== 'undock_failed';
    const gap = next.start - e.t;
    const after = gap < 60 ? `${Math.round(gap)} s` : duration(gap);
    facts.push(worked ? tr('Tried again {time} later, that worked', {time: after}) : tr('Tried again {time} later, failed again', {time: after}));
  }
  return facts;
}


function RawEntry({event, file, line}: {event: MowerEvent; file: string; line: number}) {
  const src = eventSource(event, useOpenMower());
  return (
    <div className={styles.raw}>
      <div className={styles.dim}>
        {file}
        {line > 0 && tr(', line {n}', {n: line})}
      </div>
      <code>{rawLine(event)}</code>
      {src && (
        <div className={styles.dim}>
          {tr('Written by')}{' '}
          <a href={src.url} target="_blank" rel="noreferrer">
            open_mower_ros/{src.file.split('/').pop()}
          </a>
          {src.log && (
            <>
              , {tr('ROS log')}: <code>{src.log}</code>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// the settings of the mower that have to do with a problem, to change them where it shows
const FIXES: Record<string, string[]> = {
  GPS: ['gps_timeout', 'max_position_accuracy'],
  DOCKING_RETRY: ['docking_approach_distance', 'docking_retry_count'],
  DOCKING_FAILED: ['docking_approach_distance', 'docking_retry_count'],
  UNDOCKING_FAILED: ['undock_distance'],
};
// MowBite OS's own reasons in them (no charge current, no position) and a planner without a way aren't helped by those
const fixes = (e: MowerEvent) => (/^DOCKING_/.test(e.type) && (isReasonCode(e.reason) || e.cause) ? [] : (FIXES[e.type] ?? []));

// day: all events of the day (an incident's INCIDENT can come right after its run ended) and the file each came from
function ProblemItem({run, next, event, state, day}: {run: Run; next?: Run; event: MowerEvent; state?: string; day: DayEvents}) {
  const [raw, setRaw] = useState(false);
  // folded to its time and what happened, the rest on a tap
  const [open, setOpen] = useState(false);
  const os = useMowbiteOs();
  const {text, severity} = describe(event, state, os);
  const params = useMowerParams();
  const hint = explain(event, state, numParam(params, PARAM.mowerLogic('gps_timeout')), os);
  return (
    <li className={styles[severity]}>
      <div className={styles.problemHead} onClick={() => setOpen(!open)} role="button" aria-expanded={open}>
        <span className={styles.time}>{clock(event.t, true)}</span>
        <strong>{text}</strong>
        <span className={[styles.problemChevron, open ? styles.problemOpen : ''].join(' ')} aria-hidden="true">
          ›
        </span>
      </div>
      {open && (
        <>
          {hint && <p>{hint}</p>}
          <p className={styles.facts}>{problemFacts(run, event, next).join(' · ')}</p>
          <div className={styles.problemActions}>
            {event.x !== undefined && event.y !== undefined && (
              <Link
                className={styles.onMap}
                href={
                  `/map?at=${event.x.toFixed(2)},${event.y.toFixed(2)}` +
                  (run.jobId ? `&job=${run.jobId}` : '') +
                  `&msg=${encodeURIComponent(`${clock(event.t, true)} ${text}`)}`
                }
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" />
                  <circle cx="12" cy="9.5" r="2.5" />
                </svg>
                {tr('Show on map')}
              </Link>
            )}
            <button className={styles.rawToggle} onClick={() => setRaw(!raw)}>
              {raw ? tr('Hide raw data') : tr('Show raw data')}
            </button>
            <GpsAround t={event.t} limit={numParam(params, PARAM.maxPositionAccuracy, os)} />
            <RosLogAround t={event.t} />
            <IncidentOf event={event} events={day.events} />
          </div>
          {raw && <RawEntry event={event} file={`${PATHS.eventHistory}${day.where.get(event.id)?.file ?? ''}`} line={day.where.get(event.id)?.line ?? 0} />}
          {/* when it keeps happening: the settings that help, last */}
          <ParamFix keys={fixes(event)} />
        </>
      )}
    </li>
  );
}

function Problems({run, next, day}: {run: Run; next?: Run; day: DayEvents}) {
  const os = useMowbiteOs();
  const list = withState(run.events)
    .filter(({event, state}) => noteworthy(event, state, os))
    .reverse();
  if (!list.length) return null;
  return (
    <ul className={styles.problemList}>
      {list.map(({event, state}) => (
        <ProblemItem
          key={event.id}
          run={run}
          next={next}
          event={event}
          state={state}
          day={day}
        />
      ))}
    </ul>
  );
}

// progress: the run's course right away instead of its problems
// linked: picked on the dashboard, opened and scrolled to
function RunCard({
  run,
  next,
  day,
  progress,
  linked,
  by,
}: {
  run: Run;
  next?: Run;
  day: DayEvents;
  progress: boolean;
  linked: boolean;
  by: string | null;
}) {
  const [open, setOpen] = useState(linked);
  const outcome = OUTCOMES[run.outcome];
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!linked) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current?.scrollIntoView({block: 'start', behavior: still ? 'auto' : 'smooth'});
  }, [linked]);
  return (
    <article ref={ref} className={[styles.run, styles[`tone-${outcome.tone}`], linked ? styles.linked : ''].join(' ')}>
      <header onClick={() => setOpen(!open)}>
        <div className={styles.runTime}>
          <strong>
            {clock(run.start)} – {clock(run.end)}
          </strong>
          {/* the minutes between the two times shown, not rounded on its own */}
          <span className={styles.dim}>{duration(Math.floor(run.end / 60) * 60 - Math.floor(run.start / 60) * 60)}</span>
        </div>
        <span className={styles.badge}>{tr(outcome.label)}</span>
      </header>

      <div className={styles.runFacts}>
        {run.areas.map((a) => (
          <span key={a} className={styles.area}>
            {a}
          </span>
        ))}
        {run.bladeSeconds > 0 && <span className={styles.dim}>{tr('mowed {time}', {time: duration(run.bladeSeconds)})}</span>}
        {by && <span className={styles.dim}>{tr(by)}</span>}
      </div>

      {progress ? <Timeline events={run.events} progress /> : <Problems run={run} next={next} day={day} />}

      <div className={styles.runActions}>
        {!progress && <button onClick={() => setOpen(!open)}>{open ? tr('Hide details') : tr('Details')}</button>}
        {run.jobId && <Link href={`/map?job=${run.jobId}`}>{tr('Show track')}</Link>}
        <SupportButton run={run} label={tr('Support package')} />
      </div>

      {open && !progress && <Timeline events={run.events} />}
    </article>
  );
}

// what was loaded before, shown right away when the page is opened again
let cachedFiles: string[] = [];
let cachedDays: string[] | null = null;
const cachedEvents = new Map<string, DayEvents>();
onEventsDeleted(() => {
  cachedFiles = [];
  cachedDays = null;
  cachedEvents.clear();
});

// ?day=20261102&run=<id of its first event>: a run picked on the dashboard, its day shown and the run opened.
// useSearchParams needs a suspense boundary in a static export
export default function ActivityPage() {
  return (
    <Suspense>
      <Activity />
    </Suspense>
  );
}

function Activity() {
  useLang();
  const connected = useMowerStateValue((l) => l.connected);
  const search = useSearchParams();
  const linkedDay = search.get('day');
  const linkedRun = search.get('run');
  const [days, setDays] = useState<string[] | null>(cachedDays);
  const [day, setDay] = useState<string | null>(null);
  // the events of a day as loaded, shown only for that day
  const [kept, setKept] = useState<{day: string; data: DayEvents} | null>(() => {
    const d = linkedDay ?? cachedDays?.[0];
    const data = d ? cachedEvents.get(d) : undefined;
    return d && data ? {day: d, data} : null;
  });
  // all, only the problems, or only what happened (areas started and done) without them
  const [filter, setFilter] = useState<'all' | 'problems' | 'progress'>('all');
  const [failed, setFailed] = useState(false);
  const daysRef = useDragScroll<HTMLDivElement>();

  useEffect(() => {
    historyDays().then(
      (files) => {
        cachedFiles = files;
        cachedDays = localDays(files);
        setDays(cachedDays);
        // the linked day, else the newest, kept while the page is open
        setDay((d) => d ?? (linkedDay && cachedDays?.includes(linkedDay) ? linkedDay : cachedDays?.[0]) ?? null);
      },
      () => setFailed(true),
    );
  }, [linkedDay]);

  // the linked day once the days are known (its file is found by them)
  const shown = day ?? (linkedDay && days?.includes(linkedDay) ? linkedDay : days?.[0]) ?? null;
  const isToday = !!shown && dayKey(parseDay(shown)) === dayKey(new Date());
  const loaded = kept && kept.day === shown ? kept.data : null;
  const events = loaded?.events ?? null;
  // MowBite OS doesn't dock yet, a run ends idle on the lawn
  const os = useMowbiteOs();
  // who started a run, as far as the schedule's log knows
  const [scheduleLog, setScheduleLog] = useState<LogEntry[]>(() => cachedScheduleLog() ?? []);
  useEffect(() => void loadScheduleLog().then(setScheduleLog), []);

  useEffect(() => {
    if (!shown) return;
    let alive = true;
    const load = async () => {
      // today: a new file day can begin meanwhile (a new day in UTC), its chip and its events come with it
      if (isToday) {
        const files = await historyDays().catch(() => cachedFiles);
        const next = localDays(files);
        cachedFiles = files;
        if (alive && next.join() !== cachedDays?.join()) setDays((cachedDays = next));
      }
      return eventsOfDay(cachedFiles, shown).then(
        (e) => {
          cachedEvents.set(shown, e);
          if (alive) setKept({day: shown, data: e});
        },
        () => alive && setFailed(true),
      );
    };
    void load();
    // today keeps growing, the mower has no live event topic, so ask again now and then
    const timer = isToday ? setInterval(load, 30000) : undefined;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
  }, [shown, isToday]);

  // outside of runs only start/shutdown and real problems are interesting, not gps toggling in the dock
  const entries: Entry[] = (events ? groupRuns(events, isToday, undefined, os).reverse() : []).filter(
    (e) => e.kind === 'run' || ['BOOTED', 'SHUTDOWN'].includes(e.event.type) || noteworthy(e.event, undefined, os),
  );
  // with which file and line an entry came from, the day's early or late hours sit in the neighbouring file
  const dayEvents: DayEvents = loaded ?? {events: [], where: new Map()};
  const runs = entries.flatMap((e) => (e.kind === 'run' ? [e.run] : []));
  const mowed = runs.reduce((s, r) => s + r.bladeSeconds, 0);
  // with the problems outside of runs (an emergency stop in the dock)
  const problems = runs.reduce((s, r) => s + r.problems, 0) + entries.filter((e) => e.kind === 'event' && describe(e.event, undefined, os).severity !== 'info').length;
  const visible = entries.filter((e) =>
    filter === 'all'
      ? true
      : e.kind === 'run'
        ? filter === 'progress' || e.run.problems > 0
        : (describe(e.event, undefined, os).severity !== 'info') === (filter === 'problems'),
  );
  // messages between runs that follow each other share one card
  const blocks: ({kind: 'run'; run: Run} | {kind: 'loose'; events: MowerEvent[]})[] = [];
  for (const e of visible) {
    const last = blocks[blocks.length - 1];
    if (e.kind === 'run') blocks.push(e);
    else if (last?.kind === 'loose') last.events.push(e.event);
    else blocks.push({kind: 'loose', events: [e.event]});
  }

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <TitleRow>
          <h1>
            <TitleMark />
            {tr('Activity')}
          </h1>
        </TitleRow>

        <MowingStats />

        {failed && !events && (
          <p className={styles.dim}>{tr("No event history: the mower can't be reached, or its software doesn't keep one yet.")}</p>
        )}
        {!days && !failed && <p className={styles.dim}>{connected ? tr('loading…') : tr('connecting…')}</p>}

        {days && (
          <div className={styles.days} ref={daysRef}>
            {days.slice(0, 60).map((d) => (
              <button
                key={d}
                className={d === shown ? styles.on : undefined}
                onClick={() => {
                  if (d === shown) return;
                  setFailed(false);
                  setDay(d);
                }}
              >
                {dayLabel(parseDay(d))}
              </button>
            ))}
          </div>
        )}

        {events && (
          <div className={styles.summary}>
            <div>
              <strong>{mowed ? duration(mowed) : '0 min'}</strong>
              <span>{tr('mowed')}</span>
            </div>
            <div>
              <strong>{runs.length}</strong>
              <span>{runs.length === 1 ? tr('run') : tr('runs')}</span>
            </div>
            <div className={problems ? styles.bad : undefined}>
              <strong>{problems}</strong>
              <span>{problems === 1 ? tr('problem') : tr('problems')}</span>
            </div>
            <div className={styles.filter} role="group">
              {(
                [
                  ['all', 'All'],
                  ['problems', 'Problems'],
                  ['progress', 'Timeline'],
                ] as const
              ).map(([key, label]) => (
                <button key={key} className={filter === key ? styles.on : undefined} onClick={() => setFilter(key)}>
                  {tr(label)}
                </button>
              ))}
            </div>
          </div>
        )}

        {shown && !events && !failed && <p className={styles.dim}>{tr('loading…')}</p>}
        {events && visible.length === 0 && (
          <p className={styles.dim}>{filter === 'problems' ? tr('No problems on this day.') : tr('Nothing here.')}</p>
        )}

        <div className={styles.list}>
          {blocks.map((b) =>
            b.kind === 'run' ? (
              <RunCard
                key={b.run.events[0].id}
                run={b.run}
                next={runs[runs.indexOf(b.run) - 1]}
                day={dayEvents}
                progress={filter === 'progress'}
                linked={shown === linkedDay && b.run.events[0].id === linkedRun}
                by={startedBy(b.run.start, scheduleLog)}
              />
            ) : (
              <div key={b.events[0].id} className={styles.looseGroup}>
                {b.events.map((ev) => (
                  <div key={ev.id} className={[styles.loose, styles[describe(ev, undefined, os).severity]].join(' ')}>
                    <span className={styles.time}>{clock(ev.t)}</span>
                    {describe(ev).text}
                  </div>
                ))}
              </div>
            ),
          )}
        </div>

        <StopBook />
        <Blackbox />
      </main>
    </div>
  );
}
