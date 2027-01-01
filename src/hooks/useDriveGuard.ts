'use client';

import {useAtHome, useAway} from '@/hooks/useAway';
import {useJustReset, useJustTurned} from '@/hooks/useEmergencyReset';
import {lockedAfter, setsOff, useMowerActions} from '@/hooks/useMowerActions';
import {isLive, type MowerLink} from '@/hooks/useMowerState';
import {useFirmwareHeld} from '@/lib/firmware';
import {useHardwareOff} from '@/lib/hostOs';
import {ACTION} from '@/lib/openmower';
import {useGoingOff} from '@/lib/powerOff';
import {noStartText} from '@/lib/startReason';
import {plainIdle} from '@/lib/status';

// what holds back the drive buttons of the dashboard and of the setup's steps
export function useDriveGuard(link: MowerLink) {
  const {state} = link;
  const {noStart} = useMowerActions();
  // offline or no fresh state: what's shown is old and commands wouldn't arrive, so the buttons are off
  const live = isLive(link);
  const justReset = useJustReset(!!state?.emergency);
  // a drive announced: its box is in place of the buttons, what sets the mower off is held back for a moment after it
  const announced = live && !!state?.announced && !state.emergency;
  const justAnnounced = useJustTurned(!announced);
  // one not confirmed as the own one is only shown: an OpenMower from away, another mower than before at home. right after
  // that is confirmed what sets it off is held back, the buttons moved up under the finger
  const away = useAway();
  const atHome = useAtHome().who;
  const onlyShown = away?.who === 'look' || atHome !== 'known';
  const justConfirmed = useJustTurned(atHome === 'known');
  // the drivers off after the installation: that, not the emergency it reports without them
  const hardwareOff = useHardwareOff();
  // a start the mower doesn't take right now stays there greyed out, with why under it
  const canStart = !!state && plainIdle(state) && !state.emergency && !hardwareOff;
  // held for its firmware (the banner says it): nothing sets it off
  const firmwareHeld = useFirmwareHeld();
  const whyNoStart = canStart && !(firmwareHeld && noStart === 'FIRMWARE_LOCKED') ? noStartText(noStart) : null;
  const noStartNow = (id: string) => id === ACTION.startMowing && (whyNoStart !== null || (canStart && firmwareHeld));
  // (on its way out of the dock to go off nothing else starts, nor on the lawn before it's off)
  const goingOff = useGoingOff();
  const heldNow = goingOff || justReset || justAnnounced || justConfirmed;
  // tapped: the button tapped last (useTapLock), more: what else holds back a start on this page
  const isOff = (id: string, tapped: string | null, more = false) =>
    !live ||
    onlyShown ||
    noStartNow(id) ||
    ((firmwareHeld || heldNow || more) && setsOff(id)) ||
    (justReset && id === ACTION.goHome) ||
    (!!tapped && lockedAfter(tapped, id));
  return {live, away, onlyShown, announced, justReset, hardwareOff, goingOff, whyNoStart, noStartNow, isOff};
}
