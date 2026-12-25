'use client';

import {useAwayOther} from '@/hooks/useAway';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {tr} from '@/lib/i18n';
import Link from 'next/link';
import {WifiOffIcon} from './icons';
import styles from './NoConnection.module.css';

// In place of what comes from the mower while there is nothing of it yet: connecting, after a while that the mower can't
// be reached and the way to its address. children: what the page says once it's connected, else that it waits
export default function NoConnection({children}: {children?: React.ReactNode}) {
  const connected = useMowerStateValue((l) => l.connected);
  const unreachable = useMowerStateValue((l) => l.unreachable);
  const other = useAwayOther();
  if (connected) return children ?? <p className={styles.waiting}>{tr('waiting for the mower…')}</p>;
  if (!unreachable) return <p className={styles.waiting}>{tr('connecting…')}</p>;
  return (
    <section className={styles.card} data-card="unreachable">
      <WifiOffIcon size={26} />
      <div>
        <p>{tr(other ? 'A different mower is responding at this address.' : "Can't reach the mower. Is it turned on and on the same network?")}</p>
        <Link href="/settings#mowers">
          {tr('Mowers and their addresses are in the settings.')} <span aria-hidden="true">›</span>
        </Link>
      </div>
    </section>
  );
}
