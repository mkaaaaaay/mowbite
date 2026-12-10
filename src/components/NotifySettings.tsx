'use client';

import {useMowerParams} from '@/hooks/useMowerParams';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {askPassword, purposeOf} from '@/lib/auth/ask';
import {confirmationStore, loginOn} from '@/lib/auth/login';
import {clock, dayLabel} from '@/lib/dates';
import {useHostOffers} from '@/lib/hostOs';
import {deviceLang, tr, useLang} from '@/lib/i18n';
import {apiBase, isDemo, selectedMower} from '@/lib/mowers';
import {useMowbiteOs} from '@/lib/mowerOs';
import {hasSunsetSwitch} from '@/lib/mowerParams';
import {isApp} from '@/lib/native';
import {RPC} from '@/lib/openmower';
import {
  defaultNotify,
  loadNotify,
  NOTIFY_EVENTS,
  notifyLog,
  randomTopic,
  saveNotify,
  snoozeNotify,
  testNotify,
  NotifyRejected,
  validServer,
  validToken,
  validTopic,
  withMowerUrl,
  type NotifyConfig,
  type NotifyEvent,
  type NotifyLog,
} from '@/lib/notify';
import type {Settings} from '@/lib/settings';
import {containerHas, useUpdates} from '@/lib/updates';
import {useEffect, useRef, useState} from 'react';
import local from './NotifySettings.module.css';
import {PhonePushSettings} from './PhonePushSettings';
import {SmsNumbers} from './SmsNumbers';

// Push messages on the phone when the mower needs someone, sent by the container on the mower or by MowBite OS through
// ntfy, also when no app is open and away from home. Kept on the mower for every device.

type Styles = Record<string, string>;

const REMIND = [0, 15, 30, 60];
const EMERGENCY_WAIT = [0, 10, 30, 60];

