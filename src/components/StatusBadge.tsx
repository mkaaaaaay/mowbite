'use client';

import {useDock} from '@/hooks/useDock';
import {useEmergencyReasons} from '@/hooks/useEmergencyReasons';
import {isLive, useMowerState} from '@/hooks/useMowerState';
import {useRecentRuns} from '@/hooks/useRecentRuns';
import {emergencyText} from '@/lib/events';
import {useHardwareOff} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {useMowbiteOs, useOsApi} from '@/lib/mowerOs';
import {emergencySince} from '@/lib/roslog';
import {hardwareOffHead, staleText, stateHead} from '@/lib/status';
import Link from 'next/link';
import styles from './StatusBadge.module.css';

// What the mower is doing, next to a page's title in the colour of its state. A tap goes to the overview. reason: with
// why the emergency stop is on. still: only said, for a page that drives the mower and ends that when it's left
export default function StatusBadge({reason = false, still = false}: {reason?: boolean; still?: boolean}) {
  const link = useMowerState();
  const {state} = link;
  const os = useMowbiteOs();
  const api = useOsApi();
  const hardwareOff = useHardwareOff();
  const asks = reason && !hardwareOff && !!state?.emergency;
  // the runs tell on MowBite OS (from api 4 on) whether it really charges, and since when an emergency stop is on: only
  // asked for while one of them shows
  const recent = useRecentRuns(state?.current_state, api >= 4 && (state?.current_state === 'IDLE' || asks));
  const {docked, charge, confirmed} = useDock(state, recent);
  const why = useEmergencyReasons(asks, emergencySince(recent?.today));
  if (!state) return null;

  const {title, tone} = hardwareOff ? hardwareOffHead() : stateHead(state, docked, charge, confirmed);
  const because = why ? `: ${emergencyText(why)}` : '';
  const text = title + because;
  // no connection or no fresh state: the state is old, greyed out as on the overview
  const live = isLive(link);
  const said = live || link.resuming ? text : `${text} (${staleText(link, os)})`;
  const className = [styles.badge, styles[tone], because ? styles.whole : '', live ? '' : styles.stale].filter(Boolean).join(' ');
  if (still)
    return (
      <span className={className} title={said} data-status={tone}>
        <span>{text}</span>
      </span>
    );
  const name = `${said}, ${tr('To the dashboard')}`;
  return (
    <Link href="/" className={className} title={name} aria-label={name} data-status={tone}>
      <span>{text}</span>
    </Link>
  );
}
