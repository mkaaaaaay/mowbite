'use client';

import {reloadShownNotify, useShownNotify} from '@/hooks/useNotify';
import {usePhonePush} from '@/hooks/usePhonePush';
import {usePoll} from '@/hooks/usePoll';
import {minutesText, REPORT_MINUTES, withOwn, type AlarmSettings as Chosen} from '@/lib/alarm';
import {useBoxMissing} from '@/lib/auth/ui';
import {todayClock} from '@/lib/dates';
import {tr} from '@/lib/i18n';
import {isApp} from '@/lib/native';
import {beginTelegram, removeTelegram, signedUp, testTelegram} from '@/lib/notify';
import {RPC} from '@/lib/openmower';
import {NTFY, withPush} from '@/lib/push';
import {answerError, HOST_TOO_OLD} from '@/lib/rpcText';
import {useState, type ReactNode} from 'react';
import local from './AlarmSettings.module.css';
import steps from './NotifySettings.module.css';
import {CheckIcon, PhoneIcon, ShareIcon} from './icons';
import {SaidLine} from './NotifyFields';
import {QuietChoice} from './QuietTime';
import {SwitchLine} from './Switch';

const BOT_FATHER = 'https://t.me/BotFather';
const WAIT_MS = 2000;

// who gets the reports (notify.get, api 158). any: whether anyone does, undefined before that's known. held back by the
// login only the number of phones and whether there's a bot are told
export function useReportTargets() {
  const config = useShownNotify();
  const phone = usePhonePush();
  const {status, alarmKey} = phone;
  const held = config?.hidden;
  // this phone: with its key, among those the mower seals for as far as it says
  const here = !!status?.endpoint && alarmKey && (held ? held.pushes > 0 : !!config?.sealed && signedUp(config.sealed, status.endpoint));
  const phones = held ? held.pushes > 0 : !!config?.sealed?.length;
  const chat = held ? !!held.telegram : !!config?.telegram?.chat;
  return {phone, here, phones, chat, chatName: config?.telegram?.chat ?? null, any: config && (phones || chat)};
}
type Targets = ReturnType<typeof useReportTargets>;

function ThisPhone({targets: {phone, here, phones}, styles}: {targets: Targets; styles: Record<string, string>}) {
  const {status, chosen, enable} = phone;
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const app = isApp();
  const list = status?.distributors ?? [];
  const sign = () => {
    setBusy(true);
    setError(null);
    void enable(pick ?? chosen, reloadShownNotify)
      .then(setError)
      .finally(() => setBusy(false));
  };
  const done = app ? here : phones;
  return (
    <div className={local.channel}>
      <div className={local.way}>
        <PhoneIcon size={19} />
        <span>
          <b>{app ? tr('This phone') : tr('Phone')}</b>
          {done ? <small>{tr('registered')}</small> : !app && <small>{tr('Register in the MowBite app on your phone')}</small>}
        </span>
        {done ? (
          <CheckIcon size={18} />
        ) : (
          app &&
          !!list.length && (
            <button type="button" className={styles.pillButton} disabled={busy} onClick={sign}>
              {tr('Register')}
            </button>
          )
        )}
      </div>
      {app && status && !list.length && (
        <>
          <p className={styles.dim}>{tr('There is no such app on this phone yet.')}</p>
          <div className={local.row}>
            <button type="button" className={styles.pillButton} onClick={() => void withPush((p) => p.openStore({id: NTFY}))}>
              {tr('Get ntfy')}
            </button>
          </div>
        </>
      )}
      {app && !here && !chosen && list.length > 1 && (
        <div className={styles.segment}>
          {list.map((d) => (
            <button key={d.id} type="button" className={pick === d.id ? styles.segmentOn : undefined} onClick={() => setPick(d.id)}>
              {d.name}
            </button>
          ))}
        </div>
      )}
      <SaidLine said={{error}} styles={styles} />
    </div>
  );
}

