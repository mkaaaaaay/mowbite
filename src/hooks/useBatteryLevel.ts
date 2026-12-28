'use client';

import {loadLevel} from '@/lib/battery';
import {containerHas, mowerHas, useUpdates} from '@/lib/updates';
import {useEffect, useState} from 'react';

// the last one read and when battery.awk worked it out: a page opened again shows it right away, a read that fails
// keeps it until it's two minutes old
let last: {pct: number; at: number} | null = null;
const kept = () => (last && Date.now() - last.at <= 120000 ? last.pct : undefined);

// how full the battery is in % from the container (battery.cgi?level), every 20 s while the page is open. undefined:
// not known (an older container, MowBite not running as one, another board), OpenMower's percentage is shown then.
// wanted false: not asked for
export function useBatteryLevel(wanted = true): number | undefined {
  const {level, none} = useUpdates();
  const enabled = containerHas(level, 'level');
  const [pct, setPct] = useState(kept);
  // the container's version not known yet (the mower wasn't there when the app came up): asked again
  useEffect(() => {
    if (!wanted || level !== null || none) return;
    const every = setInterval(() => void mowerHas('level'), 20000);
    return () => clearInterval(every);
  }, [wanted, level, none]);
  useEffect(() => {
    if (!wanted || !enabled) return;
    let alive = true;
    const get = () =>
      void loadLevel().then((l) => {
        if (l) last = {pct: l.pct, at: Date.now() - l.age * 1000};
        else if (l === null) last = null;
        if (alive) setPct(kept());
      });
    get();
    const every = setInterval(get, 20000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, [wanted, enabled]);
  return enabled ? pct : undefined;
}
