'use client';

import {useSightLost} from '@/hooks/useObstacles';
import {isOut, useMowerStateValue} from '@/hooks/useMowerState';
import {describe} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {NO_POSE, sightWarns} from '@/lib/obstacles';
import {ALIGNING} from '@/lib/openmower';
import {aligning} from '@/lib/status';
import shared from './AutoUpdate.module.css';
import styles from './HostOs.module.css';

type Sight = NonNullable<ReturnType<typeof useSightLost>>;
// why they don't see, as the event says it
const sightText = (s: Sight) => describe({id: '', t: 0, type: 'OBSTACLE_SIGHT', ok: false, reason: s.reason ?? undefined, source: s.source}).text;

// MowBite OS's obstacle sensors without sight while the mower is out on its own (not in recording mode): it carries on
export function SightBanner() {
  const sight = useSightLost();
  const state = useMowerStateValue((l) => (!l.state || !isOut(l.state) ? '' : aligning(l.state) ? ALIGNING : l.state.current_state));
  if (!sight || !state || state === 'AREA_RECORDING' || !sightWarns(sight, state)) return null;
  return (
    <div className={[styles.box, shared.warn, styles.banner].join(' ')} data-sight-lost="">
      <b>{sightText(sight)}</b>
      <span>{tr("The mower carries on without it and doesn't see what's in its way. Keep an eye on it.")}</span>
    </div>
  );
}

// the same before a start, which it doesn't hold back. without a heading yet (NO_POSE) only a note: it comes as the
// mower sets off
export function SightAtStart({className, warn}: {className: string; warn: string}) {
  const sight = useSightLost();
  if (!sight) return null;
  if (sight.reason === NO_POSE)
    return (
      <p className={className} data-sight-start="note">
        {tr('Heading not known yet. Obstacle detection runs once the mower knows its position and heading; the heading comes as it sets off.')}
      </p>
    );
  return (
    <p className={[className, warn].join(' ')} data-sight-start="">
      {`${sightText(sight)}. ${tr("Starting works, but the mower won't see what's in its way.")}`}
    </p>
  );
}
