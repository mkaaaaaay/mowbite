import {ACTION} from '@/lib/openmower';
import {useEffect, useState} from 'react';
import {useJustTurned} from './useEmergencyReset';

// Skipping an area or a path drops what's left of it, so it goes out only after a few seconds (s): a second tap or leaving
// the page takes it back
const DELAY = 4;
// the choice between the two closes again by itself (ms), pause and home aren't there meanwhile
const CHOICE_MS = 8000;

// can: whether the mower takes that skip now. area, path: where it is
export function useSkip(
  can: (id: string) => boolean,
  {area, path}: {area?: number; path?: number},
  send: (id: string, seen: {area?: number; path?: number}) => void,
) {
  // the tapped one and the seconds until it goes out, null when none is waiting. with the area and path it was meant for,
  // once the mower is on another one it's dropped
  const [waiting, setWaiting] = useState<{id: string; left: number; area?: number; path?: number} | null>(null);
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    if (waiting === null) return;
    const t = setTimeout(() => {
      if (waiting.left > 1) return setWaiting({...waiting, left: waiting.left - 1});
      setWaiting(null);
      send(waiting.id, waiting);
    }, 1000);
    return () => clearTimeout(t);
  }, [waiting, send]);
  // it goes out only after its wait was seen to the end: the app put away (screen locked, another app) drops it
  const isWaiting = waiting !== null;
  useEffect(() => {
    if (!isWaiting) return;
    const drop = () => document.visibilityState === 'hidden' && setWaiting(null);
    document.addEventListener('visibilitychange', drop);
    return () => document.removeEventListener('visibilitychange', drop);
  }, [isWaiting]);
  useEffect(() => {
    if (!choosing) return;
    const t = setTimeout(() => setChoosing(false), CHOICE_MS);
    return () => clearTimeout(t);
  }, [choosing]);
  // a waiting skip is dropped once its button is gone or the mower is on another area or path. paused it still goes out,
  // OpenMower skips once it goes on
  if (waiting && (!can(waiting.id) || area !== waiting.area || (waiting.id === ACTION.skipPath && path !== waiting.path))) setWaiting(null);
  if (choosing && !(can(ACTION.skipArea) && can(ACTION.skipPath))) setChoosing(false);
  return {
    left: waiting?.left ?? null,
    choosing,
    // the choice, or the buttons after it, just came under the finger
    justOpened: useJustTurned(choosing),
    justChosen: useJustTurned(!choosing),
    choose: setChoosing,
    skip: (id: string) => {
      setChoosing(false);
      setWaiting({id, left: DELAY, area, path});
    },
    undo: () => setWaiting(null),
  };
}
