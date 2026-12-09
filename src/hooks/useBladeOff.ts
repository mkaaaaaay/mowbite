'use client';

import {failureNote} from '@/hooks/useMowerActions';
import {bladeOff} from '@/lib/manualHold';
import {useState} from 'react';

// blade off of mowing by hand from here (lib/manualHold), never locked: every tap sends, also while one waits for its
// answer. the newest one waiting, or why it didn't go through; a later one or the blade's next report (blade) takes its
// place, one still on its way then says nothing any more
export function useBladeOff(blade: boolean | null) {
  const [last, setLast] = useState<{n: number; waits?: boolean; why?: string}>({n: 0});
  const [was, setWas] = useState(blade);
  if (was !== blade) {
    setWas(blade);
    setLast({n: last.n + 1});
  }
  const off = () => {
    const n = last.n + 1;
    const answered = (why?: string) => setLast((l) => (l.n === n ? {n, why} : l));
    setLast({n, waits: true});
    bladeOff().then(
      () => answered(),
      (e) => answered(failureNote(e).text),
    );
  };
  return {off, waits: !!last.waits, why: last.why};
}
