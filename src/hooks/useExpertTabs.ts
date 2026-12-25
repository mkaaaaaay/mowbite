import {expertTabs, type ExpertTab} from '@/lib/expert';
import {usePlatform} from '@/lib/mowerOs';
import {useMemo} from 'react';
import {useMowerStateValue} from './useMowerState';
import {useRpcMethods} from './useRpcMethods';

// what the expert page has of this mower, undefined until the mower said what it has
export function useExpertTabs(): ExpertTab[] | undefined {
  const platform = usePlatform();
  const methods = useRpcMethods();
  const heading_valid = useMowerStateValue((l) => l.state?.pose.heading_valid);
  return useMemo(
    () => (platform === null || methods === undefined ? undefined : expertTabs(platform === 'os', methods, {heading_valid})),
    [platform, methods, heading_valid],
  );
}
