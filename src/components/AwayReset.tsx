'use client';

import {WarningIcon} from '@/components/icons';
import {useAway} from '@/hooks/useAway';
import {TAP_LOCK_MS} from '@/hooks/useMowerActions';
import {liveNow, stateNow, useMowerState} from '@/hooks/useMowerState';
import {allowRelease} from '@/lib/away';
import {askRelease, releaseByOs, type Release} from '@/lib/awayRelease';
import {tr} from '@/lib/i18n';
import {usePlatform} from '@/lib/mowerOs';
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {AwaySheet} from './AwaySheet';
import {HomeOnlyNote} from './HomeOnly';
import note from './HomeOnly.module.css';

const WHY_NOT: Record<Exclude<Release, 'ok'>, string> = {
  hands: 'STOP was pressed on the mower, or the mower was lifted. You can only reset this emergency stop at home.',
  silent: "The mower doesn't report why it stopped. You can only reset this emergency stop at home.",
};
const ASK_MS = 10000;

// The reset of an emergency stop from away: only one that nobody at the mower caused, asked first each time, and looked at
// once more when it's answered. In recording mode not at all, its blade could turn again. noteIn: where it says why not,
// under the button if not given
export function AwayReset({className, disabled, onReset, icon, noteIn}: {className?: string; disabled: boolean; onReset: () => void; icon: number; noteIn?: HTMLElement | null}) {
  const {state} = useMowerState();
  const platform = usePlatform();
  const os = platform === 'os';
  const om = platform === 'om';
  const known = useAway()?.who === 'known';
  // OpenMower's answer, asked anew every few seconds: more can come up (a bumper, then lifted)
  const [asked, setAsked] = useState<Release | null>(null);
  useEffect(() => {
    if (!om || !known) return;
    let gone = false;
    const ask = () => void askRelease().then((r) => !gone && setAsked(r));
    ask();
    const t = setInterval(ask, ASK_MS);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [om, known]);
  const [open, setOpen] = useState(false);
  // still wanted once the reasons were looked at again: not when the question was closed or the page left meanwhile
  const wanted = useRef(false);
  useEffect(() => () => void (wanted.current = false), []);
  const close = () => {
    wanted.current = false;
    setOpen(false);
  };
  const [busy, setBusy] = useState(false);
  const byHand = state?.current_state === 'AREA_RECORDING';
  const release = os ? releaseByOs(state?.emergency_home_only) : om ? asked : null;
  const can = known && !byHand && release === 'ok' && !disabled;
  // (what it was asked about changed meanwhile)
  if (open && !can) setOpen(false);

  const confirm = async () => {
    setBusy(true);
    wanted.current = true;
    const now = os ? releaseByOs(stateNow()?.emergency_home_only) : await askRelease();
    setBusy(false);
    if (om) setAsked(now);
    const go = wanted.current;
    close();
    if (!go || now !== 'ok' || !liveNow() || !stateNow()?.emergency || stateNow()?.current_state === 'AREA_RECORDING') return;
    allowRelease();
    onReset();
  };
  const whyNot = !known || byHand ? <HomeOnlyNote /> : release && release !== 'ok' && <p className={note.note} data-home-only={release}>{tr(WHY_NOT[release])}</p>;
  return (
    <>
      <button className={className} disabled={!can} onClick={() => setOpen(true)}>
        <WarningIcon size={icon} />
        {tr('Reset emergency stop')}
      </button>
      {noteIn === undefined ? whyNot : noteIn && createPortal(whyNot, noteIn)}
      {open && <Question os={os} busy={busy} onYes={() => void confirm()} onClose={close} />}
    </>
  );
}

function Question({os, busy, onYes, onClose}: {os: boolean; busy: boolean; onYes: () => void; onClose: () => void}) {
  // a second tap meant for the button under it doesn't answer it
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setFresh(false), TAP_LOCK_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <AwaySheet
      title={tr('Reset emergency stop remotely?')}
      onClose={onClose}
      buttons={
        <>
          <button type="button" disabled={fresh || busy} onClick={onYes}>
            {tr('Reset emergency stop')}
          </button>
          <button type="button" data-primary onClick={onClose}>
            {tr('Cancel')}
          </button>
        </>
      }
    >
      <p>{tr("When you're away, you can't see who is near the mower.")}</p>
      {os ? (
        <>
          <p>{tr("Only reset the emergency stop if you're sure nobody is nearby.")}</p>
          <p>{tr("The mower won't continue mowing on its own afterward.")}</p>
        </>
      ) : (
        <>
          <p>
            <strong>{tr('After resetting the emergency stop, the mower may continue mowing on its own right away, with the blade running.')}</strong>
          </p>
          <p>{tr("Only reset it if you're sure nobody is nearby.")}</p>
        </>
      )}
    </AwaySheet>
  );
}
