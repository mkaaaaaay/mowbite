'use client';

import {tr} from '@/lib/i18n';
import {answerError} from '@/lib/rpcText';
import {canShareFiles, saveFile, type SaveWay} from '@/lib/saveFile';
import {exportSetup} from '@/lib/setup';
import {useEffect, useState} from 'react';
import {Sheet} from './Sheet';
import styles from './Sheet.module.css';

// what the file holds: the code of the device only where the OS has one (none on the NX60i)
const WITH_CODE =
  "One file with how this mower is set up, to look into a problem or to compare setups. It holds the mower, its board and firmware, the safety measurement, the inputs and every step with its result, values and tries. It also holds a code made from the ID of the mower's memory. It isn't the ID itself, but the same code means the same mower. Not in it: the map, where your garden is, the network, accounts and the serial number.";
const WITHOUT_CODE =
  'One file with how this mower is set up, to look into a problem or to compare setups. It holds the mower, its board and firmware, the safety measurement, the inputs and every step with its result, values and tries. Not in it: the map, where your garden is, the network, accounts and the serial number.';

// The whole setup as a file (api 91): read once when the sheet opens and shown as it is, then shared or saved on a tap.
// Nothing leaves the phone by itself
export function SetupReportShare({onClose}: {onClose: () => void}) {
  // the file as it goes out, and whether it holds the device's code
  const [report, setReport] = useState<{name: string; text: string; code: boolean} | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [share] = useState(canShareFiles);
  useEffect(() => {
    exportSetup()
      .then(({name, report}) => setReport({name, text: JSON.stringify(report, null, 1), code: !!report.device_hash}))
      .catch((e) => setError(tr('Could not make the report: {reason}', {reason: answerError(e)})));
  }, []);
  const send = (way: SaveWay) => {
    if (!report) return;
    setError(null);
    saveFile(report.name, report.text, 'application/json', way).catch((e) =>
      setError(way === 'share' ? tr("Sharing doesn't work here. Download the report and send the file.") : tr('Could not save the file: {reason}', {reason: answerError(e)})),
    );
  };
  return (
    <Sheet title={tr('Setup report')} onClose={onClose}>
      <div className={styles.list} data-setup-report>
        {report && <p className={styles.limit}>{tr(report.code ? WITH_CODE : WITHOUT_CODE)}</p>}
        <p className={styles.limit}>{tr('The app uploads nothing. Share the file where you like, for example on Discord, or attach it to a report on GitHub.')}</p>
        {report && (
          <>
            <p className={styles.limit}>
              <b>{tr('What the file holds')}</b>
              <br />
              {tr('Look it over before you share it. Nothing is sent from here.')}
            </p>
            <pre className={styles.preview} data-preview>
              {report.text}
            </pre>
          </>
        )}
        {!report && !error && <p className={styles.limit}>{tr('Making the report…')}</p>}
        {error && (
          <p className={styles.warn} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.buttons}>
        <button type="button" className={styles.button} onClick={onClose}>
          {tr('Close')}
        </button>
        <button type="button" className={styles.button} data-primary={!share || undefined} disabled={!report} onClick={() => send('device')} data-download>
          {tr('Download the report')}
        </button>
        {share && (
          <button type="button" className={styles.button} data-primary disabled={!report} onClick={() => send('share')} data-share>
            {tr('Share the report')}
          </button>
        )}
      </div>
    </Sheet>
  );
}
