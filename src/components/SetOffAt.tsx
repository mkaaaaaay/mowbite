'use client';

import {useMower3d, useMowerLogo} from '@/hooks/useMower3d';
import type {MowerEvent} from '@/lib/events';
import {drawsModels} from '@/lib/mower3d/context';
import type {MowerKey} from '@/lib/mower3d/pick';
import {setOffAt, type SetOff} from '@/lib/setOff';
import {useEffect, useState} from 'react';
import styles from './SetOffAt.module.css';

// where on the mower a problem came from, on a picture of it. nothing for one that isn't at a part
export function SetOffAt({event}: {event: MowerEvent}) {
  const at = setOffAt(event);
  return at && <Shown at={at} />;
}

// nothing without a model of the mower or a graphics chip, else its room is held while it's drawn. the title next to it says
// the same, so none for a screen reader
function Shown({at: {parts, warn}}: {at: SetOff}) {
  const mower = useMower3d();
  const logo = useMowerLogo();
  const can = drawsModels();
  const list = parts.join();
  const key = mower && can ? `${mower} ${logo} ${warn} ${list}` : null;
  const [made, setMade] = useState<{key: string; url: string | null} | null>(null);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const done = (url: string | null) => !gone && setMade({key, url});
    import('@/lib/mower3d/setOffPicture')
      .then((m) => m.setOffPicture(mower as MowerKey, logo, {parts: list.split(','), warn}))
      .then(done, () => done(null));
    return () => {
      gone = true;
    };
  }, [key, mower, logo, warn, list]);
  const url = made && made.key === key ? made.url : undefined;
  if (mower === null || !can || url === null) return null;
  // eslint-disable-next-line @next/next/no-img-element -- a data url held in memory, nothing to optimise
  return url ? <img className={styles.picture} data-set-off-at={list} src={url} alt="" /> : <div className={styles.picture} data-set-off-at={list} aria-hidden />;
}
