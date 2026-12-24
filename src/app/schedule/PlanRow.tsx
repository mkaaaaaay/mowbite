'use client';

import {areaName, type Area} from '@/app/map/editing';
import {TrashIcon} from '@/components/icons';
import Tip from '@/components/Tip';
import {locale, tr} from '@/lib/i18n';
import {duration} from '@/lib/dates';
import {scheduledDuration, windowMinutes} from '@/lib/planDurations';
import {reachesDark, toggleDay, withTimes, type Plan} from '@/lib/schedule';
import type {SunTimes} from '@/lib/sun';
import {useState} from 'react';
import styles from './page.module.css';
import TimeInput from './TimeInput';

// monday first, labels from the browser so they come out in the app's language
const weekday = (d: number) => new Date(2024, 0, d).toLocaleDateString(locale(), {weekday: 'short'});

// one start time: a line with its times, days and areas, opened up all of it to change. what keeps it from mowing as
// planned and the question about the dark show with it closed too
export default function PlanRow({
  plan,
  sun,
  mowAreas,
  startOpen,
  canReset,
  canTurn,
  os,
  onChange,
  onRemove,
}: {
  plan: Plan;
  sun: SunTimes | null;
  mowAreas: Area[];
  // a new one is opened up right away
  startOpen: boolean;
  canReset: boolean;
  // a start can have its own mowing direction: MowBite OS's schedule, or a mower that takes params.set
  canTurn: boolean;
  // MowBite OS: its schedule turns the planner's lanes for the job (from api 25, none before)
  os?: boolean;
  onChange: (p: Plan) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  // a start or end that makes the plan reach into the dark is saved after a yes, with the other one changed meanwhile.
  // other changes made here keep it, the plan put back to what the mower has drops it
  const [pending, setPending] = useState<{times: Pick<Plan, 'time' | 'end'>; of: Plan} | null>(null);
  if (pending && pending.of !== plan) setPending(null);
  // the last day tapped off: it stays, said under the days
  const [lastDay, setLastDay] = useState(false);
  // the turn as typed: a lone minus or an empty field isn't a number yet, it's saved once it is
  const [angleDraft, setAngleDraft] = useState<string | null>(null);
  const set = (patch: Partial<Plan>) => {
    const next = {...plan, ...patch};
    if (pending) setPending({...pending, of: next});
    onChange(next);
  };

  const {time, end} = pending?.times ?? plan;
  const setTime = (field: 'time' | 'end', value: string) => {
    const times = field === 'time' ? {time: value, end} : {time, end: value || undefined};
    if (!plan.dark && reachesDark(times, sun) && !reachesDark(plan, sun)) return setPending({times, of: plan});
    setPending(null);
    onChange(withTimes(plan, times, sun));
  };

  const dark = reachesDark({time, end}, sun);
  // the container's schedule sends a run that may not mow in the dark home at sunset in any case
  const sunsetAlways = !os && !plan.dark;
  // how long the areas picked take by the planner's reckoning (the map asked it), against the window
  const picked = plan.areas.length ? mowAreas.filter((a) => plan.areas.includes(a.id)) : mowAreas;
  const took = scheduledDuration(picked.map((a) => a.id));
  const window = end ? windowMinutes(time, end) : null;
  const known = picked.length - took.unknown.length;
  const tooLong = window !== null && known > 0 && took.min > window;
  // its own direction set on a mower that can't turn it
  const noTurn = plan.angle !== undefined && !canTurn;

  const planned = known > 0 && (
    <p className={tooLong && took.unknown.length === 0 ? styles.short : styles.dim}>
      {took.unknown.length === 0
        ? tr('about {time} by the planner', {time: duration(took.min * 60)})
        : tr('about {time} by the planner for {n} of {m} areas, open the others in the map once', {time: duration(took.min * 60), n: known, m: picked.length})}
      {window !== null &&
        (tooLong
          ? ` · ${tr('longer than the {time} until the end time, it carries on next time', {time: duration(window * 60)})}`
          : ` · ${tr('fits the {time} until the end time', {time: duration(window * 60)})}`)}
    </p>
  );
  // the areas it picks were deleted, recorded anew or aren't mowed any more: it doesn't start
  const noArea = mowAreas.length > 0 && picked.length === 0 && (
    <p className={styles.error}>{tr('None of the picked areas is mowed anymore, so this start is skipped. Pick areas again or All areas.')}</p>
  );
  const question = (pending || (dark && !plan.dark)) && (
    <div className={styles.animals}>
      <p>
        🦔{' '}
        {sun
          ? tr('The sun sets at {set} and rises at {rise} today, so this time runs into dusk or darkness.', {set: sun.set, rise: sun.rise})
          : tr('Between 6 pm and 6 am it is dusk or dark.')}{' '}
        {tr("Hedgehogs and other animals are out then. They don't run from the mower, they curl up and can get badly hurt. Better mow during the day.")}
      </p>
      <div className={styles.animalButtons}>
        <button
          onClick={() => {
            onChange({...plan, ...pending?.times, dark: true});
            setPending(null);
          }}
        >
          {tr('Mow anyway')}
        </button>
        {pending && <button onClick={() => setPending(null)}>{tr('Cancel')}</button>}
      </div>
      {!pending && <p className={styles.dim}>{tr("Until you confirm, it doesn't start in the dark and goes home at sunset.")}</p>}
    </div>
  );

  return (
    <div className={styles.plan}>
      <details
        open={open}
        onToggle={(e) => {
          setOpen(e.currentTarget.open);
          if (!e.currentTarget.open) setLastDay(false);
        }}
      >
        <summary className={styles.head}>
          <span>
            <strong className={styles.time}>{time}</strong>
            {end && (
              <span className={styles.dim}>
                {tr('until')} {end}
              </span>
            )}
          </span>
          <span>
            <strong>{plan.days.length === 7 ? tr('Every day') : [...plan.days].sort().map(weekday).join(', ')}</strong>
            {mowAreas.length > 1 && <span className={styles.dim}>{plan.areas.length ? picked.map(areaName).join(', ') : tr('All areas')}</span>}
          </span>
        </summary>
        <div className={styles.body}>
          <div className={styles.days}>
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <button
                key={d}
                className={plan.days.includes(d) ? styles.on : undefined}
                onClick={() => {
                  const days = toggleDay(plan.days, d);
                  setLastDay(!days);
                  if (days) set({days});
                }}
              >
                {weekday(d)}
              </button>
            ))}
          </div>
          {lastDay && <p className={styles.error}>{tr('A start time needs at least one day. To remove it, tap "Delete start time" below.')}</p>}

          <div className={styles.row}>
            <label className={styles.until}>
              {tr('Start')}
              <TimeInput value={time} onCommit={(v) => setTime('time', v)} />
            </label>
            <label className={styles.until}>
              {tr('until')}
              <TimeInput value={end ?? ''} allowEmpty onCommit={(v) => setTime('end', v)} />
            </label>
          </div>
          {open && planned}

          {open && noArea}
          {mowAreas.length > 1 && (
            <div className={styles.areas}>
              <button className={plan.areas.length === 0 ? styles.on : undefined} onClick={() => set({areas: []})}>
                {tr('All areas')}
              </button>
              {mowAreas.map((a) => {
                const on = plan.areas.includes(a.id);
                return (
                  <button
                    key={a.id}
                    className={on ? styles.on : undefined}
                    onClick={() =>
                      // stays as picked, also when that's every area. none picked is all active ones
                      set({areas: on ? plan.areas.filter((x) => x !== a.id) : [...plan.areas.filter((x) => mowAreas.some((m) => m.id === x)), a.id]})
                    }
                  >
                    {areaName(a)}
                  </button>
                );
              })}
            </div>
          )}

          <div className={styles.options}>
            <div className={styles.option}>
              <label>
                <input
                  type="checkbox"
                  checked={!!plan.sunset || sunsetAlways}
                  disabled={sunsetAlways}
                  onChange={(e) => set({sunset: e.target.checked || undefined})}
                />
                {tr('Home at sunset')}
              </label>
              <Tip
                texts={[
                  (sun ? tr('goes home when the sun sets, today at {set}', {set: sun.set}) : tr('goes home at 6 pm (no position for the sun times)')) +
                    (sunsetAlways ? `. ${tr('Always, unless it may mow in the dark.')}` : ''),
                ]}
              />
            </div>
            {canReset && (
              <div className={styles.option}>
                <label>
                  <input type="checkbox" checked={!!plan.fresh} onChange={(e) => set({fresh: e.target.checked || undefined})} />
                  {tr('Start from the beginning')}
                </label>
                <Tip
                  texts={[
                    plan.fresh
                      ? tr('an interrupted mow is dropped, it starts again with the first area')
                      : tr('an interrupted mow (rain, battery, sent home) carries on where it stopped'),
                  ]}
                />
              </div>
            )}
            {(canTurn || plan.angle !== undefined) && (
              <div className={styles.option}>
                <label>
                  <input type="checkbox" checked={plan.angle !== undefined} onChange={(e) => set({angle: e.target.checked ? 90 : undefined})} />
                  {tr('Its own mowing direction')}
                </label>
                {!noTurn && (
                  <Tip
                    texts={[
                      plan.angle === undefined
                        ? tr('mows the way the mower is set')
                        : os
                          ? tr('the lanes of the mow this start begins are turned by so much, e.g. crosswise to another start time. A resumed mow keeps its direction until it is done or dropped')
                          : tr('before this start the direction of every area is turned by so much, e.g. crosswise to another start time'),
                    ]}
                  />
                )}
              </div>
            )}
          </div>
          {noTurn && (
            <p className={styles.dim}>
              {os
                ? tr("MowBite OS doesn't turn the direction per start time yet, set the direction in the planner")
                : tr("this mower can't do that yet, it needs a newer OpenMower")}
            </p>
          )}
          {plan.angle !== undefined && (
            <label className={styles.until}>
              {tr('turned by')}
              <input
                type="number"
                min={-180}
                max={180}
                step={5}
                value={angleDraft ?? plan.angle}
                onChange={(e) => {
                  const v = e.target.value;
                  setAngleDraft(v);
                  if (v.trim() !== '' && Number.isFinite(Number(v))) set({angle: Math.max(-180, Math.min(180, Math.round(Number(v))))});
                }}
                onBlur={() => setAngleDraft(null)}
              />
              °
            </label>
          )}

          {open && question}
          {!question && plan.dark && dark && (
            <p className={styles.dim}>
              🦔 {tr('Also mows at dusk and in the dark.')}{' '}
              <button className={styles.linkButton} onClick={() => set({dark: undefined})}>
                {tr('Only by day')}
              </button>
            </p>
          )}

          <button className={styles.delete} onClick={onRemove}>
            <TrashIcon size={16} />
            {tr('Delete start time')}
          </button>
        </div>
      </details>
      {!open && tooLong && planned}
      {!open && noArea}
      {!open && question}
    </div>
  );
}
