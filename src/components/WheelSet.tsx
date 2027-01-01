'use client';

import {useSizesHeld} from '@/hooks/useSizesHeld';
import {tr} from '@/lib/i18n';
import type {WheelSetId} from '@/lib/mower3d/models';
import {wheelSets, type Geometry} from '@/lib/mowerBody';
import {CheckIcon} from './icons';
import styles from './WheelSet.module.css';
import newWheels from './wheels-new.webp';
import oldWheels from './wheels-old.webp';

// the sets of wheels of a mower that comes with more than one
export const WHEEL_SETS: Record<WheelSetId, {name: string; picture: string}> = {
  old: {name: 'Old wheels', picture: oldWheels.src},
  new: {name: 'New wheels', picture: newWheels.src},
};
export const WheelPicture = ({id}: {id: WheelSetId}) => (
  // eslint-disable-next-line @next/next/no-img-element -- as small as it's shown, nothing to optimise
  <img src={WHEEL_SETS[id].picture} width={oldWheels.width} height={oldWheels.height} alt="" />
);

// Saying which wheels are on in the settings. It counts at once and without a question, only how the mower looks changes.
// onSwitch: writes it, its error is the card's
export function WheelSetSwitch({geo, busy, onSwitch}: {geo: Geometry; busy: boolean; onSwitch: (id: WheelSetId) => void}) {
  const {held, why} = useSizesHeld();
  const on = geo.wheel_set ?? null;
  return (
    <div className={styles.wheels} data-wheels={on ?? 'none'}>
      <span className={styles.name}>{tr('Wheel set')}</span>
      <div className={styles.sets} role="group" aria-label={tr('Wheel set')} data-held={held || undefined} data-picked={!!on || undefined}>
        {wheelSets(geo).map((id) => (
          <button key={id} type="button" aria-pressed={id === on} disabled={held || busy} onClick={() => id !== on && onSwitch(id)}>
            <WheelPicture id={id} />
            <b>{tr(WHEEL_SETS[id].name)}</b>
            {id === on && (
              <i>
                <CheckIcon size={13} />
              </i>
            )}
          </button>
        ))}
      </div>
      {why && <p className={styles.said}>{why}</p>}
    </div>
  );
}
