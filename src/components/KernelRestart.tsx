'use client';

import {useNow} from '@/hooks/useNow';
import {clock} from '@/lib/dates';
import {useHostOnline} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {restartStage} from '@/lib/kernelRestart';
import {useKernelRestart, useUpdateStatus} from '@/lib/osUpdate';
import shared from './AutoUpdate.module.css';
import host from './HostOs.module.css';
import styles from './OsUpdate.module.css';
import {Bar, Note} from './updateParts';

// a Tron restarting for its kernel (lib/kernelRestart): when it's back, that it comes back by itself, and once that's
// over what to do. banner: on the dashboard
export function KernelRestart({banner}: {banner?: boolean}) {
  const restart = useKernelRestart();
  const now = useNow(!!restart, 1000) / 1000;
  if (!restart) return null;

  const {slot, heard, times} = restart;
  const stage = restartStage(restart, now);
  // (it came in after the last tick)
  const gone = Math.max(0, now - heard);
  const title = tr(slot === 'recovery' ? 'The mower restarts with the new kernel.' : 'The mower restarts with the previous kernel.');
  return (
    <div className={banner ? host.banner : undefined} role="status" data-kernel-restart={stage}>
      {stage === 'battery' ? (
        <Note look={shared.error} title={tr("The mower hasn't come back.")}>
          {tr('Unplug the battery, wait a moment and plug it back in. That does no harm.')}
        </Note>
      ) : stage === 'wait' ? (
        <Note look={shared.warn} title={title}>
          {tr(
            slot === 'recovery'
              ? "This is taking longer than usual. If the new kernel doesn't start properly, the mower goes back to the previous one by itself. Please wait until about {t}."
              : 'This is taking longer than usual. Please wait until about {t}.',
            {t: clock(heard + times.battery_after_s)},
          )}
        </Note>
      ) : (
        <Note look={styles.info} title={title}>
          <Bar
            label={title}
            pct={stage === 'soon' ? (gone / times.expected_s) * 100 : null}
            detail={
              stage === 'soon'
                ? tr('Back in about {s} s. Until then the app has no connection.', {s: Math.ceil(times.expected_s - gone)})
                : tr('It should be back any moment.')
            }
          />
        </Note>
      )}
    </div>
  );
}

// a Tron held still until its new kernel is confirmed. Beside the updates only without one going on, its steps say it
export function KernelHold({banner}: {banner?: boolean}) {
  const status = useUpdateStatus()?.status;
  const restart = useKernelRestart();
  const online = useHostOnline() !== false;
  if (!status?.kernel_trial_hold || restart || !online || (!banner && status.phase !== 'idle')) return null;
  return (
    <div className={banner ? host.banner : undefined} role="status" data-kernel-hold>
      <Note look={styles.info} title={tr("The new kernel is still being checked.")}>
        {tr('The mower is testing whether everything works with it.')}{' '}
        {status.phase === 'checking' && status.kernel && `${tr('This takes up to {min} minutes.', {min: Math.round(status.kernel.times.check_s / 60)})} `}
        {tr('During this time, it will not drive or mow, because it may restart at any time and roll back to the previous kernel.')}
      </Note>
    </div>
  );
}
