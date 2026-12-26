'use client';

import PressButton from '@/components/PressButton';
import {sendCommand} from '@/hooks/useMowerActions';
import {isLive, useMowerState, type Announced as Drive} from '@/hooks/useMowerState';
import {useNow} from '@/hooks/useNow';
import {tr} from '@/lib/i18n';
import {ACTION, COMMAND, RPC} from '@/lib/openmower';
import styles from './Announced.module.css';

const SAYS: Record<string, string> = {
  [COMMAND[ACTION.startMowing].method]: 'Mowing starts in {n} s',
  [COMMAND[ACTION.resume].method]: 'Continuing in {n} s',
  [COMMAND[ACTION.goHome].method]: 'Driving to the dock in {n} s',
  [RPC.dockingStart]: 'Driving to the dock in {n} s',
};
// what calls it off: any of the mower's stopping calls does, the one for docking where it would dock
const callsOff = (d: Drive) => (d.command === RPC.dockingStart ? ACTION.abortDocking : ACTION.pause);

// MowBite OS says with light and sound that it's about to drive (robot_state.announced): what and in how long, and
// calling it off. in place of the other buttons meanwhile
export function Announced() {
  const link = useMowerState();
  const drive = link.state?.announced;
  const now = useNow(!!drive);
  if (!drive || !isLive(link)) return null;
  // (counted on from the last state)
  const n = Math.max(0, Math.ceil(drive.seconds_left - Math.max(0, now - link.lastAt) / 1000));
  return (
    <div className={styles.box} data-announced={drive.command}>
      <div role="timer">
        <strong>{tr(SAYS[drive.command] ?? SAYS[COMMAND[ACTION.startMowing].method], {n})}</strong>
        <span>{tr('The mower is giving a light and sound warning.')}</span>
      </div>
      <PressButton type="button" onPress={() => sendCommand(callsOff(drive))}>
        {tr('Cancel')}
      </PressButton>
    </div>
  );
}
