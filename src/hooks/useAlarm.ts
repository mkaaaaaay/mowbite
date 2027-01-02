import {loadAlarm, type Alarm} from '@/lib/alarm';
import {apiBase} from '@/lib/mowers';
import {withPush} from '@/lib/push';
import {useCallback, useState} from 'react';
import {usePoll} from './usePoll';

// the theft alarm (alarm.get) while on: asked again every so often while the page is seen, an ALARM event asks at once
export function useAlarm(on: boolean, every: number) {
  const [alarm, setAlarm] = useState<Alarm | null>(null);
  const look = useCallback(
    () =>
      loadAlarm().then(
        (a) => {
          setAlarm(a);
          // the mower says it's over: the last report on this phone goes, and its notification
          if (a.state === 'none') void withPush((p) => p.alarmOver({mower: apiBase()}))?.catch(() => undefined);
        },
        () => undefined,
      ),
    [],
  );
  usePoll(look, every, {on, event: 'ALARM'});
  return {alarm, setAlarm, look};
}
