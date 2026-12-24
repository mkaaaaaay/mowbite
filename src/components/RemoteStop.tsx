'use client';

import PressButton from '@/components/PressButton';
import {useBladeTurning} from '@/hooks/useBladeStop';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {tr, useLang} from '@/lib/i18n';
import {useAuth} from '@/lib/auth/ui';
import {useOsApi} from '@/lib/mowerOs';
import {REMOTE_STOP_API, sendStop, type StopResult} from '@/lib/remoteStop';
import {plainIdle} from '@/lib/status';
import {useEffect, useSyncExternalStore} from 'react';
import styles from './RemoteStop.module.css';

type Said = StopResult | 'sending' | null;

const SAID: Record<StopResult | 'sending', string> = {
  sending: 'Stop sent, waiting for the mower…',
  stopped: 'Mower stopped, the emergency stop is on.',
  at_rest: 'The mower stands still, nothing was stopped. If it drives off, press again.',
  unreached: 'The stop is not confirmed. Press STOP on the mower.',
};
// how long an answer stays before it goes by itself
const SHOWN_MS = 10000;

// the answer to the last press, one for the page's button and the one of a layer over it: it stays when the layer goes
let said: Said = null;
let hide: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const say = (s: Said) => {
  said = s;
  listeners.forEach((l) => l());
};

async function stop() {
  clearTimeout(hide);
  say('sending');
  const r = await sendStop();
  say(r);
  clearTimeout(hide);
  hide = setTimeout(() => say(null), SHOWN_MS);
}

// stops drawn in a remote control over the whole screen: the page's own gives way to them meanwhile
let sidewaysShown = 0;
const heard = new Set<() => void>();
const onSideways = (l: () => void) => {
  heard.add(l);
  return () => void heard.delete(l);
};
const tell = () => heard.forEach((l) => l());

// MowBite OS's stop without a login on every page: one press stops a mower that drives or mows, no question first.
// Gone only while the mower is known to stand calmly (a current state of plain idle, no emergency, blade still), there
// in every other case: driving, calibrating, aligning, a setup step, an emergency, without the connection, before a
// state came, and while its answer is shown. Every layer over the page (sheet, panel, full screen) renders one inside
// it, at the same place; a press only stops, the layer under it doesn't get the tap. sideways: in the remote control
// over the whole screen, under its right pad (mowing by hand, where the blade goes on turning once the stick is let
// go). page: the layout's own, the only one that gives way to a sideways one; a layer over that screen keeps its own
export default function RemoteStop({sideways = false, page = false}: {sideways?: boolean; page?: boolean}) {
  useLang();
  const api = useOsApi();
  const resting = useMowerStateValue((l) => isLive(l) && !!l.state && plainIdle(l.state) && !l.state.emergency);
  const turning = useBladeTurning();
  const answer = useSyncExternalStore(subscribe, () => said, () => null);
  useEffect(() => {
    if (!sideways) return;
    sidewaysShown++;
    tell();
    return () => {
      sidewaysShown--;
      tell();
    };
  }, [sideways]);
  const givesWay = useSyncExternalStore(onSideways, () => page && sidewaysShown > 0, () => false);
  // a mower with a login (its status there) has the stop, also while this device isn't signed in and can't ask
  const login = !!useAuth().status;
  if ((api < REMOTE_STOP_API && !login) || (resting && !turning && !answer) || givesWay) return null;

  return (
    <div className={[styles.stop, sideways ? styles.sideways : ''].join(' ')} data-remote-stop="" data-no-swipe onClick={(e) => e.stopPropagation()}>
      {answer && (
        <div className={`${styles.said} ${answer === 'unreached' ? styles.bad : ''}`} role="status" onClick={() => say(null)}>
          <strong>{tr(SAID[answer])}</strong>
          {answer !== 'sending' && <span>{tr("This button doesn't replace STOP on the mower.")}</span>}
        </div>
      )}
      <PressButton type="button" className={styles.button} onPress={() => void stop()} now={sideways}>
        STOP
      </PressButton>
    </div>
  );
}
