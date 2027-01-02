'use client';

import {BladeIcon, CloseIcon} from '@/components/icons';
import {useAway} from '@/hooks/useAway';
import {sendCall} from '@/hooks/useMowerActions';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useFirmwareHeld} from '@/lib/firmware';
import {tr} from '@/lib/i18n';
import {MANUAL, MANUAL_MOWING, MANUAL_PAGE} from '@/lib/manualMowing';
import {plainIdle} from '@/lib/status';
import Link from 'next/link';

type Styles = Record<string, string>;

// Mowing by hand on the overview where the mower offers it as a mode (rpc.methods): start while the mower is idle, the
// way to its page (which asks before it sends anything), end while it runs
export function useManualMowing(state: {current_state: string; current_sub_state?: string; emergency?: number | boolean} | null | undefined): 'start' | 'end' | null {
  const offered = !!useRpcMethods()?.has(MANUAL.start);
  if (!offered || !state) return null;
  if (state.current_state === MANUAL_MOWING) return 'end';
  return plainIdle(state) && !state.emergency ? 'start' : null;
}

// off: the mower takes no command now, as for the buttons beside it. small: at the end of their row
export function ManualMowingEntry({styles, off, small}: {styles: Styles; off: boolean; small?: boolean}) {
  const away = !!useAway();
  const held = useFirmwareHeld();
  const name = tr('Mow by hand');
  const words = (
    <>
      <BladeIcon size={18} />
      {small ? tr('By hand') : name}
    </>
  );
  const told = small ? {'aria-label': name, title: name} : {};
  // (held for its firmware the mower takes no start; the banner says it, and the card or its box why it's off)
  return away || held || off ? (
    <button className={styles.handEntry} disabled {...told}>
      {words}
    </button>
  ) : (
    <Link className={styles.handEntry} href={MANUAL_PAGE} {...told}>
      {words}
    </Link>
  );
}

// (ending hangs on nothing, the blade goes off with it)
export function EndManualMowing({styles}: {styles: Styles}) {
  return (
    <button className={styles.handEntry} onClick={() => sendCall(MANUAL.stop)}>
      <CloseIcon size={18} />
      {tr('End mowing by hand')}
    </button>
  );
}
