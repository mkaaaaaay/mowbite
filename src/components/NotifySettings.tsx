'use client';

import {useMowerParams} from '@/hooks/useMowerParams';
import {useNotify} from '@/hooks/useNotify';
import {tokenText, useNotifyFields, type NotifyPlace, type Run, type Said, type Say} from '@/hooks/useNotifyFields';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {askPassword, purposeOf} from '@/lib/auth/ask';
import {clock, nearClock} from '@/lib/dates';
import {reasonSentence} from '@/lib/events';
import {useHostOffers} from '@/lib/hostOs';
import {tr, useLang} from '@/lib/i18n';
import {isDemo} from '@/lib/mowers';
import {useMowbiteOs} from '@/lib/mowerOs';
import {hasSunsetSwitch} from '@/lib/mowerParams';
import {isApp} from '@/lib/native';
import {RPC} from '@/lib/openmower';
import {
  NOTIFY_EVENTS,
  notifyLog,
  notifyOn,
  NotifyRejected,
  PasswordNeeded,
  ServerMoved,
  snoozeNotify,
  testNotify,
  turnedOn,
  type NotifyChange,
  type NotifyEvent,
  type NotifyLog,
} from '@/lib/notify';
import {answerError} from '@/lib/rpcText';
import type {Settings} from '@/lib/settings';
import {containerHas, useUpdates} from '@/lib/updates';
import {useEffect, useState} from 'react';
import FoldCard from './FoldCard';
import {ChoiceRow, NotifyFields, SaidLine} from './NotifyFields';
import local from './NotifySettings.module.css';
import {NotifySteps, TopicForOthers} from './NotifyTopic';
import {PhonePushSettings} from './PhonePushSettings';
import {SmsNumbers} from './SmsNumbers';
import {SwitchLine} from './Switch';

// Push messages on the phone when the mower needs someone, sent by the container on the mower or by MowBite OS through
// ntfy, also when no app is open and away from home. Kept on the mower for every device.

type Styles = Record<string, string>;

const REMIND = [0, 15, 30, 60];
const EMERGENCY_WAIT = [0, 10, 30, 60];
const remindText = (m: number) => (m ? tr('every {n} min', {n: m}) : tr('never'));
const waitText = (s: number) => (s === 0 ? tr('right away') : s < 60 ? tr('after {n} s', {n: s}) : tr('after {n} min', {n: s / 60}));

// what the mower said to a save that didn't go
function failed(e: unknown): string {
  if (e instanceof NotifyRejected) return e.key === 'token' ? tokenText() : tr("The mower didn't accept the setting {key}, nothing was saved.", {key: e.key});
  const reason = e instanceof ServerMoved ? 'VERSION' : e instanceof PasswordNeeded ? 'AUTH_CONFIRM_NEEDED' : null;
  return reason ? reasonSentence(reason, 'NOTIFY') : answerError(e);
}

