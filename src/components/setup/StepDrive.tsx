'use client';

import {Announced} from '@/components/Announced';
import {DataRollbackCard} from '@/components/DataRollbackCard';
import {FirmwareBanner} from '@/components/Firmware';
import {HardwareOff} from '@/components/HostOs';
import JobNote from '@/components/JobNote';
import {SightAtStart, SightBanner} from '@/components/ObstacleSight';
import {useRecordingJob} from '@/components/RecordingWatch';
import {useCharger} from '@/hooks/useDock';
import {useDriveGuard} from '@/hooks/useDriveGuard';
import {useJustTurned} from '@/hooks/useEmergencyReset';
import {HOME_QUESTION, sendCall, setsOff, useCommandNote, useMowerActions, useTapLock} from '@/hooks/useMowerActions';
import {useMowerState, useMowerStateValue} from '@/hooks/useMowerState';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {tr} from '@/lib/i18n';
import {ACTION, RPC} from '@/lib/openmower';
import {driveButton, drivenParts} from '@/lib/setupDrive';
import {plainIdle} from '@/lib/status';
import Link from 'next/link';
import {useState} from 'react';
import {StateMark} from './StateMark';
import parts from './StepParts.module.css';
import styles from './SetupStep.module.css';

// ("Left the dock" is the event's too, "Dock verlassen" there)
const ROWS = {en: ['Left the dock', 'Driving into the dock', 'On the contacts'], de: ['Drove off', 'Driving into the dock', 'On the contacts']};

const STOPS: string[] = [ACTION.abortUndocking, ACTION.abortDocking];

// how far the drive out of the dock and back is, by the mower's state. passed: the step just got its tick
export function DriveParts({passed, lang}: {passed: boolean; lang: string}) {
  const rows = lang === 'de' ? ROWS.de : ROWS.en;
  const current = useMowerStateValue((l) => l.state?.current_state);
  return (
    <ol className={parts.parts} data-drive>
      {drivenParts(current, passed).map((state, i) => (
        <li key={rows[i]} className={parts.part} data-state={state}>
          <StateMark state={state} />
          <span className={parts.text}>
            <b>{tr(rows[i])}</b>
          </span>
        </li>
      ))}
    </ol>
  );
}

// what the dashboard says over its buttons, for a drive from here: what keeps the mower from starting, and obstacle
// sensors without sight on the way
export function DriveNotes() {
  return (
    <>
      <HardwareOff banner />
      <FirmwareBanner />
      <DataRollbackCard />
      <SightBanner />
    </>
  );
}

// out of the dock, home and stopping it, in the step like on the dashboard. children: the step's own buttons, away while
// the mower is on its way
export function DriveButtons({children}: {children: React.ReactNode}) {
  const link = useMowerState();
  const {state} = link;
  const guard = useDriveGuard(link);
  const {hasAction, publishAction} = useMowerActions();
  const methods = useRpcMethods();
  const note = useCommandNote();
  const [asks, setAsks] = useState(false);
  const idle = !!state && plainIdle(state);
  const charger = useCharger(state);
  // idle on the lawn: home by itself, where the mower can do that
  const homeFromIdle = idle && !charger && !!methods?.has(RPC.dockingStart);
  const wanted = !state || state.emergency || guard.hardwareOff ? null : driveButton(state, charger, homeFromIdle);
  const button = wanted && (homeFromIdle || hasAction(wanted.id) || guard.noStartNow(wanted.id)) ? wanted : null;
  const [tapped, setTapped] = useTapLock(button?.id);
  const ask = asks && homeFromIdle && guard.live && !state?.emergency;
  if (asks && !ask) setAsks(false);
  // one button takes the place of the other: a tap meant for the one before doesn't set the mower off, nor answers the
  // question it just brought up
  const goes = !!button && setsOff(button.id);
  const {drop} = useRecordingJob();
  const oldJob = button?.id === ACTION.startMowing && (drop === 'left' || drop === 'doubt') && hasAction(ACTION.resetJob);
  const justThere = useJustTurned(goes);
  const justAsked = useJustTurned(ask);
  if (guard.announced) return <Announced slim />;
  // (the setup only goes at home, stopping from anywhere)
  const off = !!button && (guard.isOff(button.id, tapped, justThere) || justAsked || (goes && !!guard.away));
  const send = () => {
    if (!button) return;
    if (homeFromIdle && !ask) return setAsks(true);
    setAsks(false);
    setTapped(button.id);
    if (homeFromIdle) sendCall(RPC.dockingStart);
    else publishAction(button.id);
  };
  return (
    <>
      {ask && <p className={styles.said}>{tr(HOME_QUESTION)}</p>}
      {!ask && note && (
        <p className={note.warn ? `${styles.said} ${styles.warns}` : styles.said} role="status">
          {note.text}
        </p>
      )}
      {!ask && !note && idle && guard.whyNoStart && !homeFromIdle && <p className={styles.said}>{guard.whyNoStart}</p>}
      {/* said before a start, it isn't held back */}
      {goes && <SightAtStart className={styles.said} warn={styles.warns} />}
      {oldJob && <JobNote className={`${styles.said} ${styles.warns}`} />}
      {button && (
        <button type="button" className={styles.button} data-primary={!STOPS.includes(button.id) || undefined} data-command={button.id} disabled={off} onClick={send}>
          {tr(ask ? 'Drive home' : button.label)}
        </button>
      )}
      {ask ? (
        <button type="button" className={styles.button} onClick={() => setAsks(false)}>
          {tr('Cancel')}
        </button>
      ) : (
        (idle || !state) && children
      )}
      {/* an interrupted mow is dropped on the dashboard */}
      {oldJob && (
        <Link href="/" className={styles.button}>
          {tr('Dashboard')}
        </Link>
      )}
    </>
  );
}
