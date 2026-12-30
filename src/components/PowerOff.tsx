'use client';

import {useJustTurned} from '@/hooks/useEmergencyReset';
import {useMowerMap} from '@/hooks/useMowerMap';
import {numParam, useMowerParams} from '@/hooks/useMowerParams';
import {sendCommand} from '@/hooks/useMowerActions';
import {announcedLeft, useMowerState, useMowerStateValue} from '@/hooks/useMowerState';
import {useNow} from '@/hooks/useNow';
import {todayClock} from '@/lib/dates';
import {useHost, type HostStatus} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {ACTION, PARAM, RPC} from '@/lib/openmower';
import {maybeInDock, OUT_CM, powerOffError, powerOffFailed, powerOffStage, switchOff, usePowerOff, type PowerOff} from '@/lib/powerOff';
import {gpsQuality} from '@/lib/status';
import {useState} from 'react';
import shared from './AutoUpdate.module.css';
import styles from './OsUpdate.module.css';
import {Ask, Bar, Note} from './updateParts';

const TITLE = 'Turn off mower';
// how long MowBite OS announces a drive
const ANNOUNCED_S = 10;

// asked before the mower goes off. waits: an update waits for its time
export function PowerOffAsk({waits, onDone}: {waits: boolean; onDone: () => void}) {
  const {state} = useMowerState();
  const map = useMowerMap();
  const params = useMowerParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const charging = !!state?.is_charging;
  // (a tap meant for the other question mustn't drive it out, nor switch it off in the dock)
  const justOn = useJustTurned(charging);
  const justOut = useJustTurned(!charging);
  const known = state && ['fix', 'float'].includes(gpsQuality(state.pose.pos_accuracy, numParam(params, PARAM.maxPositionAccuracy, true)));
  const yes = charging ? tr('Leave dock and turn off') : tr(TITLE);
  const run = () => {
    setBusy(true);
    setError(null);
    switchOff(charging)
      .then(onDone, (e) => setError(powerOffError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <Ask
      title={tr(TITLE)}
      yes={yes}
      locked={busy || justOn || justOut}
      noLocked={busy}
      refused={
        error && (
          <span className={shared.error} role="alert">
            {error}
          </span>
        )
      }
      onYes={run}
      onNo={onDone}
    >
      {maybeInDock(charging, known ? state.pose : null, map?.docking_stations[0]?.position) && (
        <Note look={shared.warn}>
          {tr('If the mower is in the dock right now, drive it out first. Otherwise, it might not start up once the dock has power again.')}
        </Note>
      )}
      {charging && <p>{tr('The mower will drive about {cm} cm out of the dock and turn off there.', {cm: OUT_CM})}</p>}
      <p>{tr("Afterward, only the On/OK button on the mower will turn it back on. While it's off, it won't charge, even in the dock.")}</p>
      {waits && <p>{tr('This cancels the waiting update.')}</p>}
    </Ask>
  );
}

// one that went wrong, until the next try
export function PowerOffFailed({failed, kept}: {failed: NonNullable<HostStatus['power_off_failed']>; kept: PowerOff | null}) {
  const outside = useMowerStateValue((l) => !!l.state && !l.state.is_charging);
  // (without a reason only where this device saw it drive out)
  const out = outside && (failed.reason !== null || !!kept?.drove);
  return (
    <span className={shared.error} role="alert">
      {powerOffFailed(failed) ?? tr("The mower didn't turn off at {time}. Try again.", {time: todayClock(failed.t)})}
      {out && (
        <>
          <br />
          {tr("The mower is out of the dock and isn't charging.")}
        </>
      )}
    </span>
  );
}

// the mower on its way off: out of the dock, switching off, off until it's switched on at its button. banner: on the
// dashboard, where the announcement has its place with the buttons
export function PowerOffNote({banner}: {banner?: boolean}) {
  const goingOff = usePowerOff();
  return goingOff && !goingOff.end ? <GoingOff goingOff={goingOff} banner={banner} /> : null;
}
function GoingOff({goingOff, banner}: {goingOff: PowerOff; banner?: boolean}) {
  const link = useMowerState();
  const stage = powerOffStage(goingOff, useHost(), link);
  const announced = link.state?.announced?.command === RPC.undockingStart ? link.state.announced : null;
  const now = useNow(stage === 'leaving' && !!announced);
  if (!stage || (banner && stage === 'leaving' && announced)) return null;
  const left = announced && announcedLeft(announced, link.lastAt, now);
  const title =
    stage === 'off'
      ? tr('The mower is off.')
      : stage === 'stopping'
        ? tr('The mower is turning off.')
        : left !== null
          ? tr('The mower will leave the dock in {n} s.', {n: left})
          : tr('The mower is leaving the dock.');
  return (
    <div className={banner ? shared.banner : undefined} role="status" data-power-off={stage}>
      <Note look={styles.info} title={title}>
        {stage === 'off' ? (
          tr('Press the On/OK button on the mower to turn it on. Only put it in the dock after that.')
        ) : (
          <Bar label={title} pct={stage === 'leaving' && left !== null ? Math.max(0, 100 - (left / ANNOUNCED_S) * 100) : null} detail="" />
        )}
        {stage === 'leaving' && (
          <button type="button" className={shared.control} onClick={() => sendCommand(ACTION.abortUndocking)}>
            {tr('Cancel')}
          </button>
        )}
      </Note>
    </div>
  );
}
