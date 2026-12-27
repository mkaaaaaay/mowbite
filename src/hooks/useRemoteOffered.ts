import {useHostOffers} from '@/lib/hostOs';
import {useOsApi} from '@/lib/mowerOs';
import {MOWER_PROOF_API, RPC} from '@/lib/openmower';

// the way from away in the mower's settings: only where it also gets in with the login on (auth.mower_proof), which no list of
// methods names
export function useRemoteOffered(): boolean {
  const offers = useHostOffers(RPC.hostRemoteLogin);
  return useOsApi() >= MOWER_PROOF_API && offers;
}
