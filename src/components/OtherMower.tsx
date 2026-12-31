'use client';

import {useAtHome} from '@/hooks/useAway';
import {tr, useLang} from '@/lib/i18n';
import {confirmMower, selectedMower} from '@/lib/mowers';
import Link from 'next/link';
import shared from './AutoUpdate.module.css';
import styles from './HostOs.module.css';

// Another mower than the one of this entry answers at its address: nothing but the stop goes out until the owner says
// it's this one (lib/homeMower)
export default function OtherMower() {
  useLang();
  const {who, said} = useAtHome();
  if (who !== 'other') return null;
  return (
    <div className={[styles.box, shared.error, shared.banner].join(' ')} data-other-mower role="alert">
      <strong>{tr('Is this your mower "{name}"?', {name: selectedMower()?.name || tr('Mower')})}</strong>
      <span>{tr("A different mower is now responding at this address. Until you confirm this, the app won't send it any commands except STOP.")}</span>
      <button type="button" className={shared.control} disabled={said === undefined} onClick={confirmMower}>
        {tr('Yes, this is my mower')}
      </button>
      <Link href="/settings#mowers">{tr('Mowers and their addresses are in the settings.')}</Link>
    </div>
  );
}
