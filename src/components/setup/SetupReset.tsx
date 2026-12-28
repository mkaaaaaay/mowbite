'use client';

import {tr} from '@/lib/i18n';
import {answerError} from '@/lib/rpcText';
import {dropsRelease, rereadOnVersion, resetSetup, type Setup} from '@/lib/setup';
import {useState} from 'react';
import {Sheet} from './Sheet';
import sheet from './Sheet.module.css';
import step from './SetupStep.module.css';
import styles from './SetupOverview.module.css';

// what starting over or another mower takes back
export function TakenBack({setup}: {setup: Setup}) {
  return (
    <>
      <p className={sheet.warn}>
        {tr('Everything checked in the setup so far is taken back. The mower drives only while you watch until its safety is measured again.')}
      </p>
      {dropsRelease(setup) && (
        <p className={sheet.warn} data-drops-release>
          {tr("The firmware release from the measurement is withdrawn too. Until the firmware is measured again, the mower won't drive with it.")}
        </p>
      )}
    </>
  );
}

// the whole setup from the start: every result goes back and the lock of the safety closes, asked before
export function SetupReset({setup}: {setup: Setup}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!setup.steps.some((s) => s.state !== 'open' && s.state !== 'locked')) return null;
  const reset = () => {
    setAsking(false);
    setBusy(true);
    setError(null);
    resetSetup(setup)
      .catch((e) => {
        setError(answerError(e));
        rereadOnVersion(e);
      })
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button type="button" className={styles.reset} data-flat="tall" disabled={busy} onClick={() => setAsking(true)}>
        {tr('Start the setup over')}
      </button>
      {error && (
        <p className={step.note} data-tone="bad" role="alert">
          {error}
        </p>
      )}
      {asking && (
        <Sheet title={tr('Start the setup over?')} onClose={() => setAsking(false)}>
          <TakenBack setup={setup} />
          <p className={sheet.limit}>{tr('All steps are open again.')}</p>
          <div className={sheet.buttons}>
            <button type="button" className={sheet.button} onClick={() => setAsking(false)}>
              {tr('Cancel')}
            </button>
            <button type="button" className={sheet.button} data-primary onClick={reset}>
              {tr('Start over')}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
