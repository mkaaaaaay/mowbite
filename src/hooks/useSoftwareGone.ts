'use client';

import {loadUpdate, missingOf, noFirmware} from '@/lib/autoUpdate';
import {useMowbiteOs} from '@/lib/mowerOs';
import {useEffect, useState} from 'react';
import {useMowerStateValue} from './useMowerState';

const LOOK_MS = 60_000;

export type SoftwareGone = 'firmware' | 'openmower';

// what the updater says the mower is without: firmware on its board or OpenMower, null for neither, no updater and
// MowBite OS. Only asked while no state comes and nothing else either, then once a minute
export function useSoftwareGone(): SoftwareGone | null {
  const os = useMowbiteOs();
  const without = useMowerStateValue((l) => (l.overdue && !l.silent) || l.unreachable);
  const [gone, setGone] = useState<SoftwareGone | null>(null);
  const ask = without && !os;
  useEffect(() => {
    if (!ask) return;
    let stop = false;
    const look = () =>
      void loadUpdate().then(
        (s) => {
          if (!stop) setGone(!s ? null : noFirmware(s) ? 'firmware' : missingOf(s) ? 'openmower' : null);
        },
        // (without an answer it stays as it was)
        () => {},
      );
    look();
    const t = setInterval(look, LOOK_MS);
    return () => {
      stop = true;
      clearInterval(t);
      setGone(null);
    };
  }, [ask]);
  return gone;
}
