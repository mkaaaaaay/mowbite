import type {Firmware, FirmwareJob} from '@/lib/firmware';
import {drawsModels} from '@/lib/mower3d/context';
import {ownBoards} from '@/lib/mower3d/mower';
import {MOWERS} from '@/lib/mower3d/mowers';
import type {MowerKey} from '@/lib/mower3d/pick';
import {useEffect, useState} from 'react';
import {useMedia} from './useMedia';
import {useMower3d} from './useMower3d';

export interface FirmwareRunning {
  job: FirmwareJob;
  // its test passed, it's only still seen
  passed: boolean;
  // the mower its film shows it on, null without one
  mower: MowerKey | null;
  onCant: () => void;
}

// on a lower screen what's to do at the mower comes first
const ROOM = '(min-height: 700.5px)';
// one that passed is seen green that long (ms)
const PASSED_MS = 2000;

// the firmware on its way, and with a film a moment longer once it passed
export function useFirmwareRun(f: Firmware | null): FirmwareRunning | null {
  const known = useMower3d();
  const room = useMedia(ROOM);
  const [cant, setCant] = useState(false);
  // the one seen last, when the one before it ended, and the mower it's for: MowBite OS is off while it's written
  const [seen, setSeen] = useState<{job: FirmwareJob; before: number | null; mower: MowerKey | null} | null>(null);
  const job = f?.job ?? null;
  const last = f?.last ?? null;
  const mower = seen?.mower ?? known ?? null;
  if (job && (job !== seen?.job || mower !== seen.mower)) setSeen({job, before: last?.t ?? null, mower});

  const film = mower && room && !cant && ownBoards(MOWERS[mower]) && drawsModels() ? mower : null;
  const over = !job && !!seen;
  const passed = over && !!film && last?.result === 'done' && last.t !== seen.before;
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => setSeen(null), passed ? PASSED_MS : 0);
    return () => clearTimeout(timer);
  }, [over, passed]);

  const shown = job ?? (passed ? seen.job : null);
  return shown && {job: shown, passed, mower: film, onCant: () => setCant(true)};
}
