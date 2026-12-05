'use client';

import {watchBlade} from '@/hooks/useBlade';
import {useBladeStopWatch} from '@/hooks/useBladeStop';
import {useEffect} from 'react';

// The blade of mowing by hand after an emergency stop, on every page (hooks/useBlade, hooks/useBladeStop)
export default function BladeOffWatch() {
  useEffect(watchBlade, []);
  useBladeStopWatch();
  return null;
}
