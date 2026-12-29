'use client';

import {useJustReset} from '@/hooks/useEmergencyReset';
import {useMowerSensors} from '@/hooks/useMowerSensors';
import {isLive, useMowerState} from '@/hooks/useMowerState';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {sendCall} from '@/hooks/useMowerActions';
import {describe, parseEvent, type MowerEvent} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {onTopic} from '@/lib/mqttClient';
import {useDockTestSeries} from '@/lib/mowerOs';
import {DOCK_TEST_REACH, DOCK_TEST_RUNS, RPC, TOPIC} from '@/lib/openmower';
import {onCharger, plainIdle} from '@/lib/status';
import {useRouter} from 'next/navigation';
import {useEffect, useState} from 'react';
import SelectField from './SelectField';

// how the last run of a docking test ended, on the dashboard until the mower does something else
export function DockingTestRun({styles, state}: {styles: Record<string, string>; state: string}) {
  const offered = !!useRpcMethods()?.has(RPC.dockingTest);
  const [ended, setEnded] = useState<MowerEvent | null>(null);
  useEffect(() => {
    if (!offered) return;
    return onTopic(TOPIC.events, (payload) => {
      const text = payload.toString();
      if (!text.includes('DOCKING_TEST_RUN')) return;
      const e = parseEvent(text);
      if (e?.type === 'DOCKING_TEST_RUN') setEnded(e);
    });
  }, [offered]);
  if (ended && state !== 'DOCKING' && state !== 'IDLE') setEnded(null);
  const said = offered && ended && describe(ended, undefined, true);
  return said ? <p className={[styles.commandNote, said.severity === 'info' ? '' : styles.warn].join(' ')}>{said.text}</p> : null;
}

// docking by the dock camera alone as a test, one or several runs: asked in the settings, watched on the dashboard
export function DockingTestStart({styles}: {styles: Record<string, string>}) {
  const link = useMowerState();
  const {state} = link;
  const {values} = useMowerSensors();
  // held a moment after the emergency's reset
  const justReset = useJustReset(!!state?.emergency);
  const live = isLive(link) && !justReset;
  // idle in front of the station
  const idle = !!state && plainIdle(state) && !state.emergency && !onCharger(state, values['om_v_charge']);
  const series = useDockTestSeries();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [runs, setRuns] = useState(1);
  // a question left open asks anew once the mower waits again
  if (asking && !idle) setAsking(false);
  if (!asking)
    return (
      <section className={styles.card}>
        <button className={styles.pillButton} disabled={!live || !idle} onClick={() => setAsking(true)}>
          {tr('Test docking by camera')}
        </button>
        {!idle && <p className={styles.dim}>{tr('Only while the mower waits on the lawn.')}</p>}
      </section>
    );
  return (
    <section className={styles.card}>
      <p className={styles.ask}>
        {runs > 1
          ? tr(
              'The mower drives off by itself and docks {n} times in a row by the dock camera alone, without map or GPS. After each docking it drives out of the dock by itself and docks again. Stay at the STOP button until the last one is done.',
              {n: runs},
            )
          : tr('The mower drives off by itself and docks by the dock camera alone, without map or GPS. Stay at the STOP button.')}{' '}
        {tr('First put the mower straight in front of the dock: at most {cm} cm off to the side and less than {deg}° skewed.', DOCK_TEST_REACH)}
      </p>
      {series && (
        <label className={styles.field}>
          {tr('Dockings in a row')}
          <SelectField title={tr('Dockings in a row')} value={runs} onChange={(e) => setRuns(Number(e.target.value))}>
            {Array.from({length: DOCK_TEST_RUNS}, (_, i) => (
              <option key={i + 1} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </SelectField>
        </label>
      )}
      <button
        className={styles.pillButton}
        disabled={!live}
        onClick={() => {
          setAsking(false);
          sendCall(RPC.dockingTest, runs > 1 ? {runs} : {});
          router.push('/');
        }}
      >
        {tr('Start the test')}
      </button>
      <button className={styles.pillButton} onClick={() => setAsking(false)}>
        {tr('Cancel')}
      </button>
    </section>
  );
}
