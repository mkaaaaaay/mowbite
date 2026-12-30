import {lastLive} from '@/lib/mower3d/liveChannel';
import {useEffect, useState} from 'react';

// how fast each drive wheel turns as measured (m/s), null without
export type WheelSpeeds = Record<'left' | 'right', number | null>;

const EVERY_MS = 400;
// to the centimetre, and none is 0, not -0
const rounded = (v: number | undefined) => (v === undefined ? null : Math.round(v * 100) / 100 || 0);

// a few times a second, to read them. on: the mower has the live channel
export function useWheelSpeeds(on: boolean): WheelSpeeds {
  const [left, setLeft] = useState<number | null>(null);
  const [right, setRight] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => {
      const wheels = lastLive()?.wheels;
      setLeft(rounded(wheels?.left));
      setRight(rounded(wheels?.right));
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [on]);
  return {left, right};
}
