import type {Point} from '@/hooks/useMowerMap';
import type {ThingKey} from '@/lib/mapThings';
import {readStored, writeStored} from '@/lib/mowers';
import {useCallback, useEffect, useState} from 'react';

const HINTS_KEY = 'mapTapHints';
const HINTS = 3;

// The layers of the map: open or not, the thing being set in them (thing) and what was found where the map was tapped
// (here). With them open a tap on the map asks what's there: one thing opens at once, several are listed
export function useMapAsk() {
  const [open, setOpen] = useState(false);
  const [thing, setThing] = useState<ThingKey | null>(null);
  const [here, setHere] = useState<ThingKey[] | null>(null);
  // said on the map for a moment (n: again for the next tap), and where it was tapped
  const [said, setSaid] = useState<{text: 'invite' | 'nothing'; n: number} | null>(null);
  const [tapped, setTapped] = useState<{at: Point; n: number} | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(null), 4000);
    return () => clearTimeout(t);
  }, [said]);
  // invite: a tap on the map does ask, said the first times on this device
  const openLayers = useCallback((to: boolean, invite = false) => {
    setOpen(to);
    setThing(null);
    setHere(null);
    setTapped(null);
    const times = readStored<number>(HINTS_KEY) ?? 0;
    const say = to && invite && times < HINTS;
    if (say) writeStored(HINTS_KEY, times + 1);
    setSaid(say ? {text: 'invite', n: 0} : null);
  }, []);
  const ask = (at: Point, found: ThingKey[]) => {
    setTapped((t) => ({at, n: (t?.n ?? 0) + 1}));
    setSaid((s) => (found.length ? null : {text: 'nothing', n: (s?.n ?? 0) + 1}));
    if (!found.length) return;
    setHere(found.length > 1 ? found : null);
    setThing(found.length > 1 ? null : found[0]);
  };
  return {open, openLayers, thing, setThing, here, setHere, said, tapped, ask};
}