// a chat of Telegram (notify.telegram_*, api 158): a bot of the user's own, its token, then its link opened on a phone
function TelegramChat({targets: {chat, chatName}, styles}: {targets: Targets; styles: Record<string, string>}) {
  const [setup, setSetup] = useState(false);
  const [token, setToken] = useState('');
  const [link, setLink] = useState<{link: string; until: number} | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const locked = useBoxMissing(RPC.notifyTelegramBegin);
  const waiting = !!link && !chatName;
  // asked while it waits for the link only
  usePoll(
    async () => {
      if (Date.now() / 1000 > link!.until) setLink(null);
      else await reloadShownNotify().catch(() => undefined);
    },
    WAIT_MS,
    {on: waiting},
  );
  const close = () => {
    setSetup(false);
    setLink(null);
    setToken('');
    setError(null);
  };
  if (setup && chatName) close();
  const go = (call: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNote(null);
    void call()
      .catch((e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  const head = (right: ReactNode) => (
    <div className={local.way}>
      <ShareIcon size={19} />
      <span>
        <b>Telegram</b>
        {chat && !setup && <small>{chatName ? tr('connected to “{chat}”', {chat: chatName}) : tr('connected')}</small>}
      </span>
      {right}
    </div>
  );
  if (chat && !setup)
    return (
      <div className={local.channel}>
        {head(<CheckIcon size={18} />)}
        <p className={styles.dim}>{tr('The other messages go to this chat too. Telegram can see the photos.')}</p>
        {locked && <p className={styles.dim}>{tr(HOST_TOO_OLD)}</p>}
        <div className={local.row}>
          <button
            type="button"
            className={styles.pillButton}
            disabled={busy}
            onClick={() =>
              go(async () => {
                if ((await testTelegram()) !== 'sent') throw new Error(tr("Can't reach Telegram"));
                setNote(tr('Test sent.'));
              })
            }
          >
            {tr('Send a test')}
          </button>
          <button type="button" className={styles.pillButton} disabled={busy || locked} onClick={() => go(() => removeTelegram().then(reloadShownNotify))}>
            {tr('Remove')}
          </button>
        </div>
        {note && (
          <p className={styles.dim} role="status">
            {note}
          </p>
        )}
        <SaidLine said={{error}} styles={styles} />
      </div>
    );
  if (!setup)
    return (
      <div className={local.channel}>
        {head(
          <button type="button" className={styles.pillButton} disabled={locked} onClick={() => setSetup(true)}>
            {tr('Set up')}
          </button>,
        )}
        {locked && <p className={styles.dim}>{tr(HOST_TOO_OLD)}</p>}
      </div>
    );
  return (
    <div className={local.channel}>
      {head(
        <button type="button" className={styles.pillButton} onClick={close}>
          {tr('Cancel')}
        </button>,
      )}
      <ol className={steps.steps}>
        <li>
          <h3>{tr('Create a bot')}</h3>
          <p className={styles.dim}>{tr('Send /newbot to BotFather and give the bot a name.')}</p>
          <a className={styles.pillButton} href={BOT_FATHER} target="_blank" rel="noreferrer">
            {tr('Open BotFather')}
          </a>
        </li>
        <li>
          <h3>{tr('Enter the token')}</h3>
          <div className={local.token}>
            <input
              value={token}
              aria-label={tr('Enter the token')}
              placeholder="123456789:AAE…"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setToken(e.target.value.trim());
                setLink(null);
              }}
            />
            <button type="button" className={styles.pillButton} data-primary disabled={!token || busy || !!link} onClick={() => go(() => beginTelegram(token).then(setLink))}>
              {link ? <CheckIcon size={16} /> : tr('Next')}
            </button>
          </div>
          <SaidLine said={{error}} styles={styles} />
        </li>
        <li className={link ? undefined : local.later}>
          <h3>{tr('Connect your chat')}</h3>
          <p className={styles.dim}>{tr('Open Telegram on your phone and tap Start.')}</p>
          {link && (
            <>
              <a className={steps.open} data-primary href={link.link} target="_blank" rel="noreferrer">
                {tr('Open Telegram')}
              </a>
              <p className={styles.dim} role="status">
                {tr('Waiting for Telegram until {time}', {time: todayClock(link.until)})}
              </p>
            </>
          )}
        </li>
      </ol>
    </div>
  );
}

// where the mower is in an alarm, told to the phones with a key and to a chat (api 158)
export function AlarmReports({
  s,
  targets,
  change,
  wrong,
  cameras,
  modem,
  styles,
}: {
  s: Chosen;
  targets: Targets;
  change: (what: Partial<Chosen>) => void;
  wrong: ReactNode;
  cameras: boolean;
  modem: boolean;
  styles: Record<string, string>;
}) {
  const minutes = s.report_minutes ?? 5;
  return (
    <>
      <ThisPhone targets={targets} styles={styles} />
      <TelegramChat targets={targets} styles={styles} />
      {targets.any && (
        <>
          <SwitchLine className={local.line} checked={!!s.report_position} onChange={(report_position) => change({report_position})}>
            {tr('Send location')}
          </SwitchLine>
          {cameras && (
            <SwitchLine className={local.line} checked={!!s.report_photos && !!s.photos} disabled={!s.photos} onChange={(report_photos) => change({report_photos})}>
              <span>
                {tr('Include a photo')}
                {!s.photos && <small>{tr('Needs photos to be turned on')}</small>}
              </span>
            </SwitchLine>
          )}
          {(s.report_position || (s.report_photos && s.photos)) && (
            <div className={local.choice}>
              <QuietChoice
                tight
                label={tr('Every')}
                value={minutes}
                choices={withOwn(REPORT_MINUTES, minutes).map((v) => [v, minutesText(v)])}
                onChange={(report_minutes) => change({report_minutes})}
              />
              <p className={styles.dim}>{tr('After an hour, at most every 30 min.')}</p>
            </div>
          )}
          {modem && (
            <SwitchLine className={local.line} checked={!!s.mobile} onChange={(mobile) => change({mobile})}>
              {tr('Turn on mobile data right away')}
            </SwitchLine>
          )}
        </>
      )}
      {wrong}
    </>
  );
}
