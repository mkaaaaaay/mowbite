'use client';

import {useJustTurned} from '@/hooks/useEmergencyReset';
import {useMowerActions} from '@/hooks/useMowerActions';
import {isLive, useMowerState} from '@/hooks/useMowerState';
import {reasonSentence} from '@/lib/events';
import {cmText, tr, useLang} from '@/lib/i18n';
import {bladeSizes, discOf, JOB_IN_WAY, num, ONLY_IDLE, type BladeSize, type Geometry} from '@/lib/mowerBody';
import {ACTION} from '@/lib/openmower';
import {useUpdateStatus} from '@/lib/osUpdate';
import {plainIdle} from '@/lib/status';
import Link from 'next/link';
import {useState} from 'react';
import styles from './BladeDisc.module.css';

// the discs of a mower that comes with more than one, by name with the width in whole cm
export const DISC_NAMES: Record<BladeSize['id'], string> = {small: 'Small', large: 'Large'};
export const discCm = (b: BladeSize) => `${Math.round(b.value * 100)} cm`;
const MOUNTED: Record<BladeSize['id'], string> = {small: 'Is the small disc installed?', large: 'Is the large disc installed?'};

// Switching between the blade discs in the settings: asked first by the name of the disc, then it counts at once.
// onSwitch: writes it, its error is the card's
export function BladeDiscSwitch({geo, busy, onSwitch}: {geo: Geometry; busy: boolean; onSwitch: (b: BladeSize) => Promise<void>}) {
  const german = useLang() === 'de';
  const link = useMowerState();
  const {hasAction} = useMowerActions();
  const update = useUpdateStatus()?.status.phase;
  const [picked, setPicked] = useState<BladeSize | null>(null);
  const mounted = discOf(geo);
  const updates = update === 'switching' || update === 'checking';
  const jobOpen = hasAction(ACTION.resetJob);
  const idle = isLive(link) && !!link.state && plainIdle(link.state);
  const free = idle && !jobOpen && !updates;
  const asks = free && !!picked;
  if (picked && !free) setPicked(null);
  // the question comes up under the finger
  const justAsked = useJustTurned(asks);
  return (
    <div className={styles.disc} data-disc={mounted?.id ?? 'other'}>
      <span className={styles.name}>{tr('Blade disc')}</span>
      <div className={styles.segment} role="group" aria-label={tr('Blade disc')}>
        {bladeSizes(geo).map((b) => (
          <button key={b.id} type="button" aria-pressed={b.id === mounted?.id} disabled={!free || busy} onClick={() => setPicked(b.id === mounted?.id ? null : b)}>
            <b>{tr(DISC_NAMES[b.id])}</b> {discCm(b)}
          </button>
        ))}
      </div>
      {!mounted && <p className={styles.said}>{tr('Currently set to {cm} cm.', {cm: cmText(num(geo, 'mower_width'))})}</p>}
      {link.state && !free && <p className={styles.said}>{updates ? reasonSentence('HOLD', 'HOLD', {}) : tr(idle ? JOB_IN_WAY : ONLY_IDLE)}</p>}
      {idle && jobOpen && (
        <Link href="/" className={styles.away}>
          {tr('Dashboard')}
        </Link>
      )}
      {asks && (
        <div className={styles.ask} role="group" aria-label={tr(MOUNTED[picked.id])}>
          <b>{tr(MOUNTED[picked.id])}</b>
          <div className={styles.answers}>
            <button type="button" onClick={() => setPicked(null)}>
              {tr('Cancel')}
            </button>
            <button type="button" data-primary disabled={busy || justAsked} onClick={() => void onSwitch(picked).finally(() => setPicked(null))}>
              {/* ("Switch" is the one to MowBite OS, "Umsteigen") */}
              {german ? tr('Change over') : tr('Switch')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
