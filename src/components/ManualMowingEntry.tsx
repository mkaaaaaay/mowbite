'use client';

import {BladeIcon, CloseIcon} from '@/components/icons';
import {HomeOnlyNote} from '@/components/HomeOnly';
import {useAway} from '@/hooks/useAway';
import {sendCall} from '@/hooks/useMowerActions';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {tr} from '@/lib/i18n';
import {MANUAL, MANUAL_MOWING, MANUAL_PAGE} from '@/lib/manualMowing';
import {plainIdle} from '@/lib/status';
import Link from 'next/link';
import {useEffect, useState} from 'react';

// the entry held back that long once it comes back where mowing by hand was ended from here
const AFTER_END_MS = 1000;

// Mowing by hand on the overview where the mower offers it as a mode (rpc.methods): the way to its page while the mower
// is idle, ending it at the same place while it runs. The page asks before it sends anything
export function ManualMowingEntry({
  styles,
  state,
}: {
  styles: Record<string, string>;
  state: {current_state: string; current_sub_state?: string; emergency?: number | boolean};
}) {
  const offered = !!useRpcMethods()?.has(MANUAL.start);
  const away = !!useAway();
  const inMode = state.current_state === MANUAL_MOWING;
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    if (!ended || inMode) return;
    const t = setTimeout(() => setEnded(false), AFTER_END_MS);
    return () => clearTimeout(t);
  }, [ended, inMode]);
  if (!offered) return null;
  // (ending hangs on nothing, the blade goes off with it)
  if (inMode)
    return (
      <button
        className={styles.handEntry}
        onClick={() => {
          setEnded(true);
          sendCall(MANUAL.stop);
        }}
      >
        <CloseIcon size={18} />
        {tr('End mowing by hand')}
      </button>
    );
  if (!plainIdle(state) || state.emergency) return null;
  const words = (
    <>
      <BladeIcon size={18} />
      {tr('Mow by hand')}
    </>
  );
  if (away)
    return (
      <>
        <button className={styles.handEntry} disabled>
          {words}
        </button>
        <HomeOnlyNote buttons={[tr('Mow by hand')]} />
      </>
    );
  return ended ? (
    <button className={styles.handEntry} disabled>
      {words}
    </button>
  ) : (
    <Link className={styles.handEntry} href={MANUAL_PAGE}>
      {words}
    </Link>
  );
}
