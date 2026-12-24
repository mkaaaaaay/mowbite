'use client';

import {BladeIcon} from '@/components/icons';
import PressButton from '@/components/PressButton';
import {useBladeOff} from '@/hooks/useBladeOff';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {tr, useLang} from '@/lib/i18n';
import {manualBlade, MANUAL_PAGE} from '@/lib/manualMowing';
import {useWholeScreenBox} from '@/lib/wholeScreen';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {createPortal} from 'react-dom';
import styles from './ManualMowingBar.module.css';

// While the mower mows by hand (lib/manualMowing): said on every page but its own at one place over its lower edge, it
// lies on the page and moves nothing. With the blade on it turns red and has blade off, always at the same spot. The
// blade counts as on until the mower reports it off, an answer to blade off alone changes nothing here; without a fresh
// state it may be on by now and is said so. Over a picture on the whole screen it's drawn in that picture
export default function ManualMowingBar() {
  useLang();
  const blade = useMowerStateValue((l) => manualBlade(l.state));
  const live = useMowerStateValue(isLive);
  const whole = useWholeScreenBox();
  const own = usePathname().replace(/(.)\/$/, '$1') === MANUAL_PAGE;
  const {off, waits, why} = useBladeOff(blade);
  if (blade === null || own) return null;
  const on = blade || !live;
  const bar = (
    <div className={[styles.bar, on ? styles.on : '', whole ? styles.whole : ''].join(' ')} data-manual-bar data-no-swipe>
      <BladeIcon size={18} />
      <div className={styles.text}>
        <span role="status">{tr(!live ? 'Mowing by hand · blade may be on' : blade ? 'Mowing by hand · blade on' : 'Mowing by hand')}</span>
        {why && <span role="alert">{why}</span>}
      </div>
      <Link className={styles.open} href={MANUAL_PAGE}>
        {tr('Open')}
      </Link>
      {/* never locked, not while one waits for its answer either: switching off hangs on nothing */}
      {on && (
        <PressButton className={waits ? styles.waits : undefined} aria-busy={waits || undefined} onPress={off} now>
          <BladeIcon size={16} />
          {tr('Blade off')}
        </PressButton>
      )}
    </div>
  );
  return whole ? createPortal(bar, whole) : bar;
}
