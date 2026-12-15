'use client';

import {useRpcMethods} from '@/hooks/useRpcMethods';
import {type Progress, osStepWords} from '@/lib/autoUpdate';
import {dayLabel} from '@/lib/dates';
import {useUpdaterPageUrl} from '@/lib/dockge';
import {refusalReason} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {BACK_FAILED, BACK_GOES_ON, BACK_LOOK_MS, BACK_MAP, BACK_RUNNING_MS, loadBack, startBackAndLook, type BackStatus} from '@/lib/openmowerBack';
import {RpcError} from '@/lib/rpc';
import {answerError} from '@/lib/rpcText';
import {useThemeChoice} from '@/lib/theme';
import {useEffect, useState} from 'react';
import shared from './AutoUpdate.module.css';
import {useSetup} from '@/hooks/useSetup';
import {safetyFailed} from '@/lib/setup';
import {Ask, IN_DOCK, Note, SafetyFailedNote} from './updateParts';

// a refusal of the OS by its reason (HOLD with until), else the answer's error
const refused = (e: unknown) =>
  e instanceof RpcError && typeof e.data?.reason === 'string'
    ? tr("Back to OpenMower isn't possible right now: {why}.", {why: refusalReason(e.data.reason, undefined, {...e.data, id: '', t: 0, type: 'OPENMOWER_REFUSED'})})
    : answerError(e);

// the way back to OpenMower through the updater beside MowBite OS (openmower.*, api 97), only where the OS offers it
export function OpenMowerBack() {
  const offered = !!useRpcMethods()?.has(RPC.openmowerStatus);
  const checkFailed = safetyFailed(useSetup());
  const [s, setS] = useState<BackStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const updater = useUpdaterPageUrl();
  const theme = useThemeChoice();
  const running = s?.state === 'running';

  useEffect(() => {
    if (!offered) return;
    const look = () => void loadBack().then(setS, () => undefined);
    look();
    const timer = setInterval(look, running ? BACK_RUNNING_MS : BACK_LOOK_MS);
    return () => clearInterval(timer);
  }, [offered, running]);

  if (!offered || !s) return null;
  const back = () => {
    setAsking(false);
    setBusy(true);
    setError(null);
    startBackAndLook(() => setTaken(true))
      .then((now) => now && setS(now))
      .catch((e) => setError(refused(e)))
      .finally(() => setBusy(false));
  };
  const p = s.progress;
  const failed = s.state === 'failed';
  const reason = s.reason ?? 'other';
  const goesOn = failed && BACK_GOES_ON.includes(reason);
  return (
    <div className={shared.part} data-openmower-back={s.state}>
      <strong>{tr('Back to OpenMower')}</strong>
      {s.state === 'running' ? (
        <>
          <span>{p?.percent != null ? tr('Going back to OpenMower: {percent} %', {percent: p.percent}) : tr('Going back to OpenMower')}</span>
          {p && <span className={shared.dim}>{osStepWords({part: 'os', step: p.step, pct: p.percent, since: p.since ?? 0} as Progress, 'back')[0]}</span>}
          <span className={shared.dim}>{tr("Leave the mower in the dock until it's done.")}</span>
        </>
      ) : s.state === 'unavailable' ? (
        <span className={shared.dim}>{tr("The MowBite Updater doesn't answer right now, so the way back to OpenMower can't start. Try again in a moment.")}</span>
      ) : asking ? (
        <Ask title={tr('Back to OpenMower?')} yes={tr('Back to OpenMower')} locked={busy} onYes={back} onNo={() => setAsking(false)}>
          {checkFailed && <SafetyFailedNote />}
          <p>{tr(IN_DOCK)}</p>
          <p>{tr("MowBite OS shuts down and OpenMower starts with the current map. Anything it doesn't support is left out.")}</p>
          <p>{tr("If MowBite OS's map has areas that aren't mowed and OpenMower couldn't keep them so, OpenMower gets its map from before the switch.")}</p>
          <p className={shared.warn}>
            {tr(
              "OpenMower doesn't know MowBite OS's locks, and your schedule under OpenMower is back to how it was before you switched to MowBite OS. If it has a start or Starting by itself is on, the mower sets off by itself.",
            )}
          </p>
          <p>{tr("It takes a few minutes. Leave the mower in the dock until it's done. Then the app connects to OpenMower at the same address.")}</p>
          <p>{tr("MowBite OS's own data stays on the mower for a later switch.")}</p>
        </Ask>
      ) : (
        <>
          {failed && (
            <Note look={shared.error} title={tr("The way back to OpenMower didn't work")}>
              {tr(BACK_FAILED[reason])}
            </Note>
          )}
          <span className={shared.dim}>{tr('MowBite OS runs in place of OpenMower. The MowBite Updater on the mower can bring OpenMower back.')}</span>
          <span className={shared.dim}>{tr('Only while the mower is idle in the dock, with the blade off and no emergency stop on.')}</span>
          <button className={shared.control} disabled={busy} onClick={() => setAsking(true)} data-openmower-back-start>
            {goesOn ? tr('Continue the way back') : failed ? tr('Try again') : tr('Back to OpenMower')}
          </button>
        </>
      )}
      {taken && (
        <>
          <span className={shared.dim}>
            {tr(
              "MowBite OS stops and OpenMower starts. The app loses the connection for a few minutes and finds the mower at the same address again. If it doesn't come back, open the updater's own page: it shows how far it got, and the way back can be continued there.",
            )}
          </span>
          {updater && (
            <a className={shared.control} href={`${updater}/?theme=${theme}`} target="_blank" rel="noreferrer" data-updater-page>
              {tr("The updater's own page")}
            </a>
          )}
        </>
      )}
      {s.last_back && (
        <span className={shared.dim}>{tr('Last way back to OpenMower, {date}: {line}', {date: dayLabel(new Date(s.last_back.t * 1000)), line: tr(BACK_MAP[s.last_back.map])})}</span>
      )}
      {error && <span className={shared.warn}>{error}</span>}
    </div>
  );
}
