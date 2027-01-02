'use client';

import {useSure} from '@/hooks/useSure';
import {clearAlarm, raiseAlarm} from '@/lib/alarm';
import {tr} from '@/lib/i18n';
import {answerError} from '@/lib/rpcText';
import {useState} from 'react';
import local from './AlarmSettings.module.css';
import {ShieldIcon} from './icons';

// the alarm set off by hand (alarm.raise, api 156): the tap asks how, loud or only with what's told
export function AlarmRaise({speaker, done, styles}: {speaker: boolean; done: () => unknown; styles: Record<string, string>}) {
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = (quiet: boolean) => {
    setBusy(true);
    setError(null);
    void raiseAlarm(quiet)
      .then(() => {
        setAsked(false);
        return done();
      })
      .catch((e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  if (!asked)
    return (
      <button type="button" className={local.raise} onClick={() => setAsked(true)}>
        <ShieldIcon size={21} sign="mark" />
        {tr('Trigger alarm')}
      </button>
    );
  return (
    <div className={local.ask} role="group" aria-label={tr('Trigger the alarm now?')}>
      <b>{tr('Trigger the alarm now?')}</b>
      <p className={styles.dim}>{tr("This won't stop the mower if it's driving.")}</p>
      <button type="button" className={local.loud} disabled={busy} onClick={() => go(false)}>
        {speaker ? tr('With siren and lights') : tr('With lights')}
      </button>
      <button type="button" disabled={busy} onClick={() => go(true)}>
        {speaker ? tr('Without siren and lights') : tr('Without lights')}
      </button>
      <button type="button" disabled={busy} onClick={() => setAsked(false)}>
        {tr('Cancel')}
      </button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// the alarm cleared where it's set, with a second tap as on the dashboard
export function AlarmEnd({done, styles}: {done: () => unknown; styles: Record<string, string>}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const {sure, confirm} = useSure(!busy);
  const clear = () => {
    setBusy(true);
    setError(null);
    void clearAlarm()
      .then(done)
      .catch((e) => setError(tr("Couldn't clear the alarm ({why}). Try again.", {why: answerError(e)})))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button type="button" className={local.raise} disabled={busy} onClick={() => confirm('clear', clear)}>
        <ShieldIcon size={21} sign="tick" />
        {sure ? tr('Tap again to clear the alarm') : tr('Clear the alarm')}
      </button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
