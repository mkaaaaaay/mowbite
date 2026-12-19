'use client';

import {useAuth} from '@/lib/auth/ui';
import {isApp} from '@/lib/native';
import {appBranch} from '@/lib/mqttClient';
import {RPC} from '@/lib/openmower';
import {appMethods, askUntilAnswered} from '@/lib/rpc';
import {talkStore} from '@/lib/talk';
import {useEffect, useState, useSyncExternalStore} from 'react';
import {useRpcMethods} from './useRpcMethods';

const never = () => () => {};

// what the camera view offers for talking through the mower, in the app and where the mower names talk.start among the
// methods of this device's own branch: the button with the login set, else the reminder to switch it on. nothing
// where the mower can't, or this isn't the app
export type TalkOffer = 'none' | 'button' | 'login';
export function useTalkOffer(): TalkOffer {
  const app = useSyncExternalStore(never, isApp, () => false);
  const methods = useRpcMethods();
  const {view} = useAuth();
  const [answer, setAnswer] = useState<{methods: unknown; yes: boolean} | null>(null);
  // without an answer asked again a while later
  useEffect(() => {
    if (!app || !methods?.has(RPC.appMethods)) return;
    return askUntilAnswered(appMethods, (m) => setAnswer({methods, yes: !!m?.has(RPC.talkStart)}), (m) => m === null);
  }, [app, methods]);
  // (an answer for the methods of another moment doesn't count)
  if (!app || answer?.methods !== methods || !answer?.yes) return 'none';
  if (view === 'open' || view === 'unset') return 'login';
  // (signed in on this connection: its branch is there)
  return appBranch() ? 'button' : 'none';
}

export const useTalk = () => useSyncExternalStore(talkStore.subscribe, talkStore.get, talkStore.get);
// whether a talk is on, without the renders of its clock and notices
const on = () => talkStore.get().phase !== 'idle';
export const useTalking = () => useSyncExternalStore(talkStore.subscribe, on, () => false);
