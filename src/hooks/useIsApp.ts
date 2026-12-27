import {isApp} from '@/lib/native';
import {useSyncExternalStore} from 'react';

const never = () => () => {};

// in the android app. false first, as the page was built ahead, else the page put together in the app doesn't match it
export const useIsApp = () => useSyncExternalStore(never, isApp, () => false);
