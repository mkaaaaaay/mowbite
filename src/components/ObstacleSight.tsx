'use client';

import {useSightLost} from '@/hooks/useObstacles';
import {DRIVING, useMowerStateValue} from '@/hooks/useMowerState';
import {describe} from '@/lib/events';
import {tr} from '@/lib/i18n';
import shared from './AutoUpdate.module.css';
import styles from './HostOs.module.css';

type Sight = NonNullable<ReturnType<typeof useSightLost>>;
// why they don't see, as the event says it
const sightText = (s: Sight) => describe({id: '', t: 0, type: 'OBSTACLE_SIGHT', ok: false, reason: s.reason ?? undefined, source: s.source}).text;

// MowBite OS's obstacle sensors without sight while the mower is out on its own (not in recording mode): it carries on
export function SightBanner() {
  const sight = useSightLost();
  const out = useMowerStateValue((l) => {
    const s = l.state?.current_state ?? '';
    return DRIVING.has(s) && s !== 'AREA_RECORDING';
  });
  if (!sight || !out) return null;
  return (
    <div className={[styles.box, shared.warn, styles.banner].join(' ')} data-sight-lost="">
      <b>{sightText(sight)}</b>
      <span>{tr("The mower carries on without it and doesn't see what's in its way. Keep an eye on it.")}</span>
    </div>
  );
}

// the same before a start, which it doesn't hold back
export function SightAtStart({className}: {className: string}) {
  const sight = useSightLost();
  if (!sight) return null;
  return (
    <p className={className} data-sight-start="">
      {`${sightText(sight)}. ${tr("Starting works, but the mower won't see what's in its way.")}`}
    </p>
  );
}
