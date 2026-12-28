'use client';

import SelectField from '@/components/SelectField';
import {DataRollbackCard} from '@/components/DataRollbackCard';
import FoldCard from '@/components/FoldCard';
import {TitleMark} from '@/components/Logo';
import NoConnection from '@/components/NoConnection';
import Switch from '@/components/Switch';
import Tip from '@/components/Tip';
import {TitleRow} from '@/components/TopWeather';
import {datumFromParams, useMowerParams} from '@/hooks/useMowerParams';
import {useDataRollback} from '@/lib/dataRollback';
import {nearClock} from '@/lib/dates';
import {tr, useLang} from '@/lib/i18n';
import {useMowerActions} from '@/hooks/useMowerActions';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useOsApi, usePlatform} from '@/lib/mowerOs';
import {mowsIntoNight, rainText} from '@/lib/mowerParams';
import {containerHas, useUpdates} from '@/lib/updates';
import Link from 'next/link';
import {ACTION, RPC} from '@/lib/openmower';
import {rpcErrorText} from '@/lib/rpcText';
import PlanRow from './PlanRow';
import PauseCard from './PauseCard';
import {
  cachedSchedule,
  cachedScheduleLog,
  changedElsewhere,
  refusedText,
  ScheduleRefused,
  clockText,
  daySun,
  EMPTY_SCHEDULE,
  COLD_TEMPS,
  FORECAST_HOURS,
  adoptSchedule,
  askSchedule,
  loadSchedule,
  loadScheduleLog,
  nextStart,
  logTone,
  inOtherZone,
  osSun,
  posixTz,
  readyText,
  removePlan,
  restorePlan,
  scheduleNow,
  sameSchedule,
  scheduleSaver,
  type LogEntry,
  type Plan,
  type Removed,
  type Schedule,
  scheduleLogLine,
  tzUnreadable,
  useScheduleReady,
} from '@/lib/schedule';
import {useEffect, useMemo, useRef, useState} from 'react';
import styles from './page.module.css';
import TimeInput from './TimeInput';
import {useMowerMap} from '@/hooks/useMowerMap';

// what the time for starts by hand begins with when it's switched on
const HAND_STOP = '19:00';
// seconds a deleted start time can be put back
const UNDO_TIME = 4;

// a start time's key in the list, kept while it's changed here: its row stays open and keeps its question
const keys = new WeakMap<Plan, number>();
let lastKey = 0;
const keyOf = (p: Plan): number => {
  if (!keys.has(p)) keys.set(p, ++lastKey);
  return keys.get(p)!;
};

