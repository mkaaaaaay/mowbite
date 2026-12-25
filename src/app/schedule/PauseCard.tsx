'use client';

import {areaName, type Area} from '@/app/map/editing';
import Tip from '@/components/Tip';
import {dayLabel, parseDay} from '@/lib/dates';
import {tr} from '@/lib/i18n';
import {localDay} from '@/lib/dates';
import {scheduleNow, type Schedule} from '@/lib/schedule';
import {useState} from 'react';
import styles from './page.module.css';

// days off: the whole schedule or some areas, up to and including a day, afterwards it runs as usual again
export default function PauseCard({schedule, mowAreas, update}: {schedule: Schedule; mowAreas: Area[]; update: (s: Schedule) => void}) {
  // the schedule's today, on a phone in another time zone too
  const today = localDay(scheduleNow(schedule.tz));
  const pause = schedule.pause && schedule.pause.until >= today ? schedule.pause : undefined;
  // what the next pause covers, all areas unless some are picked
  const [picked, setPicked] = useState<string[]>([]);
  // the last day as picked or typed, the pause starts only with its button (typing a date goes through days on the way)
  const [day, setDay] = useState('');
  const names = (ids: string[]) =>
    mowAreas
      .filter((a) => ids.includes(a.id))
      .map(areaName)
      .join(', ');
  const until = (day: string) => (day === today ? tr('today') : dayLabel(parseDay(day.replaceAll('-', ''))));
  const start = (day: string) => update({...schedule, pause: {until: day, areas: picked.length ? picked : 'all'}});

  return (
    <section className={styles.card}>
      <div className={styles.title}>
        <h2>{tr('Pause')}</h2>
        <Tip texts={[tr('Skip mowing for a few days, e.g. for a party, new seed or a vacation. Afterwards the schedule runs as usual again.')]} />
      </div>
      {!schedule.enabled && <p className={styles.dim}>{tr("The schedule is turned off, a pause only matters once it's on.")}</p>}
      {pause && (
        <div className={styles.row}>
          <strong>
            {pause.areas === 'all'
              ? tr('No mowing until {day}, including that day.', {day: until(pause.until)})
              : tr('{names} left out until {day}, including that day.', {names: names(pause.areas), day: until(pause.until)})}
          </strong>
          <button className={styles.add} onClick={() => update({...schedule, pause: undefined})}>
            {tr('End pause')}
          </button>
        </div>
      )}
      {/* while one runs only ending it, so a tap doesn't put a shorter one over it */}
      {!pause && mowAreas.length > 1 && (
        <div className={styles.areas}>
          <button className={picked.length === 0 ? styles.on : undefined} onClick={() => setPicked([])}>
            {tr('All areas')}
          </button>
          {mowAreas.map((a) => {
            const on = picked.includes(a.id);
            return (
              <button key={a.id} className={on ? styles.on : undefined} onClick={() => setPicked(on ? picked.filter((x) => x !== a.id) : [...picked, a.id])}>
                {areaName(a)}
              </button>
            );
          })}
        </div>
      )}
      {!pause && (
      <div className={styles.areas}>
        <button onClick={() => start(today)}>{tr('Today only')}</button>
        <label className={styles.until}>
          {tr('until')}
          <input type="date" min={today} value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <button disabled={!day || day < today} onClick={() => start(day)}>
          {tr('Pause until then')}
        </button>
      </div>
      )}
    </section>
  );
}
