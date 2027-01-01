'use client';

import {useAway} from '@/hooks/useAway';
import {tr, useLang} from '@/lib/i18n';
import styles from './AwayBadge.module.css';

// on every page while the app reaches the mower from away
export default function AwayBadge() {
  useLang();
  if (!useAway()) return null;
  return (
    <div className={styles.badge} role="status" data-away>
      {tr('Connected remotely. Some things only work at home.')}
    </div>
  );
}
