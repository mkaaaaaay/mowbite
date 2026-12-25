'use client';

import {onAppMowers, parseMowers, storedMowers} from '@/lib/mowers';
import type {OtherMower} from '@/lib/settings';
import {useMemo, useSyncExternalStore} from 'react';

// the app's own list of mowers, kept on the phone
export function useAppMowers(): OtherMower[] {
  const stored = useSyncExternalStore(onAppMowers, storedMowers, () => '[]');
  return useMemo(() => parseMowers(stored), [stored]);
}
