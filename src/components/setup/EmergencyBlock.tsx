'use client';

import {EmergencyReset} from '@/components/EmergencyReset';
import {WarningIcon} from '@/components/icons';
import {tr} from '@/lib/i18n';
import styles from './EmergencyBlock.module.css';

// The emergency of the part before still holds: released here, the step goes on (or runs out at its time)
export function EmergencyBlock() {
  return (
    <div className={styles.block} role="alert">
      <div className={styles.head}>
        <span className={styles.sign}>
          <WarningIcon size={24} />
        </span>
        <h3>{tr('Emergency stop')}</h3>
      </div>
      <p>{tr('The emergency stop is still on. The next action counts once it is cleared.')}</p>
      <EmergencyReset warn={styles.refused} button={styles.button} />
    </div>
  );
}
