'use client';

import {useNow} from '@/hooks/useNow';
import {clock} from '@/lib/dates';
import {useHostOnline} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {useMowerRestart} from '@/lib/mowerRestart';
import {onTrial, systemReturns, useSystemRestart, useUpdateStatus, type RestartTimes, type SystemId} from '@/lib/osUpdate';
import {restartStage} from '@/lib/systemRestart';
import shared from './AutoUpdate.module.css';
import styles from './OsUpdate.module.css';
import {Bar, Note, SYSTEM_TEXT} from './updateParts';

// a mower restarting as a whole (lib/mowerRestart), or a Tron for its kernel or base system (lib/systemRestart): when it's
// back, that it comes back by itself, and once that's over what to do. banner: on the dashboard
export function SystemRestart({banner}: {banner?: boolean}) {
  const system = useSystemRestart();
  const whole = useMowerRestart();
  const restart = whole && !whole.end ? whole : system;
  const now = useNow(!!restart, 1000) / 1000;
  if (!restart) return null;

  const {heard, times} = restart;
  const text = 'id' in restart ? SYSTEM_TEXT[restart.id] : null;
  const fresh = 'id' in restart && restart.fresh;
  const stage = restartStage(restart, now);
  // (it came in after the last tick)
  const gone = Math.max(0, now - heard);
  const title = tr((fresh ? text?.intoNew : text?.intoBefore) ?? 'The mower is restarting.');
  return (
    <div className={banner ? shared.banner : undefined} role="status" data-system-restart={stage}>
      {stage === 'battery' ? (
        <Note look={shared.error} title={tr("The mower hasn't come back.")}>
          {tr('Unplug the battery, wait a moment and plug it back in. That does no harm.')}
        </Note>
      ) : stage === 'wait' ? (
        <Note look={shared.warn} title={title}>
          {tr((fresh && text?.late) || 'This is taking longer than usual. Please wait until around {t}.', {t: clock(heard + times.battery_after_s)})}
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

// from when turning the mower off and on may help (s), also where the mower doesn't say. A base system on trial goes back
// when the mower is turned off, so not before the end of its own way
const stuckAfter = (id: SystemId, times?: RestartTimes) => (id === 'base' ? (times?.battery_after_s ?? 1500) : (times?.check_s ?? 600));

// a Tron held still until its new kernel or base system is confirmed. Beside the updates only without one going on, its
// steps say it
export function SystemHold({banner}: {banner?: boolean}) {
  const status = useUpdateStatus()?.status;
  const restart = useSystemRestart();
  const online = useHostOnline() !== false;
  const id = status && onTrial(status);
  if (!id || restart || !online || (!banner && status.phase !== 'idle')) return null;
  const text = SYSTEM_TEXT[id];
  const times = status[id]?.times;
  return (
    <div className={banner ? shared.banner : undefined} role="status" data-system-hold={id}>
      {systemReturns(status) ? (
        <Note look={shared.warn} title={tr(text.returns)}>
          {tr(text.failed)}
        </Note>
      ) : (
        <Note look={styles.info} title={tr(text.onTrial)}>
          {tr('The mower is testing whether everything works with it.')}{' '}
          {status.phase === 'checking' && times && `${tr('This takes up to {min} minutes.', {min: Math.round(times.check_s / 60)})} `}
          {tr(text.held)}
          {/* the kernel of an installer that is gone: only a restart ends its trial */}
          {status.phase === 'idle' && ` ${tr('If this notice is still shown after {min} minutes, turn the mower off and on again.', {min: Math.round(stuckAfter(id, times) / 60)})}`}
        </Note>
      )}
    </div>
  );
}
