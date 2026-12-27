import {useMowerStateValue} from '@/hooks/useMowerState';
import {useEffect, useRef} from 'react';

// run when the connection to the mower comes, the first one too: not when it goes, nor for one that's there already
export function useOnConnect(run: () => void) {
  const connected = useMowerStateValue((l) => l.connected);
  const was = useRef(connected);
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (connected && !was.current) latest.current();
    was.current = connected;
  }, [connected]);
}
