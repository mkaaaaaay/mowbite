'use client';

import {phoneError, usePhonePush} from '@/hooks/usePhonePush';
import {tr, useLang} from '@/lib/i18n';
import {useMowbiteOs} from '@/lib/mowerOs';
import {signedUp, testPush, type NotifyConfig} from '@/lib/notify';
import {NTFY, signOff, withPush, type PushChannel} from '@/lib/push';
import {containerHas, useUpdates} from '@/lib/updates';
import {useState} from 'react';
import local from './NotifySettings.module.css';
import {SwitchLine} from './Switch';
import {UpdateCommand, versionNote} from './Updates';

// In the Android app: this mower's messages on this phone as MowBite's own (lib/push.ts), with its icon, sorted into
// problems, reminders and info, a tap opens the page. Delivered by a UnifiedPush app in the background (e.g. ntfy). What
// is told, when and how often are the settings around it, the same as for the topic. Needs MowBite OS or a container that
// takes the phones' addresses, an older one took them for its settings

type Styles = Record<string, string>;

const CHANNELS: {key: PushChannel; label: string}[] = [
  {key: 'problems', label: 'Problems'},
  {key: 'reminders', label: 'Reminders'},
  {key: 'info', label: 'Info'},
];

export function PhonePushSettings({
  saved,
  reload,
  unlock,
  styles,
}: {
  saved: NotifyConfig;
  // the mower's settings asked for again, with the phones signed up
  reload: () => Promise<NotifyConfig | null | undefined>;
  // with the login set: the password, then the phones it held back
  unlock: () => Promise<unknown>;
  styles: Styles;
}) {
  useLang();
  const {status, chosen: known, refresh, enable: signUpPhone} = usePhonePush();
  const [pick, setPick] = useState<string | null>(null);
  const [state, setState] = useState<{busy?: boolean; error?: string; done?: string}>({});
  const u = useUpdates();
  const os = useMowbiteOs();

  const count = saved.hidden?.pushes ?? saved.pushes.length;
  const head = (
    <>
      <h3 className={local.sub}>{tr('On this phone, as MowBite messages')}</h3>
      <p className={styles.dim}>{tr("With MowBite's icon, sorted into problems, reminders and info, a tap opens MowBite. Away from home too.")}</p>
      {count > 0 && <p className={styles.dim}>{count === 1 ? tr('1 phone registered') : tr('{n} phones registered', {n: count})}</p>}
    </>
  );
  if (!os) {
    if (u.level === null) return null;
    if (!containerHas(u.level, 'phones'))
      return (
        <>
          {head}
          <div className={local.info}>
            <span>{tr('MowBite on the mower{old} is too old for this, it needs an update first.', {old: versionNote(u.mower)})}</span>
            <UpdateCommand />
          </div>
        </>
      );
  }
  if (!status) return null;

  const on = !!status.endpoint && signedUp(saved.pushes, status.endpoint);
  const list = status.distributors;
  const chosen = pick ?? known;
  const chosenName = list.find((d) => d.id === (status.distributor ?? chosen))?.name;

  const enable = async () => {
    setState({busy: true});
    const error = await signUpPhone(chosen, reload);
    setState(error ? {error} : {done: tr('Registered. Send a test to see if it arrives.')});
  };

  const disable = async () => {
    const {endpoint} = status;
    if (!endpoint) return;
    setState({busy: true});
    try {
      await withPush((p) => signOff(p, endpoint));
      await reload();
      refresh();
      setState({done: tr("Signed off. This mower doesn't send to this phone any more.")});
    } catch (e) {
      setState({error: phoneError(e)});
    }
  };

  const test = async () => {
    if (!status.endpoint) return;
    setState({busy: true});
    try {
      const r = await testPush(status.endpoint);
      setState(
        r === 'sent'
          ? {done: tr('Sent. It should be on the phone in a moment.')}
          : r === 'failed'
            ? {error: tr("The mower couldn't reach the delivering server. Can the mower reach the internet?")}
            : {error: tr('This phone is no longer registered with the mower. Turn the messages off and on again here.')},
      );
    } catch (e) {
      setState({error: phoneError(e)});
    }
  };

  return (
    <>
      {head}
      <p className={local.info}>
        {tr(
          'All it takes is the ntfy app on this phone: install it once, no need to open it or subscribe to anything. It delivers the messages in the background. Then turn them on here.',
        )}
      </p>
      {list.length === 0 ? (
        <>
          <p className={styles.dim}>{tr('There is no such app on this phone yet.')}</p>
          <div className={local.actions}>
            <button className={styles.pillButton} onClick={() => void withPush((p) => p.openStore({id: NTFY}))}>
              {tr('Get ntfy')}
            </button>
          </div>
        </>
      ) : saved.hidden?.pushes ? (
        // the login holds back which phones: whether this one is among them only after the password
        <>
          <p>
            <b>{tr('Not known yet')}</b> · {tr("You only see whether this phone is registered once you've entered the password.")}
          </p>
          <div className={local.actions}>
            <button className={styles.pillButton} onClick={() => void unlock()}>
              {tr('Check and change')}
            </button>
          </div>
        </>
      ) : (
        <>
          {list.length > 1 && !on && (
            <div className={styles.segment}>
              {list.map((d) => (
                <button key={d.id} className={chosen === d.id ? styles.segmentOn : undefined} onClick={() => setPick(d.id)}>
                  {d.name}
                </button>
              ))}
            </div>
          )}
          <SwitchLine checked={on} disabled={state.busy || (!on && !saved.enabled)} onChange={(next) => void (next ? enable() : disable())}>
            {tr('Messages from this mower on this phone')}
          </SwitchLine>
          {!saved.enabled && <p className={styles.dim}>{tr('Push messages are turned off above.')}</p>}
          {on && chosenName && <p className={styles.dim}>{tr('Delivered by {app}.', {app: chosenName})}</p>}
          {/* ntfy shows a lasting notification while it waits for messages, android wants one for that */}
          {on && (status.distributor ?? chosen) === NTFY && (
            <p className={styles.dim}>
              {tr(
                "ntfy keeps a notification 'Listening for incoming notifications' up for it. To hide it, press and hold it and turn off only its category 'Background service', the messages still come.",
              )}
            </p>
          )}
          {status.permission === 'denied' && (
            <p className={styles.error}>
              {tr("Notifications are off for MowBite in Android's settings.")}{' '}
              <button className={styles.pillButton} onClick={() => void withPush((p) => p.openSettings({}))}>
                {tr("Android's settings")}
              </button>
            </p>
          )}
          {on && (
            <>
              <div className={local.actions}>
                <button className={styles.pillButton} onClick={test} disabled={state.busy}>
                  {tr('Send a test to this phone')}
                </button>
              </div>
              <h3 className={local.sub}>{tr('Sound and importance')}</h3>
              <p className={styles.dim}>
                {tr('Set in Android for each kind: sound, vibration, popping up, do not disturb. By default, problems and reminders ring and vibrate, info stays silent.')}
              </p>
              <div className={local.actions}>
                {CHANNELS.map((c) => (
                  <button key={c.key} className={styles.pillButton} onClick={() => void withPush((p) => p.openSettings({channel: c.key}))}>
                    {tr(c.label)}
                  </button>
                ))}
              </div>
              {saved.topic && (
                <p className={styles.dim}>
                  {tr('Is the topic subscribed in the ntfy app on this phone as well? Then every message comes twice, unsubscribe it there.')}
                </p>
              )}
            </>
          )}
        </>
      )}
      {state.done && <p className={styles.dim}>{state.done}</p>}
      {state.error && <p className={styles.error}>{state.error}</p>}
    </>
  );
}
