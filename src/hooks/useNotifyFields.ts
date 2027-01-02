'use client';

import {tr} from '@/lib/i18n';
import {accessChange, notifyOn, validTopic, type changeNotify, type NotifyChange, type NotifyConfig} from '@/lib/notify';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

export type NotifyField = 'name' | 'topic' | 'server' | 'token';
export type NotifyPlace = NotifyField | 'switch' | 'events' | 'emergencyWait' | 'remind' | 'lang' | 'test';
export type Said = {error?: string | null; done?: string};
export type Say = (at: NotifyPlace, said?: Said) => void;
export type Run = (at: NotifyPlace, change: NotifyChange, atOnce: boolean, ask?: boolean) => Promise<Awaited<ReturnType<typeof changeNotify>> | null>;

export const tokenText = () => tr('The token can only contain letters, digits and . _ - ~ + / =.');

// What's typed about the push messages: it stays as typed until the mower has it, saved once its field is left, server
// and token once both are, also with the page. run: changes the mower's settings and says under the field what went wrong
export function useNotifyFields(config: NotifyConfig | null | undefined, run: Run, say: Say) {
  const [typed, setTyped] = useState<Partial<Record<NotifyField, string>>>({});
  // the mower dropped the token with its server
  const [dropped, setDropped] = useState(false);
  // typed in and not left since
  const open = useRef(new Set<NotifyField>());

  const forget = (...keys: NotifyField[]) =>
    // typed on meanwhile, that stays
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([k, v]) => !(keys.includes(k as NotifyField) && v === typed[k as NotifyField]))));
  const save = async (at: NotifyField, keys: NotifyField[], change: NotifyChange, ask: boolean) => {
    const r = await run(at, change, false, ask);
    if (!r) return null;
    forget(...keys);
    say(at, {done: tr('Saved.')});
    return r;
  };

  // ask: for the password where the change needs it
  const leave = {
    name(ask = true) {
      open.current.delete('name');
      const name = typed.name?.trim();
      if (!config || name === undefined) return;
      if (name === config.name) return forget('name');
      void save('name', ['name'], () => ({name}), ask);
    },
    topic(ask = true) {
      open.current.delete('topic');
      const topic = typed.topic?.trim();
      if (!config || topic === undefined) return;
      if (topic === config.topic) return forget('topic');
      if (topic && !validTopic(topic)) return say('topic', {error: tr('The topic can only contain letters, digits, - and _.')});
      void save('topic', ['topic'], () => ({topic}), ask).then((r) => {
        // nowhere left to send to: the switch is off and the field gone with it
        if (r && !notifyOn(r.now)) say('switch', {done: tr('Saved. No topic, no messages.')});
      });
    },
    access(ask = true) {
      open.current.delete('server');
      open.current.delete('token');
      const access = config && accessChange(config, typed);
      if (!access) return forget('server', 'token');
      if ('wrong' in access)
        return say(access.wrong, {
          error: access.wrong === 'token' ? tokenText() : tr('The server needs to be an address starting with http:// or https://.'),
        });
      void save(typed.token?.trim() ? 'token' : 'server', ['server', 'token'], access.change, ask).then((r) => {
        if (r) setDropped((d) => !r.now.hasToken && (d || r.there.hasToken));
      });
    },
  };

  // gone with the page while in a field
  const leavePage = useEffectEvent(() => {
    const inside = open.current;
    if (inside.has('name')) leave.name(false);
    // an emptied topic would end the messages without a word
    if (inside.has('topic') && typed.topic?.trim()) leave.topic(false);
    if (inside.has('server') || inside.has('token')) leave.access(false);
  });
  useEffect(() => () => leavePage(), []);

  return {
    typed,
    dropped: dropped && !config?.hasToken,
    leave,
    type(field: NotifyField, value: string) {
      open.current.add(field);
      setTyped((t) => ({...t, [field]: value}));
      say(field);
    },
  };
}
