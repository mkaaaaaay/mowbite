'use client';

import {awayStore, type Away} from '@/lib/away';
import {homeStore} from '@/lib/homeMower';
import {useSyncExternalStore} from 'react';
import {useMowerStateValue} from './useMowerState';

// how the app reaches the mower while it's connected from away, null at home and without a connection: a page doesn't lock
// for a moment whenever the address at home is tried again
export function useAway(): Away | null {
  const away = useSyncExternalStore(awayStore.subscribe, awayStore.get, () => null);
  const connected = useMowerStateValue((l) => l.connected);
  return connected ? away : null;
}

// another mower answered at the second address
export const useAwayOther = () => useSyncExternalStore(awayStore.subscribe, awayStore.other, () => false);

const known = {who: 'known', said: undefined} as const;
// which mower answers at home while connected there (lib/homeMower)
export function useAtHome() {
  const home = useSyncExternalStore(homeStore.subscribe, homeStore.get, () => known);
  const away = useAway();
  const connected = useMowerStateValue((l) => l.connected);
  return connected && !away ? home : known;
}
