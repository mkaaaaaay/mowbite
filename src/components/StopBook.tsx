'use client';

import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {dayDate, nearClock} from '@/lib/dates';
import {fmt, tr} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {answerError} from '@/lib/rpcText';
import {activityText, deleteStops, entriesIn, loadStops, perBladeHour, reasonsOf, stopReasonText, type Stops} from '@/lib/stops';
import {useEffect, useState} from 'react';
import FoldCard from './FoldCard';
import {IncidentLink} from './Incidents';
import styles from './Incidents.module.css';
import logStyles from './RosLog.module.css';

// the last ones shown before "all"
const SHORT = 5;

// MowBite OS's stop book on the activity page: stops without a command by week and per blade hour, their reasons, and
// the last ones no event explained with the incident kept about them, deleting all of them where the OS offers it.
// folded to the newest week
export default function StopBook() {
  const methods = useRpcMethods();
  const on = !!methods?.has(RPC.statsStops);
  const canDelete = !!methods?.has(RPC.statsStopsDelete);
  const [book, setBook] = useState<Stops | 'failed' | null>(null);
  const [all, setAll] = useState(false);
  // asked again after deleting
  const [round, setRound] = useState(0);
  const [refused, setRefused] = useState<string | null>(null);
  const {sure, confirm} = useSure();
  useEffect(() => {
    if (!on) return;
    let alive = true;
    loadStops().then(
      (b) => alive && setBook(b),
      () => alive && setBook('failed'),
    );
    return () => {
      alive = false;
    };
  }, [on, round]);
  if (!on) return null;

  const got = book === 'failed' ? null : book;
  const weeks = got ? [...got.weeks].reverse() : [];
  const reasons = got ? reasonsOf(got.weeks) : [];
  const open = got ? got.last.filter((e) => e.kind !== 'standstill' && !e.explained) : [];
  const newest = weeks[0];
  const counted = entriesIn(weeks);
  const removeAll = () => {
    setRefused(null);
    deleteStops().then(
      () => setRound((r) => r + 1),
      (e) => setRefused(answerError(e)),
    );
  };
  const summary = newest
    ? [
        weekText(newest.start),
        stopsText(newest.stops),
        newest.unexplained > 0 ? tr('{n} unexplained', {n: newest.unexplained}) : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  return (
    <FoldCard id="stops" className={styles.box} title={<h2>{tr('Stop book')}</h2>} summary={summary}>
      <p className={styles.dim}>{tr('How often mowing, docking or a drive ended without a command, by week.')}</p>
      {book === null && <p className={styles.dim}>{tr('loading…')}</p>}
      {book === 'failed' && <p className={styles.error}>{tr('The mower did not answer.')}</p>}
      {got && weeks.length === 0 && <p className={styles.dim}>{tr('No stops counted yet.')}</p>}

      {weeks.length > 0 && (
        <ul className={styles.list}>
          {weeks.map((w) => {
            const per = perBladeHour(w);
            return (
              <li key={w.week} className={styles.row}>
                <span className={styles.time}>{weekText(w.start)}</span>
                <strong>{stopsText(w.stops)}</strong>
                {per !== null && <span>{tr('{n} per blade hour', {n: fmt(per, 1)})}</span>}
                {w.unexplained > 0 && <span className={styles.badge}>{tr('{n} unexplained', {n: w.unexplained})}</span>}
                {w.standstills > 0 && <span className={styles.dim}>{tr('stood still {n}×', {n: w.standstills})}</span>}
              </li>
            );
          })}
        </ul>
      )}

      {reasons.length > 0 && (
        <>
          <p>
            <strong>{tr('Why it stopped')}</strong>
          </p>
          <ul className={styles.list} data-stop-reasons>
            {reasons.map((r) => (
              <li key={r.reason} className={styles.row}>
                <strong>{fmt(r.count, 0)}×</strong>
                <span>{stopReasonText(r.reason)}</span>
                {r.class === 'symptom' && <span className={styles.dim}>{tr('says what ended, not why')}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      {open.length > 0 && (
        <>
          <p>
            <strong>{tr('Not explained')}</strong>
          </p>
          <ul className={styles.list} data-stop-open>
            {(all ? open : open.slice(0, SHORT)).map((e) => (
              <li key={`${e.t}-${e.kind}`} className={styles.row}>
                <span className={styles.time}>{nearClock(e.t)}</span>
                <span>{activityText(e.activity)}</span>
                <span className={styles.dim}>{stopReasonText(e.reason)}</span>
                {e.incident && <IncidentLink id={e.incident} />}
              </li>
            ))}
          </ul>
          {open.length > SHORT && (
            <button className={styles.button} onClick={() => setAll(!all)}>
              {all ? tr('Show less') : tr('Show more')}
            </button>
          )}
        </>
      )}

      {canDelete && counted > 0 && (
        <button className={logStyles.link} data-flat onClick={() => confirm('all', removeAll)}>
          {sure === 'all' ? tr('Sure? Delete all {n}', {n: counted}) : tr('Delete all')}
        </button>
      )}
      {refused && <p className={styles.error}>{refused}</p>}
    </FoldCard>
  );
}

const stopsText = (n: number) => (n === 1 ? tr('1 stop') : tr('{n} stops', {n}));
const weekText = (start: number) => tr('Week of {date}', {date: dayDate(new Date(start * 1000))});
