'use client';

import {useBladeTurning} from '@/hooks/useBladeStop';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {tr, useLang} from '@/lib/i18n';
import {useOsApi} from '@/lib/mowerOs';
import {REMOTE_STOP_API, sendStop, type StopResult} from '@/lib/remoteStop';
import {plainIdle} from '@/lib/status';
import {useEffect, useRef, useState} from 'react';
import styles from './RemoteStop.module.css';

const SAID: Record<StopResult | 'sending', string> = {
  sending: 'Stop sent, waiting for the mower…',
  stopped: 'Mower stopped, the emergency stop is on.',
  at_rest: 'The mower stands still, nothing was stopped. Should it start, press again.',
  unreached: 'The stop is not confirmed. Press STOP at the mower.',
};
// how long an answer stays before it goes by itself
const SHOWN_MS = 10000;

// MowBite OS's stop without a login on every page: one press stops a mower that drives or mows, no question first.
// Gone only while the mower is known to stand calmly (a current state of plain idle, no emergency, blade still), there
// in every other case: driving, calibrating, aligning, a setup step, an emergency, without the connection, before a
// state came, and while its answer is shown
export default function RemoteStop() {
  useLang();
  const api = useOsApi();
  const resting = useMowerStateValue((l) => isLive(l) && !!l.state && plainIdle(l.state) && !l.state.emergency);
  const turning = useBladeTurning();
  const [said, setSaid] = useState<StopResult | 'sending' | null>(null);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hide.current), []);
  if (api < REMOTE_STOP_API || (resting && !turning && !said)) return null;

  const press = async () => {
    clearTimeout(hide.current);
    setSaid('sending');
    const r = await sendStop();
    setSaid(r);
    hide.current = setTimeout(() => setSaid(null), SHOWN_MS);
  };
  return (
    <div className={styles.stop} data-remote-stop="">
      {said && (
        <div className={`${styles.said} ${said === 'unreached' ? styles.bad : ''}`} role="status" onClick={() => setSaid(null)}>
          <strong>{tr(SAID[said])}</strong>
          {said !== 'sending' && <span>{tr("This button doesn't replace STOP at the mower.")}</span>}
        </div>
      )}
      <button type="button" className={styles.button} onClick={press}>
        STOP
      </button>
    </div>
  );
}
