import {reasonSentence} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {ONLY_IDLE} from '@/lib/mowerBody';
import {useUpdateStatus} from '@/lib/osUpdate';
import {plainIdle} from '@/lib/status';
import {isLive, useMowerState} from './useMowerState';

// whether MowBite OS takes no change of the sizes now, and the sentence for why (null while the mower says nothing)
export function useSizesHeld(): {held: boolean; why: string | null} {
  const link = useMowerState();
  const update = useUpdateStatus()?.status.phase;
  const updates = update === 'switching' || update === 'checking';
  const held = updates || !isLive(link) || !link.state || !plainIdle(link.state);
  return {held, why: held && link.state ? (updates ? reasonSentence('HOLD', 'HOLD', {}) : tr(ONLY_IDLE)) : null};
}
