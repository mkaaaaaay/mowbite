'use client';

import {WarningIcon} from '@/components/icons';
import {AwayReset} from '@/components/AwayReset';
import {useAway} from '@/hooks/useAway';
import type {BladeStop} from '@/hooks/useBladeStop';
import {useSure} from '@/hooks/useSure';
import {tr} from '@/lib/i18n';

// The reset of an emergency stop. One that came with recording mode's blade turning (hooks/useBladeStop) is for after
// switching the mower off only: plain instead of red, and the first tap only asks. noteIn: where it says why it doesn't go
// from away
export default function ResetEmergency({
  bladeStop,
  red,
  plain,
  disabled,
  onReset,
  icon,
  noteIn,
}: {
  bladeStop: BladeStop | null;
  red?: string;
  plain: string;
  disabled: boolean;
  onReset: () => void;
  icon: number;
  noteIn?: HTMLElement | null;
}) {
  const {sure, confirm} = useSure();
  if (useAway()) return <AwayReset className={red ?? plain} disabled={disabled} onReset={onReset} icon={icon} noteIn={noteIn} />;
  const offFirst = bladeStop === 'recording';
  const asking = offFirst && sure === 'reset';
  return (
    <button className={offFirst && !asking ? plain : red} disabled={disabled} onClick={() => (offFirst ? confirm('reset', onReset) : onReset())}>
      <WarningIcon size={icon} />
      {tr(!offFirst ? 'Reset emergency stop' : asking ? 'Was the mower fully off? Then tap again' : 'Reset only after turning off')}
    </button>
  );
}
