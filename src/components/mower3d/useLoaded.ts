import {askUntilAnswered} from '@/lib/rpc';
import {useEffect, useState} from 'react';

const RETRY_MS = 5000;
const loaded = new Map<() => Promise<unknown>, unknown>();

// what load brings, null until then: tried again while it can't be loaded, and there at once the next time. load: the same
// function for the same thing
export function useLoaded<T extends object>(load: () => Promise<T>): T | null {
  const [, setGot] = useState<unknown>(null);
  useEffect(() => {
    if (loaded.has(load)) return;
    return askUntilAnswered(
      () => load().catch(() => null),
      (v) => {
        loaded.set(load, v);
        setGot(() => v);
      },
      (v) => v === null,
      RETRY_MS,
    );
  }, [load]);
  return (loaded.get(load) as T | undefined) ?? null;
}
