import {onTopic} from '@/lib/mqttClient';
import {TOPIC} from '@/lib/openmower';
import {useEffect, useRef} from 'react';

// while on asks right away and again so many ms after each answer, only while the page is seen: coming back to it at once,
// and when the mower sends an event of that type
export function usePoll(ask: () => Promise<unknown>, every: number, {on = true, event}: {on?: boolean; event?: string} = {}) {
  const latest = useRef(ask);
  useEffect(() => {
    latest.current = ask;
  });
  useEffect(() => {
    if (!on) return;
    let alive = true;
    let asking = false;
    // an event came while it asked, the answer may be from before it
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      if (asking || document.visibilityState !== 'visible') return;
      asking = true;
      do {
        again = false;
        await latest.current();
      } while (again && alive);
      asking = false;
      if (alive) timer = setTimeout(run, every);
    };
    const seen = () => void run();
    void run();
    document.addEventListener('visibilitychange', seen);
    const off =
      event &&
      onTopic(TOPIC.events, (payload) => {
        if (!payload.toString().includes(`"${event}"`)) return;
        again = asking;
        void run();
      });
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', seen);
      if (off) off();
    };
  }, [every, on, event]);
}
