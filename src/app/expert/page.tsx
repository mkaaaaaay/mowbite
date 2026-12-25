'use client';

import NoConnection from '@/components/NoConnection';
import {TitleRow} from '@/components/TopWeather';
import {useExpertTabs} from '@/hooks/useExpertTabs';
import {onState, stateNow, type MowerState} from '@/hooks/useMowerState';
import {createTrail, type ExpertTab} from '@/lib/expert';
import {tr, useLang} from '@/lib/i18n';
import {useEffect, useState} from 'react';
import Log from './Log';
import styles from './page.module.css';
import Position from './Position';
import Sensors from './Sensors';

const NAMES: Record<ExpertTab, string> = {log: 'Mower log', position: 'Position', sensors: 'Sensors'};

// The mower's log, where it is and all of its sensors, as MowBite OS has them. What's read here stays on the page and is
// gone with it
export default function ExpertPage() {
  useLang();
  const tabs = useExpertTabs();
  const [picked, setPicked] = useState<ExpertTab | null>(null);
  const tab = tabs?.find((t) => t === picked) ?? tabs?.[0];
  // from the opening of the page on, whichever tab is shown
  const [trail] = useState(createTrail);
  useEffect(() => {
    const add = (s: MowerState) => document.visibilityState === 'visible' && trail.add({x: s.pose.x, y: s.pose.y, t: Date.now() / 1000});
    const now = stateNow();
    if (now) add(now);
    return onState(add);
  }, [trail]);
  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <TitleRow back className={styles.titleRow}>
          <h1>{tr('Expert')}</h1>
        </TitleRow>
        {!tabs ? (
          <NoConnection />
        ) : (
          <>
            {tabs.length === 0 && <p className={styles.dim}>{tr("This mower doesn't support the expert page.")}</p>}
            {tabs.length > 0 && (
              <div className={styles.tabs}>
                {tabs.map((t) => (
                  <button key={t} className={t === tab ? styles.on : undefined} aria-pressed={t === tab} onClick={() => setPicked(t)}>
                    {tr(NAMES[t])}
                  </button>
                ))}
              </div>
            )}
            {tab === 'log' && <Log />}
            {tab === 'position' && <Position trail={trail} />}
            {tab === 'sensors' && <Sensors />}
          </>
        )}
      </main>
    </div>
  );
}
