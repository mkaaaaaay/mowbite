'use client';

import {useAlarm} from '@/hooks/useAlarm';
import {useGroupOpen} from '@/hooks/useGroupOpen';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {useShownNotify} from '@/hooks/useNotify';
import {useNow} from '@/hooks/useNow';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {
  alarmStands,
  alarmSummary,
  DISTANCES,
  GARDEN_MINUTES,
  hoursOf,
  loadAlarmSettings,
  metersText,
  minutesText,
  PAUSE_MINUTES,
  pauseAlarm,
  pauseText,
  saveAlarmSettings,
  SIREN_SECONDS,
  sirenText,
  withOwn,
  type AlarmSettings as Chosen,
  type AlarmStands,
} from '@/lib/alarm';
import {todayClock} from '@/lib/dates';
import {tr, useLang} from '@/lib/i18n';
import {notifyOn} from '@/lib/notify';
import {RPC} from '@/lib/openmower';
import {hoursProblem, type Hours} from '@/lib/quiet';
import {answerError} from '@/lib/rpcText';
import {lastSpeaker, listenSpeaker, noSpeaker} from '@/lib/sound';
import {useEffect, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import FoldCard from './FoldCard';
import {CheckIcon, DockIcon, HandIcon, ShieldIcon, TreeIcon} from './icons';
import local from './AlarmSettings.module.css';
import shared from './LightSettings.module.css';
import {HoursFields, QuietChoice} from './QuietTime';
import Switch from './Switch';

// how it stands: its words, its shield and its colour
const STANDS: Record<AlarmStands, {text: string; sign?: 'tick' | 'bars' | 'mark'; tone?: 'good' | 'warn' | 'bad'}> = {
  dock: {text: 'Armed in the dock', sign: 'tick', tone: 'good'},
  garden: {text: 'Armed in the garden', sign: 'tick', tone: 'good'},
  none: {text: 'Not armed right now'},
  off: {text: 'Off'},
  paused: {text: 'Off until {time}', sign: 'bars', tone: 'warn'},
  moved: {text: 'Alarm: mower moved', sign: 'mark', tone: 'bad'},
  taken: {text: 'Alarm: mower no longer in its place', sign: 'mark', tone: 'bad'},
  unknown: {text: '–'},
};
// how often it's asked again while it's open
const LOOK_MS = 15_000;
// typed times go out once nothing was typed for this long
const TYPED_MS = 1500;

type Row = keyof Chosen | 'pause';

// the hours it watches, sent once both are typed
function WatchHours({hours, styles, onChange}: {hours: Hours; styles: Record<string, string>; onChange: (h: Hours) => void}) {
  const [typed, setTyped] = useState<Hours | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = typed ?? hours;
  const send = (h: Hours | null) => {
    clearTimeout(timer.current);
    if (!h || hoursProblem(h)) return;
    setTyped(null);
    if (h.from !== hours.from || h.to !== hours.to) onChange(h);
  };
  return (
    <HoursFields
      hours={shown}
      styles={styles}
      onChange={(changed) => {
        const next = {from: shown.from, to: shown.to, ...changed};
        setTyped(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => send(next), TYPED_MS);
      }}
      onBlur={() => send(typed)}
    />
  );
}

// one setting: its choices, a line on it, and below what came of it
function Row<T extends string | number>({note, children, ...choice}: {label: string; value: T; choices: [T, string][]; onChange: (v: T) => void; note?: string; children: ReactNode}) {
  return (
    <div>
      <QuietChoice tight {...choice} />
      {note && <p className={shared.small}>{note}</p>}
      {children}
    </div>
  );
}

function Part({icon, title, children}: {icon: ReactNode; title: string; children: ReactNode}) {
  return (
    <section className={local.part}>
      <h4>
        {icon}
        {title}
      </h4>
      {children}
    </section>
  );
}

// the theft alarm of MowBite OS as the user wants it (alarm.settings, api 151): on or off, where, off for carrying the
// mower, the rest folded. each change goes to the mower at once
export function AlarmSettings({styles}: {styles: Record<string, string>}) {
  useLang();
  const open = useGroupOpen();
  const live = useMowerStateValue(isLive);
  const canHear = !!useRpcMethods()?.has(RPC.soundList);
  // undefined: loading, null: it didn't answer
  const [saved, setSaved] = useState<Chosen | null>();
  const {alarm, look} = useAlarm(open && live, LOOK_MS);
  const heard = useSyncExternalStore(listenSpeaker, lastSpeaker, () => undefined);
  const speaker = canHear && heard !== undefined && !noSpeaker(heard);
  const notify = useShownNotify();
  // whether a message about it comes, undefined before that's known
  const told = notify && notifyOn(notify) && notify.events.includes('alarm');
  // on their way to the mower, shown already
  const [waiting, setWaiting] = useState<Partial<Chosen>[]>([]);
  const [error, setError] = useState<{at: Row; text: string} | null>(null);
  const [pausing, setPausing] = useState(false);
  const now = useNow(open && !!alarm?.paused_until, 1000);

  useEffect(() => {
    if (open && live) void loadAlarmSettings().then(setSaved, () => setSaved((s) => s ?? null));
  }, [open, live]);

  if (!saved)
    return saved === null || !live ? (
      <section className={styles.card}>
        <p className={styles.dim}>{tr("The mower can't be reached right now.")}</p>
      </section>
    ) : null;

  const s = waiting.reduce<Chosen>((all, change) => ({...all, ...change}), saved);
  const change = (at: Row, what: Partial<Chosen>) => {
    setError(null);
    setWaiting((all) => [...all, what]);
    void saveAlarmSettings(what)
      .then(
        (all) => {
          setSaved(all);
          return look();
        },
        (e) => setError({at, text: answerError(e)}),
      )
      .finally(() => setWaiting((all) => all.filter((w) => w !== what)));
  };
  const pause = (off: boolean) => {
    setError(null);
    setPausing(true);
    void pauseAlarm(off)
      .then(look, (e) => setError({at: 'pause', text: answerError(e)}))
      .finally(() => setPausing(false));
  };
  const wrong = (...at: Row[]) =>
    error &&
    at.includes(error.at) && (
      <p className={styles.error} role="alert">
        {error.text}
      </p>
    );

  const stands = live ? alarmStands(s, alarm, now) : 'unknown';
  const {text, sign, tone} = STANDS[stands];
  const place = (at: 'dock' | 'garden', icon: ReactNode, label: string) => (
    <button type="button" className={local.place} aria-pressed={s[at]} onClick={() => change(at, {[at]: !s[at]})}>
      {icon}
      {label}
      <i>{s[at] && <CheckIcon size={13} />}</i>
    </button>
  );
  const {mode} = s.hours;
  return (
    <section className={styles.card}>
      <fieldset className={local.all} disabled={!live} data-alarm-stands={stands}>
        <label className={local.head} data-tone={tone}>
          <span className={local.round}>
            <ShieldIcon size={26} sign={sign} />
          </span>
          <b role="status">{tr(text, {time: alarm?.paused_until ? todayClock(alarm.paused_until) : ''})}</b>
          <Switch checked={s.enabled} aria-label={tr('Alarm')} onChange={(enabled) => change('enabled', {enabled})} />
        </label>
        {wrong('enabled')}
        {s.enabled && (
          <>
            <div className={local.places}>
              {place('dock', <DockIcon size={24} />, tr('In the dock'))}
              {place('garden', <TreeIcon size={24} />, tr('In the garden'))}
            </div>
            {wrong('dock', 'garden')}
            <button type="button" className={local.carry} disabled={pausing} onClick={() => pause(stands !== 'paused')}>
              {stands === 'paused' ? <ShieldIcon size={21} sign="tick" /> : <HandIcon size={21} />}
              {stands === 'paused' ? tr('Turn back on') : tr("I'm carrying it myself")}
              {stands !== 'paused' && <small>{tr('{time} off', {time: pauseText(s.pause_minutes)})}</small>}
            </button>
            {wrong('pause')}
            {told === false && (
              <p className={styles.dim}>
                <a href="#notify">{tr('Alarm notifications are off.')}</a>
              </p>
            )}
            <div className={local.more}>
              <FoldCard id="alarm-more" title={<h3>{tr('More')}</h3>} summary={alarmSummary(s, speaker)}>
                {s.dock && (
                  <Part icon={<DockIcon size={17} />} title={tr('In the dock')}>
                    <Row
                      label={tr('Report')}
                      value={s.dock_lift ? 'lift' : 'away'}
                      choices={[
                        ['lift', tr('when lifted')],
                        ['away', tr('when carried away')],
                      ]}
                      onChange={(v) => change('dock_lift', {dock_lift: v === 'lift'})}
                    >
                      {wrong('dock_lift')}
                    </Row>
                  </Part>
                )}
                {s.garden && (
                  <Part icon={<TreeIcon size={17} />} title={tr('In the garden')}>
                    <Row
                      label={tr('Armed after')}
                      value={s.garden_minutes}
                      choices={withOwn(GARDEN_MINUTES, s.garden_minutes).map((v) => [v, minutesText(v)])}
                      onChange={(garden_minutes) => change('garden_minutes', {garden_minutes})}
                      note={tr('Always at once after driving on its own.')}
                    >
                      {wrong('garden_minutes')}
                    </Row>
                  </Part>
                )}
                <Part icon={<ShieldIcon size={17} />} title={tr('General')}>
                  <Row
                    label={tr('Distance outside the areas')}
                    value={s.distance}
                    choices={withOwn(DISTANCES, s.distance).map((v) => [v, metersText(v)])}
                    onChange={(distance) => change('distance', {distance})}
                  >
                    {wrong('distance')}
                  </Row>
                  <Row
                    label={tr('Hours')}
                    value={mode}
                    choices={[
                      ['always', tr('Always')],
                      ['dark', tr('After dark')],
                      ['time', tr('From … to …')],
                    ]}
                    onChange={(to) => change('hours', {hours: {mode: to, ...hoursOf(s)}})}
                  >
                    {mode === 'time' && <WatchHours hours={hoursOf(s)} styles={styles} onChange={(h) => change('hours', {hours: {mode: 'time', ...h}})} />}
                    {wrong('hours')}
                  </Row>
                  {speaker && (
                    <Row
                      label={tr('Siren on the mower')}
                      value={s.siren ? s.siren_seconds : 0}
                      choices={[0, ...(s.siren ? withOwn(SIREN_SECONDS, s.siren_seconds) : SIREN_SECONDS)].map((v) => [v, v ? sirenText(v) : tr('Off')])}
                      onChange={(v) => change('siren', v ? {siren: true, siren_seconds: v} : {siren: false})}
                      note={tr('Only once the mower is carried away, even during quiet time.')}
                    >
                      {wrong('siren')}
                    </Row>
                  )}
                  <Row
                    label={tr("“I'm carrying it myself” lasts")}
                    value={s.pause_minutes}
                    choices={withOwn(PAUSE_MINUTES, s.pause_minutes).map((v) => [v, pauseText(v)])}
                    onChange={(pause_minutes) => change('pause_minutes', {pause_minutes})}
                  >
                    {wrong('pause_minutes')}
                  </Row>
                </Part>
                {told && <p className={shared.small}>{tr("You'll get a notification if the alarm is changed, paused, or turned off.")}</p>}
              </FoldCard>
            </div>
          </>
        )}
      </fieldset>
    </section>
  );
}
