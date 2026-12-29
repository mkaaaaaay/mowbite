import {loadAlarm, type Alarm} from '@/lib/alarm';
import {onTopic} from '@/lib/mqttClient';
import {TOPIC} from '@/lib/openmower';
import {useCallback, useEffect, useState} from 'react';

// the theft alarm (alarm.get) while on: asked again every so often while the page is seen, an ALARM event asks at once
export function useAlarm(on: boolean, every: number) {
  const [alarm, setAlarm] = useState<Alarm | null>(null);
  const look = useCallback(() => loadAlarm().then(setAlarm, () => undefined), []);
  useEffect(() => {
    if (!on) return;
    const seen = () => {
      if (!document.hidden) void look();
    };
    void look();
    const timer = setInterval(seen, every);
    document.addEventListener('visibilitychange', seen);
    const off = onTopic(TOPIC.events, (payload) => {
      if (payload.toString().includes('"ALARM"')) void look();
    });
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
      off();
    };
  }, [on, every, look]);
  return {alarm, setAlarm, look};
}
