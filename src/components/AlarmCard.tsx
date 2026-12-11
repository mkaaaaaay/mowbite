'use client';

import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {accuracyText, clearAlarm, knownPosition, loadAlarm, mapsLink, type Alarm} from '@/lib/alarm';
import {nearClock} from '@/lib/dates';
import {reasonSentence} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {onTopic} from '@/lib/mqttClient';
import {FAR_FROM_DOCK_M, OUTSIDE_AREAS_M, RPC, TOPIC} from '@/lib/openmower';
import {answerError} from '@/lib/rpcText';
import {useEffect, useState} from 'react';
import shared from './AutoUpdate.module.css';
import styles from './HostOs.module.css';

// asked again this often while the page is open, an ALARM event asks at once
const LOOK_MS = 60_000;

// The theft alarm on the dashboard while it's on (alarm.get, api 94): what happened, since when, where the mower last
// was, and clearing it with a second tap
export function AlarmCard() {
  const offered = !!useRpcMethods()?.has(RPC.alarmGet);
  const [alarm, setAlarm] = useState<Alarm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const {sure, confirm} = useSure();

  useEffect(() => {
    if (!offered) return;
    const look = () => void loadAlarm().then(setAlarm, () => undefined);
    look();
    const timer = setInterval(look, LOOK_MS);
    const off = onTopic(TOPIC.events, (payload) => payload.toString().includes('"ALARM"') && look());
    return () => {
      clearInterval(timer);
      off();
    };
  }, [offered]);

  if (!offered || !alarm || alarm.state === 'none') return note ? <p className={shared.dim}>{note}</p> : null;
  const taken = alarm.state === 'taken';
  const where = knownPosition(alarm);
  const clear = () => {
    setBusy(true);
    setError(null);
    clearAlarm()
      .then((cleared) => {
        setNote(cleared ? null : tr('The alarm was already cleared.'));
        setAlarm(null);
      })
      .catch((e) => setError(tr("Couldn't clear the alarm ({why}). Try again.", {why: answerError(e)})))
      .finally(() => setBusy(false));
  };
  return (
    <div className={[styles.box, shared.error, styles.banner].join(' ')} data-alarm={alarm.state} role="alert">
      <strong>{taken ? tr('Alarm: mower no longer in its place') : tr('Alarm: mower moved')}</strong>
      <span>
        {alarm.reason
          ? reasonSentence(alarm.reason, 'ALARM', {limit: alarm.limit})
          : taken
          ? tr('It then showed up more than {far} m from the dock or more than {out} m outside the areas it may drive in. It may have been carried off.', {
              far: FAR_FROM_DOCK_M,
              out: OUTSIDE_AREAS_M,
            })
          : tr('It was lifted in the dock or left its charging contacts without a command.')}
      </span>
      <span>{alarm.since === null ? tr("Since when isn't known, the mower's clock wasn't set reliably.") : tr('Since {time}', {time: nearClock(alarm.since)})}</span>
      {where ? (
        <span>
          {tr('Last known position: {lat}, {lon}', {lat: where.lat.toFixed(6), lon: where.lon.toFixed(6)})}{' '}
          {tr('accurate to {accuracy} m, as of {time}', {accuracy: accuracyText(where.accuracy), time: nearClock(where.t)})}
          <br />
          <a href={mapsLink(where)} target="_blank" rel="noreferrer noopener">
            {tr('Open in Google Maps')}
          </a>{' '}
          <span className={shared.dim}>{tr('Opens Google Maps with this position.')}</span>
        </span>
      ) : (
        <span>{tr('No position known.')}</span>
      )}
      <span>{taken ? tr("Look for the mower. Once it's back in its place, clear the alarm.") : tr('Check where the mower is. If all is well, clear the alarm.')}</span>
      {sure === 'clear' && <span>{tr('Only clear it once the mower is back. A new alarm comes only after it has stood in the dock for a minute and is moved again.')}</span>}
      <button className={[shared.control, sure ? shared.danger : ''].join(' ')} disabled={busy} onClick={() => confirm('clear', clear)} data-alarm-clear>
        {sure ? tr('Tap again to clear the alarm') : tr('Clear the alarm')}
      </button>
      {error && <span className={shared.warn}>{error}</span>}
    </div>
  );
}
