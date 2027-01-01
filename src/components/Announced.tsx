'use client';

import PressButton from '@/components/PressButton';
import {sendCommand} from '@/hooks/useMowerActions';
import {announcedLeft, isLive, useMowerState, type Announced as Drive} from '@/hooks/useMowerState';
import {useNow} from '@/hooks/useNow';
import {tr} from '@/lib/i18n';
import {ACTION, COMMAND, RPC} from '@/lib/openmower';
import styles from './Announced.module.css';

const SAYS: Record<string, string> = {
  [COMMAND[ACTION.startMowing].method]: 'Mowing starts in {n} s',
  [COMMAND[ACTION.resume].method]: 'Continuing in {n} s',
  [COMMAND[ACTION.goHome].method]: 'Driving to the dock in {n} s',
  [RPC.dockingStart]: 'Driving to the dock in {n} s',
  [RPC.undockingStart]: 'The mower will leave the dock in {n} s.',
};
// what calls it off: any of the mower's stopping calls does, the one of its own drive where it would dock or leave the dock
const callsOff = (d: Drive) =>
  d.command === RPC.dockingStart ? ACTION.abortDocking : d.command === RPC.undockingStart ? ACTION.abortUndocking : ACTION.pause;

// MowBite OS says with light and sound that it's about to drive (robot_state.announced): what and in how long, and
// calling it off. in place of the other buttons meanwhile. slim: in one row
export function Announced({slim}: {slim?: boolean}) {
  const link = useMowerState();
  const drive = link.state?.announced;
  const now = useNow(!!drive);
  if (!drive || !isLive(link)) return null;
  const n = announcedLeft(drive, link.lastAt, now);
  return (
    <div className={slim ? `${styles.box} ${styles.slim}` : styles.box} data-announced={drive.command}>
      <div role="timer">
        <strong>{tr(SAYS[drive.command] ?? SAYS[COMMAND[ACTION.startMowing].method], {n})}</strong>
        {!slim && <span>{tr('The mower is giving a light and sound warning.')}</span>}
      </div>
      <PressButton type="button" onPress={() => sendCommand(callsOff(drive))}>
        {tr('Cancel')}
      </PressButton>
    </div>
  );
}
