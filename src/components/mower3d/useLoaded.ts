import {askUntilAnswered} from '@/lib/rpc';
import {useEffect, useState} from 'react';

const RETRY_MS = 5000;
const loaded = new Map<() => Promise<unknown>, unknown>();

// what load brings, null until then: tried again while it can't be loaded, and there at once the next time. load: always
// the same function
export function useLoaded<T extends object>(load: () => Promise<T>): T | null {
  const [got, setGot] = useState(() => (loaded.get(load) as T | undefined) ?? null);
  useEffect(
    () =>
      askUntilAnswered(
        () => load().catch(() => null),
        (v) => {
          loaded.set(load, v);
          setGot(() => v);
        },
        (v) => v === null,
        RETRY_MS,
      ),
    [load],
  );
  return got;
}
