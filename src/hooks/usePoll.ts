import {useEffect, useRef} from 'react';

// asks right away and again so many ms after each answer, only while the page is seen: coming back to it at once
export function usePoll(ask: () => Promise<void>, every: number) {
  const latest = useRef(ask);
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    let alive = true;
    let asking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      if (asking || document.visibilityState !== 'visible') return;
      asking = true;
      await latest.current();
      asking = false;
      if (alive) timer = setTimeout(run, every);
    };
    const seen = () => void run();
    void run();
    document.addEventListener('visibilitychange', seen);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [every]);
}