export function NotifySettings({settings, styles}: {settings: Settings; styles: Styles}) {
  useLang();
  const os = useMowbiteOs();
  // the theft alarm, only where the OS has one
  const alarm = !!useRpcMethods()?.has(RPC.alarmGet);
  // the data limit, only where the host has a modem
  const modem = useHostOffers(RPC.hostCellularGet);
  const params = useMowerParams();
  const u = useUpdates();
  const {config, unreachable, change, reload, after} = useNotify(settings.thisName || '');
  const [said, setSaid] = useState<Partial<Record<NotifyPlace, Said>>>({});
  const [turning, setTurning] = useState(false);
  const [testing, setTesting] = useState(false);
  const [log, setLog] = useState<NotifyLog[]>([]);
  const [now, setNow] = useState(() => Date.now() / 1000);

  // one "saved" at a time, what went wrong stays until it's tried again there
  const say: Say = (at, what) => setSaid((all) => ({...Object.fromEntries(Object.entries(all).filter(([, s]) => s?.error)), [at]: what}));
  const run: Run = async (at, fn, atOnce, ask) => {
    say(at);
    try {
      return await change(fn, atOnce, ask);
    } catch (e) {
      // server and token go together, the mower names the one it doesn't take
      const key = e instanceof NotifyRejected && (at === 'server' || at === 'token') && (e.key === 'server' || e.key === 'token') ? e.key : at;
      say(key, {error: failed(e)});
      return null;
    }
  };
  const fields = useNotifyFields(config, run, say);

  useEffect(() => {
    void notifyLog().then(setLog);
    // the snooze runs out while the page is open
    const timer = setInterval(() => setNow(Date.now() / 1000), 30000);
    return () => clearInterval(timer);
  }, []);

  if (config === undefined)
    return unreachable ? (
      <section className={styles.card}>
        <p className={styles.dim}>{tr("The mower can't be reached right now.")}</p>
      </section>
    ) : null;
  if (config === null) {
    return (
      <section className={styles.card}>
        <p className={styles.dim}>
          {os
            ? tr("MowBite OS doesn't send push messages yet.")
            : tr('Only with the MowBite container on the mower: it watches the mower and sends the messages, also when no app is open.')}
        </p>
      </section>
    );
  }

  const on = notifyOn(config);
  // on only once the mower has it, a topic may be made for it
  const turn = (to: boolean) => {
    if (turning) return;
    if (!to) return void run('switch', () => ({enabled: false}), true);
    setTurning(true);
    void run('switch', turnedOn, false).then(() => setTurning(false));
  };
  // only this one event, the others as the mower has them by then
  const pick = (key: NotifyEvent, picked: boolean) => {
    const others: NotifyChange = (there) => ({events: [...there.events.filter((e) => e !== key), ...(picked ? [key] : [])]});
    void run('events', others, true);
  };

  const test = async () => {
    if (isDemo()) return say('test', {done: tr('The demo sends nothing, with your mower it comes to the phone.')});
    say('test');
    setTesting(true);
    try {
      const r = await after(testNotify);
      say(
        'test',
        r === 'sent'
          ? {done: tr('Sent. It should be on the phone in a moment.')}
          : r === 'no topic'
            ? {error: tr('No topic and no phone set up, there is nowhere to send it.')}
            : {error: tr("The mower couldn't reach the ntfy server. Is the address right, and can the mower reach the internet?")},
      );
      void notifyLog().then(setLog);
    } catch {
      say('test', {error: tr('The mower did not answer.')});
    }
    setTesting(false);
  };

  const snooze = async (seconds: number) => {
    await snoozeNotify(seconds).catch(() => {});
    await reload();
    setNow(Date.now() / 1000);
  };

  // held back by the login: the password once, then all of it read in the box
  const unlock = async (method: string) => {
    if (await askPassword(purposeOf(method))) await reload();
  };
  const showTopic = () => void unlock(RPC.notifyGet);

  const phone = isApp() && !isDemo();
  const shownEvents = NOTIFY_EVENTS.filter(
    (e) =>
      (!['standstill', 'schedule_skipped'].includes(e.key) || os || u.level === null || containerHas(u.level, e.key)) &&
      (e.key !== 'refused' || os) &&
      (e.key !== 'alarm' || alarm) &&
      (e.key !== 'data_limit' || modem) &&
      (e.key !== 'dark' || hasSunsetSwitch(params)),
  );
  // MowBite's own messages on this phone, the topic is for other devices then
  const own = phone && (os || containerHas(u.level, 'phones'));
  const last = log.slice(0, 5);
  const list = (entries: NotifyLog[]) =>
    entries.length > 0 && (
      <ul className={local.log}>
        {entries.map((l, i) => (
          <li key={i} className={l.sent ? undefined : styles.error}>
            <span>{nearClock(l.t)}</span> {l.sent ? tr('sent') : tr('failed')} · {l.title}
          </li>
        ))}
      </ul>
    );
  const topic = {
    config,
    show: showTopic,
    test: (
      <>
        <button className={[styles.pillButton, local.start].join(' ')} onClick={() => void test()} disabled={testing}>
          {tr('Send a test')}
        </button>
        <SaidLine said={said.test} styles={styles} />
      </>
    ),
    styles,
  };
  const row = {config, said, run, styles};
  const wrong = said.name?.error ?? said.topic?.error ?? said.server?.error ?? said.token?.error;

  return (
    <section className={styles.card}>
      <SwitchLine className={local.power} checked={turning || on} aria-busy={turning} onChange={turn}>
        {tr('Send push messages')}
      </SwitchLine>
      <SaidLine said={said.switch} styles={styles} />
      <p className={styles.dim}>
        {tr(
          'A message on your phone when the mower needs you: an emergency stop, docking given up and the like. {who} sends it through ntfy, also when no app is open and away from home.',
          {who: os ? 'MowBite OS' : tr('The container on the mower')},
        )}
      </p>
      {config.hidden && <p className={local.info}>{tr('The login is on. To see the topic and phones or to change something, the app asks for the password once.')}</p>}
      {config.snooze > now && (
        <button className={[styles.pillButton, local.start].join(' ')} onClick={() => void snooze(0)}>
          {tr('Snoozed until {time}, wake up', {time: clock(config.snooze)})}
        </button>
      )}
      {list(last.filter((l) => !l.sent))}
      {phone && <PhonePushSettings saved={config} reload={reload} unlock={() => unlock(RPC.notifyPushAdd)} styles={styles} />}
      {on && !own && <NotifySteps {...topic} />}
      {(config.sms || config.hidden?.sms !== undefined) && (
        <SmsNumbers saved={config.sms} held={config.hidden?.sms} events={shownEvents} reload={reload} unlock={() => void unlock(RPC.notifySmsAdd)} styles={styles} />
      )}

      {on && (
        <div className={local.folds}>
          {own && (
            <FoldCard id="notify-topic" className={local.fold} title={<h3>{tr('Through an ntfy topic, for other devices')}</h3>}>
              <TopicForOthers {...topic} />
            </FoldCard>
          )}
          <FoldCard
            id="notify-events"
            className={local.fold}
            title={<h3>{tr('Tell me about')}</h3>}
            summary={tr('{n} of {m} selected', {n: shownEvents.filter((e) => config.events.includes(e.key)).length, m: shownEvents.length})}
          >
            <div className={local.events}>
              {/* standing still and a start of the schedule that didn't go are told by a newer container only, shown while
                  that can't be told. a start turned down only MowBite OS says, going home at sunset only a mower with that
                  setting */}
              {shownEvents.map((e) => (
                <label key={e.key} className={styles.check}>
                  <input type="checkbox" checked={config.events.includes(e.key)} onChange={(c) => pick(e.key, c.target.checked)} />
                  {/* MowBite OS also tells with it when it's in the dock but not charging */}
                  {tr(e.key === 'dock_failed' && os ? 'Docking given up, not charging in the dock' : e.label)}
                </label>
              ))}
            </div>
            <SaidLine said={said.events} styles={styles} />
            {alarm && !config.events.includes('alarm') && (
              <p className={styles.dim}>{tr('Without it, only the app shows an alarm, and only while it can reach the mower.')}</p>
            )}
            {os && <p className={styles.dim}>{tr('A change to the schedule or to where the messages go is always reported.')}</p>}
          </FoldCard>

          {config.events.includes('emergency') && (
            <FoldCard
              id="notify-emergency"
              className={local.fold}
              title={<h3>{tr('Report an emergency stop')}</h3>}
              summary={waitText(config.emergencyWait)}
            >
              <ChoiceRow at="emergencyWait" options={EMERGENCY_WAIT.map((s) => [s, waitText(s)])} {...row} />
              <p className={styles.dim}>
                {tr('Only once the emergency stop has lasted that long: a bumper touched while docking often clears itself within seconds.')}
              </p>
            </FoldCard>
          )}

          <FoldCard id="notify-remind" className={local.fold} title={<h3>{tr('Remind me')}</h3>} summary={remindText(config.remind)}>
            <ChoiceRow at="remind" options={REMIND.map((m) => [m, remindText(m)])} {...row} />
            <p className={styles.dim}>
              {tr("Again and again while the mower can't carry on by itself: in an emergency stop, or outside the dock after it gave up.")}{' '}
              {os ? tr('Snooze here pauses that for a while.') : tr('Snooze pauses that for a while, also from the message (in the home network).')}
            </p>
            {config.remind !== 0 && config.snooze <= now && (
              <button className={[styles.pillButton, local.start].join(' ')} onClick={() => void snooze(3600)}>
                {tr('Snooze 1 h')}
              </button>
            )}
          </FoldCard>

          <FoldCard
            id="notify-more"
            className={local.fold}
            title={<h3>{tr('Advanced')}</h3>}
            summary={wrong ?? [tr('Name'), tr('Language'), tr('Topic'), tr('ntfy server')].join(', ')}
            warn={!!wrong}
          >
            <NotifyFields fields={fields} show={showTopic} {...row} />
            {list(last)}
          </FoldCard>
        </div>
      )}
    </section>
  );
}