export function NotifySettings({settings, styles}: {settings: Settings; styles: Styles}) {
  useLang();
  const os = useMowbiteOs();
  // the theft alarm, only where the OS has one
  const alarm = !!useRpcMethods()?.has(RPC.alarmGet);
  // the data limit, only where the host has a modem
  const modem = useHostOffers(RPC.hostCellularGet);
  const params = useMowerParams();
  // undefined while asking, null without the container
  const [form, setForm] = useState<NotifyConfig | null | undefined>(undefined);
  const [saved, setSavedState] = useState<NotifyConfig | null>(null);
  // what's on the mower, also between renders: a switch flipped right after another one builds on that
  const savedRef = useRef<NotifyConfig | null>(null);
  const setSaved = (c: NotifyConfig | null) => {
    const before = savedRef.current;
    // what the login held back stays shown once an answer from the box brought it, in the form too: nothing could be
    // typed there before
    const s = c?.hidden && before && !before.hidden ? {...c, topic: before.topic, pushes: before.pushes, sms: before.sms, hidden: undefined} : c;
    savedRef.current = s;
    setSavedState(s);
    if (s && !s.hidden) setForm((f) => (f?.hidden ? {...f, topic: s.topic, pushes: s.pushes, hidden: undefined} : f));
  };
  // locked or run out with the login on: what the box showed is held back again, in the form too
  useEffect(
    () =>
      confirmationStore.subscribe(() => {
        const s = savedRef.current;
        if (confirmationStore.until() !== null || !s || s.hidden || !loginOn()) return;
        const held = {topic: '', pushes: [], sms: undefined, hidden: {topic: !!s.topic, pushes: s.pushes.length, sms: s.sms?.length}};
        savedRef.current = {...s, ...held};
        setSavedState(savedRef.current);
        setForm((f) => (f ? {...f, ...held} : f));
      }),
    [],
  );
  // switches save one after another
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [state, setState] = useState<{busy?: boolean; error?: string; done?: string}>({});
  // the mower didn't answer when the page asked: not the same as no container
  const [unreachable, setUnreachable] = useState(false);
  const [log, setLog] = useState<NotifyLog[]>([]);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const u = useUpdates();

  useEffect(() => {
    // this mower's MowBite as this device reaches it, the message's button opens it there
    const page = window.location.origin;
    const url = apiBase() || (isApp() ? '' : page);
    const name = (!isApp() && selectedMower()?.name) || settings.thisName || '';
    const fallback = defaultNotify(deviceLang(), url, name);
    void loadNotify(fallback).then((loaded) => {
      if (loaded === undefined) return setUnreachable(true);
      const c = loaded && withMowerUrl(loaded, url, page);
      setForm(c);
      setSaved(c);
    });
    void notifyLog().then(setLog);
    // the snooze runs out while the page is open
    const timer = setInterval(() => setNow(Date.now() / 1000), 30000);
    return () => clearInterval(timer);
    // the defaults only matter until the mower answers
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (form === undefined)
    return unreachable ? (
      <section className={styles.card}>
        <p className={styles.dim}>{tr("The mower can't be reached right now.")}</p>
      </section>
    ) : null;
  if (form === null) {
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

  const set = (patch: Partial<NotifyConfig>) => {
    setForm({...form, ...patch});
    setState({});
  };
  // switches and choices save right away, on top of what's saved: what's typed in the fields waits for Save
  const instant = (patch: Partial<NotifyConfig>) => {
    const next = {...(savedRef.current ?? form), ...patch};
    setSaved(next);
    setForm((f) => (f ? {...f, ...patch} : f));
    setState({});
    queue.current = queue.current.then(async () => {
      try {
        // on top of what the mower has now: another phone may have changed something since the page was opened
        const there = await loadNotify(next);
        const c = await saveNotify({...(there ?? next), ...patch});
        // what came back, the fields being typed in stay as they are
        const shown = {enabled: c.enabled, events: c.events, remind: c.remind, emergencyWait: c.emergencyWait, lang: c.lang, pushes: c.pushes, stored: c.stored, hasToken: c.hasToken};
        const was = savedRef.current;
        if (was) setSaved({...was, ...shown, ...(was.hidden && !c.hidden ? {topic: c.topic, sms: c.sms, hidden: undefined} : {})});
        setForm((f) => (f ? {...f, ...shown} : f));
        setState({done: tr('Saved.')});
      } catch (e) {
        setState({error: failed(e)});
        // back to what the mower has
        const c = await loadNotify(next);
        if (!c) return;
        setSaved(c);
        setForm((f) => (f ? {...f, enabled: c.enabled, events: c.events, remind: c.remind, emergencyWait: c.emergencyWait, lang: c.lang} : c));
      }
    });
  };
  const tokenText = () => tr('The token can only contain letters, digits and . _ - ~ + / =.');
  // what the mower said to a save that didn't go
  const failed = (e: unknown) =>
    e instanceof NotifyRejected
      ? e.key === 'token'
        ? tokenText()
        : tr("The mower didn't accept the setting {key}, nothing was saved.", {key: e.key})
      : tr('The mower did not answer.');
  const toggle = (e: NotifyEvent) =>
    instant({events: form.events.includes(e) ? form.events.filter((x) => x !== e) : [...form.events, e]});

  const save = async () => {
    if (form.topic && !validTopic(form.topic.trim())) return setState({error: tr('The topic can only contain letters, digits, - and _.')});
    if (!validServer(form.server)) return setState({error: tr('The server needs to be an address starting with http:// or https://.')});
    if (form.token && !validToken(form.token)) return setState({error: tokenText()});
    setState({busy: true});
    try {
      const c = await saveNotify(form);
      setForm(c);
      setSaved(c);
      setState({
        done: !c.enabled ? tr('Saved. Turned off, nothing is sent.') : c.topic ? tr('Saved. Send a test to see if it arrives.') : tr('Saved. No topic, no messages.'),
      });
    } catch (e) {
      setState({error: failed(e)});
    }
  };

  const test = async () => {
    if (isDemo()) return setState({done: tr('The demo sends nothing, with your mower it comes to the phone.')});
    setState({busy: true});
    try {
      const r = await testNotify();
      setState(
        r === 'sent'
          ? {done: tr('Sent. It should be on the phone in a moment.')}
          : r === 'no topic'
            ? {error: tr('No topic and no phone set up, there is nowhere to send it.')}
            : {error: tr("The mower couldn't reach the ntfy server. Is the address right, and can the mower reach the internet?")},
      );
      void notifyLog().then(setLog);
    } catch {
      setState({error: tr('The mower did not answer.')});
    }
  };

  const snooze = async (seconds: number) => {
    await snoozeNotify(seconds).catch(() => {});
    const c = await loadNotify(form);
    if (c) {
      setForm({...form, snooze: c.snooze});
      setSaved(c);
    }
    setNow(Date.now() / 1000);
  };

  // the phones signed up changed on the mower: kept, the rest of what's typed stays as it is
  const reload = async () => {
    const c = await loadNotify(saved ?? form);
    if (!c) return;
    setSaved(c);
    const {pushes, stored} = savedRef.current ?? c;
    setForm((f) => (f ? {...f, pushes, stored} : c));
  };
  // held back by the login: the password once, then all of it read in the box
  const unlock = async (method: string) => {
    if (await askPassword(purposeOf(method))) await reload();
  };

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
  // what a save sends, not what the mower keeps apart
  const sent = (c: NotifyConfig | null) => JSON.stringify(c && {...c, snooze: 0, pushes: [], sms: undefined, stored: false, hasToken: false, hidden: undefined});
  const dirty = sent(form) !== sent(saved);
  const live = !!saved && saved.enabled && (!!saved.topic || saved.pushes.length > 0 || !!saved.hidden?.topic || !!saved.hidden?.pushes);
  const subscribe = saved?.topic ? `${saved.server.replace(/\/+$/, '')}/${saved.topic}` : null;

  // where the container sends through ntfy: the way in a browser and on other devices, in the app only for those. with
  // the login set only whether there is one until the password
  const topicFields = saved?.hidden ? (
    <div className={local.row}>
      <span>
        {tr('Topic')} · {saved.hidden.topic ? tr('set') : tr('not set')}
      </span>
      <button className={styles.pillButton} onClick={() => void unlock(RPC.notifyGet)}>
        {tr('Show/Change')}
      </button>
    </div>
  ) : (
    <>
      <div className={local.grid}>
        <label className={styles.field}>
          {tr('ntfy server')}
          <input value={form.server} onChange={(e) => set({server: e.target.value})} placeholder="https://ntfy.sh" />
        </label>
        <label className={styles.field}>
          {tr('Topic')}
          <span className={local.row}>
            <input value={form.topic} onChange={(e) => set({topic: e.target.value})} placeholder={tr('empty: no messages')} />
            <button className={styles.pillButton} onClick={() => set({topic: randomTopic()})}>
              {tr('Random')}
            </button>
          </span>
        </label>
        <label className={styles.field}>
          {tr('Access token (optional)')}
          <input
            type="password"
            autoComplete="off"
            value={form.token === '-' ? '' : form.token}
            onChange={(e) => set({token: e.target.value})}
            placeholder={form.hasToken ? tr('saved, leave empty to keep it') : tr('only for a server that needs one')}
          />
        </label>
      </div>
      {form.hasToken && (
        <label className={styles.check}>
          <input type="checkbox" checked={form.token === '-'} onChange={(e) => set({token: e.target.checked ? '-' : ''})} />
          {tr('Remove the saved token')}
        </label>
      )}
      <p className={styles.dim}>
        {tr(
          'On ntfy.sh anyone who knows the topic can read along: take a random one, or your own server with a token. The messages only say what the mower is doing.',
        )}
      </p>
      {subscribe && (
        <p className={styles.dim}>
          {tr('Subscribe in the ntfy app to {topic} on {server}, or open it in the browser:', {topic: saved!.topic, server: saved!.server})}{' '}
          <a href={subscribe} target="_blank" rel="noreferrer">
            {subscribe}
          </a>
        </p>
      )}
    </>
  );

  return (
    <section className={styles.card}>
      <p className={styles.dim}>
        {tr(
          'A message on your phone when the mower needs you: an emergency stop, docking given up and the like. {who} sends it through ntfy, also when no app is open and away from home.',
          {who: os ? 'MowBite OS' : tr('The container on the mower')},
        )}
        {!own && ` ${tr('Install the ntfy app (Android or iOS) and subscribe to the topic below.')}`}
      </p>
      {saved?.hidden && <p className={local.info}>{tr('The login is on. To see the topic and phones or to change something, the app asks for the password once.')}</p>}
      <label className={styles.check}>
        <input type="checkbox" checked={form.enabled} onChange={(e) => instant({enabled: e.target.checked})} />
        {tr('Send push messages')}
      </label>
      {phone && saved && <PhonePushSettings saved={saved} reload={reload} unlock={() => unlock(RPC.notifyPushAdd)} styles={styles} />}
      {saved && (saved.sms || saved.hidden?.sms !== undefined) && (
        <SmsNumbers saved={saved.sms} held={saved.hidden?.sms} events={shownEvents} reload={reload} unlock={() => void unlock(RPC.notifySmsAdd)} styles={styles} />
      )}
      {own ? (
        <details className={local.more}>
          <summary>{tr('Through an ntfy topic, for other devices')}</summary>
          <p className={styles.dim}>{tr("An iPhone, a browser, a phone without MowBite: subscribe to the topic there in the ntfy app. This phone doesn't need it.")}</p>
          {topicFields}
        </details>
      ) : (
        topicFields
      )}
      <label className={styles.field}>
        {tr('Name in the messages')}
        <input value={form.name} maxLength={40} onChange={(e) => set({name: e.target.value})} placeholder={tr('The mower')} />
      </label>

      <h3 className={local.sub}>{tr('Tell me about')}</h3>
      <div className={local.events}>
        {/* standing still and a start of the schedule that didn't go are told by a newer container only, shown while
            that can't be told. a start turned down only MowBite OS says, going home at sunset only a mower with that
            setting */}
        {shownEvents.map((e) => (
          <label key={e.key} className={styles.check}>
            <input type="checkbox" checked={form.events.includes(e.key)} onChange={() => toggle(e.key)} />
            {/* MowBite OS also tells with it when it's in the dock but not charging */}
            {tr(e.key === 'dock_failed' && os ? 'Docking given up, not charging in the dock' : e.label)}
          </label>
        ))}
      </div>
      {alarm && !form.events.includes('alarm') && <p className={styles.dim}>{tr('Without it, only the app shows an alarm, and only while it can reach the mower.')}</p>}
      {os && <p className={styles.dim}>{tr('A change to the schedule or to where the messages go is always reported.')}</p>}

      {form.events.includes('emergency') && (
        <>
          <h3 className={local.sub}>{tr('Report an emergency stop')}</h3>
          <div className={styles.segment}>
            {EMERGENCY_WAIT.map((s) => (
              <button key={s} className={form.emergencyWait === s ? styles.segmentOn : undefined} onClick={() => instant({emergencyWait: s})}>
                {s === 0 ? tr('right away') : s < 60 ? tr('after {n} s', {n: s}) : tr('after {n} min', {n: s / 60})}
              </button>
            ))}
          </div>
          <p className={styles.dim}>
            {tr('Only once the emergency stop has lasted that long: a bumper touched while docking often clears itself within seconds.')}
          </p>
        </>
      )}

      <h3 className={local.sub}>{tr('Remind me')}</h3>
      <div className={styles.segment}>
        {REMIND.map((m) => (
          <button key={m} className={form.remind === m ? styles.segmentOn : undefined} onClick={() => instant({remind: m})}>
            {m ? tr('every {n} min', {n: m}) : tr('never')}
          </button>
        ))}
      </div>
      <p className={styles.dim}>
        {tr("Again and again while the mower can't carry on by itself: in an emergency stop, or outside the dock after it gave up.")}{' '}
        {os ? tr('Snooze here pauses that for a while.') : tr('Snooze pauses that for a while, also from the message (in the home network).')}
      </p>

      <h3 className={local.sub}>{tr('Language of the messages')}</h3>
      <div className={styles.segment}>
        {(
          [
            ['de', 'Deutsch'],
            ['en', 'English'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} className={form.lang === k ? styles.segmentOn : undefined} onClick={() => instant({lang: k})}>
            {label}
          </button>
        ))}
      </div>

      <div className={local.actions}>
        <button className={styles.pillButton} onClick={save} disabled={state.busy || !dirty}>
          {tr('Save')}
        </button>
        <button className={styles.pillButton} onClick={test} disabled={state.busy || !live || dirty}>
          {tr('Send a test')}
        </button>
        {live &&
          saved?.remind !== 0 &&
          (form.snooze > now ? (
            <button className={styles.pillButton} onClick={() => void snooze(0)}>
              {tr('Snoozed until {time}, wake up', {time: clock(form.snooze)})}
            </button>
          ) : (
            <button className={styles.pillButton} onClick={() => void snooze(3600)}>
              {tr('Snooze 1 h')}
            </button>
          ))}
      </div>
      {state.done && <p className={styles.dim}>{state.done}</p>}
      {state.error && <p className={styles.error}>{state.error}</p>}
      {!state.done && !state.error && <p className={styles.dim}>{tr('Switches and choices save right away, what you type with Save.')}</p>}
      {log.length > 0 && (
        <ul className={local.log}>
          {log.slice(0, 5).map((l, i) => (
            <li key={i} className={l.sent ? undefined : styles.error}>
              <span>{`${dayLabel(new Date(l.t * 1000))}, ${clock(l.t)}`}</span> {l.sent ? tr('sent') : tr('failed')} · {l.title}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
