'use client';

import {NEWER_LOGIN, reason} from '@/lib/auth/login';
import {tr} from '@/lib/i18n';
import {apiBase} from '@/lib/mowers';
import {saveNotify, type NotifyConfig} from '@/lib/notify';
import {pushPlugin, signUp, waitForEndpoint, withPush, type PushStatus} from '@/lib/push';
import {useCallback, useEffect, useState} from 'react';

// the login's own word: the sheet for the password closed, or a login newer than this app
const loginSaid = (e: unknown) => (reason(e) === 'AUTH_CONFIRM_NEEDED' || reason(e) === NEWER_LOGIN ? (e as Error).message : null);
export const phoneError = (e: unknown) => loginSaid(e) ?? tr('The mower did not answer.');
// why signing up didn't work, as the connector says it
const failure = (why: string) =>
  why === 'timeout'
    ? tr("The delivering app didn't answer. Open it once, then try again.")
    : why === 'NETWORK'
      ? tr("The delivering app couldn't reach its server. Is the phone online?")
      : why === 'ACTION_REQUIRED'
        ? tr('The delivering app needs something from you first, open it.')
        : tr('Registering with the delivering app failed ({why}).', {why});

// This phone and the app that delivers its messages (lib/push.ts), null outside the app, and signing it up with the
// selected mower. alarmKey: it has a key for the mower's reports of an alarm
export function usePhonePush() {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [alarmKey, setAlarmKey] = useState(false);
  const refresh = useCallback(() => {
    void withPush((p) => Promise.all([p.status(), p.hasAlarmKey({mower: apiBase()}).then((r) => r.any, () => false)]))
      ?.then(([now, any]) => {
        setStatus(now);
        setAlarmKey(any);
      })
      .catch(() => setStatus(null));
  }, []);
  useEffect(() => {
    refresh();
    // back from the store or from Android's settings: what changed there
    const back = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [refresh]);

  const list = status?.distributors ?? [];
  const chosen = status?.distributor ?? (list.length === 1 ? list[0].id : null);

  // null once it gets the mower's messages, else why not. reload: the mower's settings of the messages asked for again
  const enable = async (distributor: string | null, reload: () => Promise<NotifyConfig | null | undefined>): Promise<string | null> => {
    const mower = apiBase();
    try {
      const {native: p} = (await pushPlugin())!;
      let permission = status?.permission;
      if (permission !== 'granted') permission = (await p.requestNotifications()).permission;
      if (permission !== 'granted') return tr("Notifications are off for MowBite. Allow them in Android's settings, then turn this on again.");
      if (!distributor) return tr('Pick the app that delivers them.');
      await p.register({distributor});
      const endpoint = await waitForEndpoint(p);
      // never saved on the mower, it would tell about nothing: the settings as they are shown, the problems. asked again,
      // another device may have saved some meanwhile
      const there = await reload();
      if (!there) throw new Error('no answer');
      if (!there.stored) await saveNotify(there);
      await signUp(p, endpoint, mower);
      await reload();
      return null;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return loginSaid(e) ?? (/^(timeout|NETWORK|ACTION_REQUIRED|INTERNAL_ERROR|VAPID_REQUIRED)$/.test(why) ? failure(why) : tr('The mower did not answer.'));
    } finally {
      refresh();
    }
  };
  return {status, alarmKey, chosen, refresh, enable};
}