export default function SchedulePage() {
  useLang();
  const params = useMowerParams();
  const map = useMowerMap();
  // the areas a plan can pick from: mowing areas the mower actually mows
  const mowAreas = (map?.areas ?? []).filter(
    (a) => a.properties.type === 'mow' && a.properties.active !== false && a.properties.mowable !== false,
  );
  const datum = datumFromParams(params);
  // what MowBite's container on the mower can do
  const updates = useUpdates();
  // undefined: loading, null: neither MowBite OS nor the container keeps one
  // (one loaded elsewhere before: a change made right away names its version too)
  const [schedule, setSchedule] = useState<Schedule | null | undefined>(() => {
    const c = cachedSchedule();
    adoptSchedule(c);
    return c;
  });
  // kept by MowBite OS itself
  const fromOs = !!schedule?.os;
  // the cold check is MowBite OS's and a newer container's, shown while that can't be told
  const hasCold = fromOs || updates.level === null || containerHas(updates.level, 'cold');
  // MowBite's own battery level, it goes down in the dock after Done
  const hasLevel = containerHas(updates.level, 'level');
  // a time for starts by hand, only from a container known to keep it (an older one drops the line when saving)
  const hasHandStop = containerHas(updates.level, 'handstop');
  const [log, setLog] = useState<LogEntry[]>(() => cachedScheduleLog() ?? []);
  const [error, setError] = useState<string | null>(null);
  const {knowsAction} = useMowerActions();
  // a start's own mowing direction: MowBite OS's schedule turns the planner's lanes for the job, the container
  // mower_logic's mow_angle_offset
  const platform = usePlatform();
  const os = platform === 'os';
  const api = useOsApi();
  const om = platform === 'om';
  // undefined until the mower has told
  const methods = useRpcMethods();
  const canSetParams = !!methods?.has(RPC.setParams);
  const canTurn = fromOs || (canSetParams && !os);
  const ready = useScheduleReady();
  // going home at sunset switched off on purpose on a mower that has it, said where the runs are planned
  const nightMowing = mowsIntoNight(params);

  // a change made here wins over an answer still on its way. back from the background the page asks again, another
  // phone may have changed it meanwhile
  const touched = useRef(false);
  // the mower didn't answer and nothing came before: not the same as no container
  const [unreachable, setUnreachable] = useState(false);
  // only the answer asked for last counts: one from before a change could come after it
  const asked = useRef(0);
  const load = (again = false) => {
    const nr = ++asked.current;
    return loadSchedule(again).then((s) => {
      if (nr !== asked.current) return;
      setUnreachable(s === undefined);
      if (s === undefined || touched.current) return;
      adoptSchedule(s);
      // the same plans: the page keeps its own, with what the mower says about starting now
      setSchedule((shown) => {
        if (!shown || !s || !sameSchedule(shown, s)) return s;
        return JSON.stringify(shown.os) === JSON.stringify(s.os) ? shown : {...shown, os: s.os};
      });
    });
  };
  // no answer before the connection was there: asked again with it
  const connected = useMowerStateValue((l) => l.connected);
  useEffect(() => {
    if (connected && unreachable) void load(true);
  }, [connected, unreachable]);
  // the map of an older backup was confirmed: asked again, the schedule may start the mower again
  const rollbackOpen = !!useDataRollback()?.confirm;
  const heldByRollback = schedule?.os?.reason === 'data_rollback';
  useEffect(() => {
    if (!rollbackOpen && heldByRollback) void load(true);
  }, [rollbackOpen, heldByRollback]);
  useEffect(() => {
    void load();
    void loadScheduleLog().then(setLog);
    const timer = setInterval(() => void loadScheduleLog().then(setLog), 60000);
    const back = () => {
      if (document.visibilityState !== 'visible') return;
      touched.current = false;
      void load(true);
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);

  // every change is saved right away, one after another. once the last one is through or failed the page shows what
  // the mower has
  const saver = useRef<ReturnType<typeof scheduleSaver> | null>(null);
  const failed = (e: unknown) =>
    setError(
      e instanceof ScheduleRefused
        ? refusedText(e)
        : changedElsewhere(e)
          ? // MowBite OS: another phone or Home Assistant changed it in between
            tr('The schedule was changed elsewhere meanwhile, this is how the mower has it now. Make the change again.')
          : tr("The schedule couldn't be saved on the mower ({why}). This is how the mower has it now.", {why: rpcErrorText(e)}),
    );
  // whether the mower took it
  const update = (next: Schedule): Promise<boolean> => {
    touched.current = true;
    setSchedule(next);
    setError(null);
    saver.current ??= scheduleSaver(() => {
      touched.current = false;
      void load(true);
    });
    // the position also gives the scheduler the sun times
    return saver.current(next, datum ?? undefined).then(
      () => true,
      (e) => {
        failed(e);
        return false;
      },
    );
  };

  const s = schedule ?? EMPTY_SCHEDULE;
  const [added, setAdded] = useState<Plan | null>(null);
  const add = () => {
    const plan: Plan = {days: [1, 3, 5], time: '10:00', areas: []};
    setAdded(plan);
    void update({...s, plans: [...s.plans, plan]});
  };
  const change = (p: Plan, q: Plan) => {
    keys.set(q, keyOf(p));
    void update({...s, plans: s.plans.map((x) => (x === p ? q : x))});
  };
  // the start time deleted last and the seconds left to put it back, 0 while that's on its way
  const [gone, setGone] = useState<{removed: Removed; left: number} | null>(null);
  // offered once the mower has it deleted
  const remove = async (at: number) => {
    const {schedule: rest, removed} = removePlan(s, at);
    if (await update(rest)) setGone({removed, left: UNDO_TIME});
  };
  useEffect(() => {
    if (!gone?.left) return;
    const t = setTimeout(() => setGone(gone.left > 1 ? {...gone, left: gone.left - 1} : null), 1000);
    return () => clearTimeout(t);
  }, [gone]);
  const shown = useRef(schedule);
  useEffect(() => {
    shown.current = schedule;
  }, [schedule]);
  // back into the schedule the mower has by now: what another phone changed since stays. a change made here meanwhile is
  // on its way, so what's shown counts
  const undo = async (removed: Removed) => {
    setGone({removed, left: 0});
    const now = await askSchedule().catch(failed);
    if (now && !touched.current) adoptSchedule(now);
    const to = touched.current ? shown.current : now;
    const back = !!to && (await update(restorePlan(to, removed)));
    if (!back) await load(true);
    // (one deleted meanwhile has the offer)
    setGone((g) => (g?.removed !== removed ? g : back ? null : {removed, left: UNDO_TIME}));
  };

  // without params.set the scheduler can't set OpenMower's pause at an end time, it sends the mower home for 12 h instead
  const homeAfterEnd = om && methods !== undefined && !canSetParams && (s.plans.some((p) => p.end) || !!s.handStop);
  const sunOn = datum ? daySun(s.tz, datum) : null;
  // today's sunrise and sunset by the schedule's clock, so the animal hint follows the real night. MowBite OS knows
  // its place itself
  const sun = sunOn?.(scheduleNow(s.tz)) ?? osSun(s);
  const next = nextStart(s, undefined, sunOn ?? sun, mowAreas.map((a) => a.id));
  // the forecast and the cold need the garden's place, MowBite OS has its own
  const placed = !!datum || fromOs;
  // saved from a phone in another time zone: the times are the schedule's, not this phone's. one that can't be read here
  // counts in this phone's
  const otherZone = useMemo(() => inOtherZone(s.tz), [s.tz]);
  const unreadZone = tzUnreadable(s.tz);

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <TitleRow>
          <h1>
            <TitleMark />
            {tr('Schedule')}
          </h1>
        </TitleRow>

        {schedule === null && (
          <p className={styles.dim}>
            {os ? tr("MowBite OS doesn't have the schedule yet.") : om ? tr('The schedule only works when MowBite runs as a container on the mower.') : null}
          </p>
        )}
        {schedule === undefined && (
          <NoConnection>{unreachable && <p className={styles.dim}>{tr("The mower can't be reached right now.")}</p>}</NoConnection>
        )}

        {schedule && (
          <>
            <section className={styles.card}>
              <div className={styles.power}>
                <div>
                  <label htmlFor="by-schedule">{tr('Mow by schedule')}</label>
                  <p className={styles.dim}>
                    {next
                      ? tr('Next start: {when}', {when: nearClock(next.getTime() / 1000)})
                      : s.enabled
                        ? tr('No start planned yet.')
                        : tr("When it's off, the mower only mows when you start it.")}
                  </p>
                </div>
                <label className={styles.switch}>
                  <Switch id="by-schedule" checked={s.enabled} onChange={(on) => update({...s, enabled: on})} />
                </label>
              </div>
              {s.enabled && ready && <p className={ready.ok ? styles.dim : styles.error}>{readyText(ready)}</p>}
              {s.os && !s.os.available && !heldByRollback && (
                <p className={styles.error}>{tr("MowBite OS doesn't let the schedule start the mower on this platform yet.")}</p>
              )}
              {heldByRollback && (
                <>
                  <DataRollbackCard />
                  <p className={styles.dim}>{tr('The plans can still be changed.')}</p>
                </>
              )}
              {s.os?.clockReason && (
                <p className={styles.error}>
                  {tr("No plan starts until the mower's clock is confirmed: {why}.", {why: clockText(s.os.clockReason)})}
                </p>
              )}
              {nightMowing && (
                <p className={styles.dim}>
                  <strong>{tr('Going home at sunset is turned off: a mow goes on into the night.')}</strong>{' '}
                  <Link href="/settings#auto">{tr('Change')}</Link>
                </p>
              )}
            </section>

            {error && <p className={styles.error}>{error}</p>}

            {otherZone && (
              <section className={styles.card}>
                <p className={unreadZone ? styles.error : styles.dim}>
                  {unreadZone
                    ? tr("This phone can't read the schedule's time zone ({tz}). The mower starts by the times in that zone, the next start shown here uses this phone's time zone.", {tz: s.tz!})
                    : tr("This phone is in another time zone than the schedule. The times are in the schedule's time zone, and the mower starts by them.")}
                </p>
                <button className={styles.add} onClick={() => update({...s, tz: posixTz()})}>
                  {tr("Use this phone's time zone")}
                </button>
              </section>
            )}

            <section className={styles.card}>
              <div className={styles.title}>
                <h2>{tr('Start times')}</h2>
                <Tip
                  texts={[
                    tr('no end time, it mows until done or the battery is low'),
                    mowAreas.length > 1 && tr('With only some areas picked, it starts as usual and skips the others when their turn comes.'),
                    homeAfterEnd &&
                      tr(
                        'With your OpenMower version, for 12 hours after an end time the mower is sent home again within half a minute whenever it starts mowing, also when started with the button on the mower. A start from the app, Home Assistant or OpenMower ends that.',
                      ),
                  ]}
                />
              </div>
              {s.plans.length === 0 ? (
                <p className={styles.dim}>{tr('No start times yet.')}</p>
              ) : (
                <div>
                  {s.plans.map((p, i) => (
                    <PlanRow
                      key={keyOf(p)}
                      plan={p}
                      sun={sun}
                      mowAreas={mowAreas}
                      startOpen={p === added}
                      canReset={knowsAction(ACTION.resetJob)}
                      canTurn={canTurn}
                      os={os}
                      onChange={(q) => change(p, q)}
                      onRemove={() => void remove(i)}
                    />
                  ))}
                </div>
              )}
              <button className={styles.add} onClick={add}>
                + {tr('Add start time')}
              </button>
            </section>

            {/* on MowBite OS its own schedule has the say */}
            {hasHandStop && om && (
              <section className={styles.card}>
                <div className={styles.title}>
                  <h2>{tr('Starts by hand')}</h2>
                  <Tip
                    texts={[
                      s.handStop
                        ? tr('Started by hand, it goes home at that time, even without the schedule. Started after that time, it mows until done.')
                        : tr("Started by hand, it mows until done. Started during a run of the schedule, that run's end time no longer applies."),
                      tr('By hand means: from the app, Home Assistant or OpenMower, not with the button on the mower.'),
                    ]}
                  />
                </div>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={!!s.handStop}
                    onChange={(e) => update({...s, handStop: e.target.checked ? HAND_STOP : undefined})}
                  />
                  {tr('Home at')}
                  <TimeInput
                    className={styles.hours}
                    value={s.handStop ?? HAND_STOP}
                    disabled={!s.handStop}
                    aria-label={tr('Home at')}
                    onCommit={(v) => update({...s, handStop: v})}
                  />
                </label>
              </section>
            )}

            {/* switched off it would do nothing, unless one runs already */}
            {s.plans.length > 0 && (s.enabled || !!s.pause) && <PauseCard schedule={s} mowAreas={mowAreas} update={update} />}

            <section className={styles.card}>
              <div className={styles.title}>
                <h2>{tr('Conditions')}</h2>
                <Tip
                  texts={[
                    tr("If the battery isn't that full at the start time, it waits up to two hours, then skips this start.") +
                      (hasLevel ? ` ${tr('If the battery was fully charged in the dock, it counts as full, even if it has dropped a little since.')}` : ''),
                    (hasCold
                      ? `${tr("Cold grass doesn't take mowing well, and below about 5 °C it hardly grows anyway.")} ${tr('The forecast and the temperature come from Open-Meteo, the mower asks for them with the position rounded to about a kilometer.')}`
                      : tr('The forecast comes from Open-Meteo, the mower asks for it with the position rounded to about a kilometer.')) +
                      (os ? '' : ` ${tr("If there's no answer from there, the mower starts anyway and notes it in the log.")}`),
                    !os &&
                      tr("A start only goes out when the mower is in the dock and its clock is set by time sync, also when it's tried again after a failed undocking."),
                  ]}
                />
              </div>
              <label className={styles.slider}>
                <span>{s.minBattery > 0 ? tr('Battery at least {n} %', {n: s.minBattery}) : tr("Don't wait for the battery")}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={s.minBattery}
                  onChange={(e) => update({...s, minBattery: Number(e.target.value)})}
                />
              </label>
              <label className={styles.check}>
                <input type="checkbox" checked={s.skipRain} onChange={(e) => update({...s, skipRain: e.target.checked})} />
                {tr("Not when the mower's rain sensor is wet")}
              </label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={s.skipForecast}
                  disabled={!placed}
                  onChange={(e) => update({...s, skipForecast: e.target.checked})}
                />
                <span>{tr('Not when it rains or rain is forecast for')}</span>
                <SelectField
                  title={tr('No rain forecast for')}
                  className={styles.hours}
                  value={s.forecastHours}
                  disabled={!placed}
                  aria-label={tr('Not when it rains or rain is forecast for')}
                  onChange={(e) => update({...s, forecastHours: Number(e.target.value)})}
                >
                  {FORECAST_HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h === 1 ? tr('the next hour') : tr('the next {n} hours', {n: h})}
                    </option>
                  ))}
                </SelectField>
              </label>
              {hasCold && (
              <label className={styles.check}>
                <input type="checkbox" checked={s.skipCold} disabled={!placed} onChange={(e) => update({...s, skipCold: e.target.checked})} />
                <span>{tr('Not when it is colder than')}</span>
                <SelectField
                  title={tr('Not colder than')}
                  className={styles.hours}
                  value={s.minTemp}
                  disabled={!placed}
                  aria-label={tr('Not when it is colder than')}
                  onChange={(e) => update({...s, minTemp: Number(e.target.value)})}
                >
                  {COLD_TEMPS.map((c) => (
                    <option key={c} value={c}>
                      {c} °C
                    </option>
                  ))}
                </SelectField>
              </label>
              )}
              {canSetParams && (
                <p className={styles.dim}>
                  {tr("If it rains while mowing, the mower's setting applies: {mode}.", {
                    mode: tr(rainText(params, os, api) ?? ''),
                  })}{' '}
                  <Link href="/settings#auto">{tr('Change')}</Link>
                </p>
              )}
            </section>

            <FoldCard
              id="schedule-log"
              className={`${styles.card} ${styles.fold}`}
              title={<h2>{tr('Log')}</h2>}
              summary={log.length ? `${nearClock(log[0].t)} ${scheduleLogLine(log[0])}` : tr('Nothing yet.')}
              warn={log.length > 0 && logTone(log[0]) === 'bad'}
            >
              {log.length === 0 && <p className={styles.dim}>{tr('Nothing yet.')}</p>}
              <ul className={styles.log}>
                {log.slice(0, 20).map((l, i) => (
                  <li key={i} className={logTone(l) === 'good' ? styles.good : logTone(l) === 'bad' ? styles.bad : undefined}>
                    <span className={styles.dim}>{nearClock(l.t)}</span>
                    {scheduleLogLine(l)}
                  </li>
                ))}
              </ul>
            </FoldCard>
          </>
        )}
        {gone && (
          <div className={styles.undo} data-no-swipe>
            <span role="status">{tr('Start time deleted')}</span>
            <button disabled={!gone.left} onClick={() => void undo(gone.removed)}>
              {gone.left ? tr('Undo ({n} s)', {n: gone.left}) : tr('Undo')}
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
