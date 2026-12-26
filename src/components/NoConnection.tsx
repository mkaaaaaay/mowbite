'use client';

import {useAwayOther} from '@/hooks/useAway';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {useSoftwareGone, type SoftwareGone} from '@/hooks/useSoftwareGone';
import {NO_OPENMOWER} from '@/lib/autoUpdate';
import {tr} from '@/lib/i18n';
import Link from 'next/link';
import type {ReactNode} from 'react';
import {UpdateIcon, WifiOffIcon} from './icons';
import styles from './NoConnection.module.css';

// In place of what comes from the mower while there is nothing of it yet: connecting, after a while that the mower can't
// be reached and the way to its address, or that it's without its firmware or OpenMower. children: what the page says once it's connected, else that it waits
export default function NoConnection({children}: {children?: ReactNode}) {
  const connected = useMowerStateValue((l) => l.connected);
  const unreachable = useMowerStateValue((l) => l.unreachable);
  const other = useAwayOther();
  const gone = useSoftwareGone();
  if (gone) return <NoSoftware what={gone} />;
  if (connected) return children ?? <p className={styles.waiting}>{tr('waiting for the mower…')}</p>;
  if (!unreachable) return <p className={styles.waiting}>{tr('connecting…')}</p>;
  return (
    <Card name="unreachable" icon={<WifiOffIcon size={26} />} href="/settings#mowers" link={tr('Mowers and their addresses are in the settings.')}>
      {tr(other ? 'A different mower is responding at this address.' : "Can't reach the mower. Is it turned on and on the same network?")}
    </Card>
  );
}

const GONE: Record<SoftwareGone, string> = {
  firmware: "The mower's board has no working firmware right now. The mower can't drive or mow until firmware is installed.",
  openmower: NO_OPENMOWER,
};

// why no state comes from the mower, with the way to the updates
const NoSoftware = ({what}: {what: SoftwareGone}) => (
  <Card name={`no-${what}`} icon={<UpdateIcon size={26} />} href="/settings#update" link={tr('To the updates')}>
    {tr(GONE[what])}
  </Card>
);

// the same on a page that still has the mower's last state
export function SoftwareNote() {
  const gone = useSoftwareGone();
  return gone && <NoSoftware what={gone} />;
}

function Card({name, icon, href, link, children}: {name: string; icon: ReactNode; href: string; link: string; children: ReactNode}) {
  return (
    <section className={styles.card} data-card={name}>
      {icon}
      <div>
        <p>{children}</p>
        <Link href={href}>
          {link} <span aria-hidden="true">›</span>
        </Link>
      </div>
    </section>
  );
}
