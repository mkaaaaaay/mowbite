import {apiBase} from '@/lib/mowers';
import {withPush, type AlarmReport} from '@/lib/push';
import {useState} from 'react';
import {usePoll} from './usePoll';

const LOOK_MS = 60_000;

// the last report of an alarm this phone got from the selected mower, while it's out of reach (on). only in the app
export function useLastReport(on: boolean): AlarmReport | null {
  const [report, setReport] = useState<AlarmReport | null>(null);
  // (asked anew the next time, that alarm may be over)
  if (!on && report) setReport(null);
  usePoll(async () => withPush((p) => p.alarmReport({mower: apiBase()}))?.then((r) => setReport(r.report), () => undefined), LOOK_MS, {on});
  return on ? report : null;
}
