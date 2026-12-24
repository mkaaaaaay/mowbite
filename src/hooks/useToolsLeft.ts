'use client';

import {useAuth} from '@/lib/auth/ui';
import {readMower, writeMower} from '@/lib/mowers';
import {useKnownOsApi} from '@/lib/mowerOs';
import {REMOTE_STOP_API} from '@/lib/remoteStop';
import {useEffect, useSyncExternalStore} from 'react';

// what was known last time about the mower looked at
const KEY = 'mapToolsLeft';
const noSubscribe = () => () => {};

// whether the mower has the stop in the app (RemoteStop), null until its api is known. a login comes with it
const hasAppStop = (api: number | null, login: boolean): boolean | null => (login ? true : api === null ? null : api >= REMOTE_STOP_API);

// whether the map's buttons are on its left: the stop lies at the bottom right on a mower that has it, shown right now
// or not. until the mower answered as it was last time, on the right for one never asked
export function useToolsLeft(): boolean {
  const known = hasAppStop(useKnownOsApi(), !!useAuth().status);
  const kept = useSyncExternalStore(noSubscribe, () => known === null && readMower<boolean>(KEY) === true, () => false);
  useEffect(() => {
    if (known !== null) writeMower(KEY, known);
  }, [known]);
  return known ?? kept;
}
