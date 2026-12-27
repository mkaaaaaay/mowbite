'use client';

import NoConnection from '@/components/NoConnection';
import Sparkline from '@/components/Sparkline';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {usePoll} from '@/hooks/usePoll';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import type {Sample} from '@/hooks/useSensorHistory';
import {mowerNow} from '@/lib/auth/login';
import {ago, digitsOf, loadSensorDay, loadSensors, POLL_MS, valueText, type RawSensor} from '@/lib/expert';
import {locale, tr} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {matchesAll, searchWords} from '@/lib/searchText';
import {useEffect, useState} from 'react';
import styles from './page.module.css';

// one sensor's last 48 h, asked for when it's opened
function History({id, unit}: {id: string; unit: string}) {
  const [day, setDay] = useState<Sample[] | null | 'failed'>(null);
  useEffect(() => {
    let alive = true;
    loadSensorDay(id).then(
      (d) => alive && setDay(d),
      () => alive && setDay('failed'),
    );
    return () => {
      alive = false;
    };
  }, [id]);
  if (day === null || day === 'failed') return <p className={styles.dim}>{day ? tr('failed') : tr('loading…')}</p>;
  if (day.length < 2) return <Sparkline samples={day} />;
  const facts: [string, number][] = [
    [tr('lowest'), Math.min(...day.map((s) => s.lo ?? s.v))],
    [tr('average'), day.reduce((sum, s) => sum + s.v, 0) / day.length],
    [tr('highest'), Math.max(...day.map((s) => s.hi ?? s.v))],
  ];
  return (
    <>
      {/* a line of less than ten of the last decimal's steps stays flat, that's noise */}
      <Sparkline samples={day} minSpan={10 ** (1 - digitsOf(unit))} bare band />
      <p className={styles.range}>
        <span>{tr('last 48 hours')}</span>
        {facts.map(([name, v]) => (
          <span key={name}>
            {name} <b>{valueText(v, unit)}</b>
          </span>
        ))}
      </p>
    </>
  );
}

// history: whether the mower keeps one, a tap opens it then
function Sensor({sensor: {id, name, value, unit, text, stamp}, now, history}: {sensor: RawSensor; now: number; history: boolean}) {
  const [open, setOpen] = useState(false);
  const head = (
    <>
      <span>{tr(name)}</span>
      <strong>{value === null ? '–' : valueText(value, unit)}</strong>
      <small>{id}</small>
      <small>{stamp === null ? tr('no value yet') : ago(Math.max(1, Math.round(now - stamp)))}</small>
    </>
  );
  if (!history)
    return (
      <div data-sensor={id}>
        <div className={styles.sensor}>{head}</div>
      </div>
    );
  return (
    <details data-sensor={id} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={styles.sensor}>{head}</summary>
      {open && <div className={styles.history}>{text ? <p className={styles.dim}>{tr('There is no history for text values.')}</p> : <History id={id} unit={unit} />}</div>}
    </details>
  );
}

export default function Sensors() {
  // now: the mower's clock when it was last asked
  const [read, setRead] = useState<{sensors: RawSensor[] | null; now: number}>({sensors: null, now: 0});
  usePoll(async () => {
    const sensors = await loadSensors().catch(() => null);
    setRead((r) => ({sensors: sensors ?? r.sensors, now: mowerNow()}));
  }, POLL_MS);
  const live = useMowerStateValue(isLive);
  const history = !!useRpcMethods()?.has(RPC.sensorsHistory);
  const [query, setQuery] = useState('');
  if (!read.sensors) return <NoConnection />;
  const words = searchWords(query);
  const shown = read.sensors
    .filter((s) => matchesAll(`${tr(s.name)} ${s.id}`, words))
    .sort((a, b) => tr(a.name).localeCompare(tr(b.name), locale()));
  return (
    <section className={styles.card}>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={tr('Search sensors')}
        aria-label={tr('Search sensors')}
        autoCapitalize="off"
        autoCorrect="off"
      />
      <p className={styles.dim}>
        {!read.sensors.length
          ? tr('Waiting for sensor data…')
          : !shown.length
            ? tr('No sensor matches your search.')
            : shown.length === 1
              ? tr('1 sensor')
              : tr('{n} sensors', {n: shown.length})}
      </p>
      <div className={live ? styles.sensors : `${styles.sensors} ${styles.stale}`}>
        {shown.map((s) => (
          <Sensor key={s.id} sensor={s} now={read.now} history={history} />
        ))}
      </div>
    </section>
  );
}
