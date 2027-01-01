'use client';

import {confirmationStore, loginOn} from '@/lib/auth/login';
import {deviceLang} from '@/lib/i18n';
import {apiBase, selectedMower} from '@/lib/mowers';
import {isApp} from '@/lib/native';
import {changeNotify, defaultNotify, loadNotify, serialQueue, withMowerUrl, type NotifyChange, type NotifyConfig} from '@/lib/notify';
import {useEffect, useState, useSyncExternalStore} from 'react';

// one for all pages: what a page saves as it goes is done before the next one reads
const queue = serialQueue();

// the settings as the notifications on this page show them, for what only reads them. undefined before they're loaded
let shown: NotifyConfig | undefined;
const listeners = new Set<() => void>();
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
// the same read again, by what changed them another way (a phone signed up, a chat connected)
let again: (() => ReturnType<typeof loadNotify>) | null = null;
export const reloadShownNotify = async () => again?.();
export const useShownNotify = () => useSyncExternalStore(listen, () => shown, () => undefined);

// The settings of the push messages as the mower has them, and the way to change them: one change after another, each on
// top of what the mower has by then. name: the mower's, for settings never saved
export function useNotify(name: string) {
  // undefined while asking, null without the container
  const [saved, setSaved] = useState<NotifyConfig | null | undefined>(undefined);
  // the mower didn't answer when the page asked: not the same as no container
  const [unreachable, setUnreachable] = useState(false);
  // on their way to the mower, shown already
  const [waiting, setWaiting] = useState<NotifyChange[]>([]);

  const read = async () => {
    // this mower's MowBite as this device reaches it, the message's button opens it there
    const page = window.location.origin;
    const url = apiBase() || (isApp() ? '' : page);
    const c = await loadNotify(defaultNotify(deviceLang(), url, (!isApp() && selectedMower()?.name) || name));
    return c && withMowerUrl(c, url, page);
  };
  // what an answer holds back stays shown once one from the box brought it
  const keep = (c: NotifyConfig) =>
    setSaved((s) => (c.hidden && s && !s.hidden ? {...c, topic: s.topic, pushes: s.pushes, sms: s.sms, sealed: s.sealed, telegram: s.telegram, hidden: undefined} : c));
  const reload = async () => {
    const c = await read();
    if (c) keep(c);
    return c;
  };

  useEffect(() => {
    again = () => queue(reload);
    void queue(read).then((c) => (c === undefined ? setUnreachable(true) : setSaved(c)));
    // the name only matters until the mower answers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // locked or run out with the login on: held back again
  useEffect(
    () =>
      confirmationStore.subscribe(() => {
        if (confirmationStore.until() !== null || !loginOn()) return;
        setSaved((s) =>
          s && !s.hidden
            ? {
                ...{...s, topic: '', pushes: [], sms: undefined, sealed: undefined, telegram: undefined},
                hidden: {topic: !!s.topic, pushes: s.pushes.length, sms: s.sms?.length, telegram: !!s.telegram},
              }
            : s,
        );
      }),
    [],
  );

  // atOnce: shown before the mower has it, gone again when it doesn't take it. ask: for the password where it's needed
  const change = async (fn: NotifyChange, atOnce: boolean, ask = true) => {
    if (atOnce) setWaiting((w) => [...w, fn]);
    try {
      const r = await queue(() => changeNotify(read, fn, ask));
      keep(r.now);
      return r;
    } catch (e) {
      void queue(reload);
      throw e;
    } finally {
      if (atOnce) setWaiting((w) => w.filter((f) => f !== fn));
    }
  };

  const config = saved && waiting.reduce((c, f) => ({...c, ...f(c)}), saved);
  useEffect(() => {
    shown = config ?? undefined;
    listeners.forEach((l) => l());
  }, [config]);

  // after: a job that waits for the changes before it
  return {config, unreachable, change, reload, after: queue};
}
