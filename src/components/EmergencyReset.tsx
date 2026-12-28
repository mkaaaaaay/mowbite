'use client';

import {HomeOnlyNote} from '@/components/HomeOnly';
import {useAway} from '@/hooks/useAway';
import {useEmergencyReset} from '@/hooks/useEmergencyReset';
import {useCommandNote} from '@/hooks/useMowerActions';
import {isLive, useMowerState} from '@/hooks/useMowerState';
import {resetRefusedText} from '@/lib/events';
import {tr} from '@/lib/i18n';

// The emergency stop reset right where a step waits for it: why it wasn't the last time, the button, and from away that
// it only goes at home
export function EmergencyReset({warn, button, plain}: {warn?: string; button: string; plain?: boolean}) {
  const live = isLive(useMowerState());
  const away = !!useAway();
  const {refused, reset} = useEmergencyReset(true);
  // a reset not sent says why (an old picture of the mower, its interface not this app's); a refusal has its own line
  const note = useCommandNote(['EMERGENCY_RESET_REFUSED']);
  return (
    <>
      {refused && <p className={warn}>{resetRefusedText(refused)}</p>}
      {!refused && note && <p className={note.warn ? warn : undefined}>{note.text}</p>}
      <button type="button" className={button} data-primary={!plain || undefined} disabled={!live || away} onClick={reset}>
        {tr('Reset emergency stop')}
      </button>
      {away && <HomeOnlyNote />}
    </>
  );
}
