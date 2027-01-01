'use client';

import {useAlarm} from '@/hooks/useAlarm';
import {useLastReport} from '@/hooks/useLastReport';
import {isLive, useMowerStateValue} from '@/hooks/useMowerState';
import {useNow} from '@/hooks/useNow';
import {usePoll} from '@/hooks/usePoll';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {alarmPhoto, clearAlarm, knownPosition, loadPhotos, mapsLink, pausedUntil, shareText, wholeMeters, type AlarmPhoto, type AlarmPosition, type AlarmState} from '@/lib/alarm';
import {base64Of} from '@/lib/base64';
import {clock, todayClock} from '@/lib/dates';
import {reasonSentence} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {selectedMower} from '@/lib/mowers';
import {RPC} from '@/lib/openmower';
import {answerError} from '@/lib/rpcText';
import {canShareText, shareWords} from '@/lib/saveFile';
import Link from 'next/link';
import {useState, type ReactNode} from 'react';
import {AlarmPlace} from './AlarmPlace';
import {PhotoImage} from './AlarmPhotos';
import {PinIcon, ShareIcon} from './icons';
import local from './AlarmCard.module.css';
import photos from './AlarmPhotos.module.css';
import shared from './AutoUpdate.module.css';
import styles from './HostOs.module.css';

const LOOK_MS = 60_000;
// it takes one with each of them at a time
const CAMERAS = 4;

// the newest photo of the alarm that began then, from the front where there is one
function useNewestPhoto(since: number | null): AlarmPhoto | null {
  const [newest, setNewest] = useState<{since: number; photo: AlarmPhoto | null} | null>(null);
  usePoll(
    () =>
      loadPhotos({alarm: since!, limit: CAMERAS}).then(
        ({photos}) => setNewest({since: since!, photo: photos.find((p) => p.camera_id === 'stereo') ?? photos[0] ?? null}),
        () => undefined,
      ),
    LOOK_MS,
    {on: since !== null, event: 'ALARM_PHOTOS'},
  );
  return newest && newest.since === since ? newest.photo : null;
}

// what happened, since when, where the mower is and the last picture, with the way there. picture: shown as it is, and how
// to get it in base64 to share it
function AlarmBox({
  state,
  title,
  why,
  since,
  where,
  picture,
  children,
}: {
  state: AlarmState;
  title: string;
  why?: string;
  since: number | null;
  where: AlarmPosition | null;
  picture: {shown: ReactNode; data: () => Promise<string>} | null;
  children?: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const share = async () => {
    if (!where) return;
    setError(null);
    const text = shareText(selectedMower()?.name || tr('Mower'), where, todayClock(where.t));
    // (the place counts, also without the picture)
    const data = await picture?.data().catch(() => null);
    await shareWords(text, data ? {name: 'mowbite-alarm.jpg', data} : undefined).catch((e) => setError(answerError(e)));
  };
  return (
    <div className={[styles.box, shared.error, shared.banner].join(' ')} data-alarm={state} role="alert">
      <strong>{title}</strong>
      <span>
        {why && `${why} `}
        {since === null ? tr("Since when isn't known, the mower's clock wasn't set reliably.") : `${tr('Since {time}', {time: todayClock(since)})}.`}
      </span>
      {where ? (
        <div className={local.where}>
          <AlarmPlace at={where} />
          <span>{tr('Position accurate to {accuracy} m, as of {time}', {accuracy: wholeMeters(where.accuracy), time: todayClock(where.t)})}</span>
        </div>
      ) : (
        <span>{tr('No position known.')}</span>
      )}
      {picture?.shown}
      {where && (
        <div className={local.go}>
          <a href={mapsLink(where)} target="_blank" rel="noreferrer noopener">
            <PinIcon size={18} />
            {tr('Google Maps')}
          </a>
          {canShareText() && (
            <button type="button" onClick={() => void share()}>
              <ShareIcon size={18} />
              {tr('Share')}
            </button>
          )}
        </div>
      )}
      {error && <span className={shared.warn}>{error}</span>}
      {children}
    </div>
  );
}

const titleOf = (state: AlarmState) => (state === 'taken' ? tr('Alarm: mower no longer in its place') : tr('Alarm: mower moved'));

// The theft alarm on the dashboard while it's on (alarm.get, api 94), cleared with a second tap. while it's paused only
// until when. with the mower out of reach the last report this phone got (api 158), nothing to clear then
export function AlarmCard() {
  const methods = useRpcMethods();
  const offered = !!methods?.has(RPC.alarmGet);
  const live = useMowerStateValue(isLive);
  const {alarm, setAlarm} = useAlarm(offered, LOOK_MS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const {sure, confirm} = useSure();
  const since = alarm && alarm.state !== 'none' ? alarm.since : null;
  const photo = useNewestPhoto(methods?.has(RPC.alarmPhotosList) ? since : null);
  const report = useLastReport(!live);
  const now = useNow(!!alarm?.paused_until, 1000);
  if (report) {
    const {picture} = report;
    const name = selectedMower()?.name;
    return (
      <AlarmBox
        state={report.state}
        // (a report doesn't say why, it may have been set off by hand)
        title={name ? tr('Alarm report: {name}', {name}) : tr('Alarm report')}
        since={report.alarm}
        where={report.position}
        picture={
          picture && {
            shown: (
              <div className={local.latest}>
                <span className={photos.image}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a data url held in memory, nothing to optimise */}
                  <img src={`data:image/jpeg;base64,${picture.data}`} alt="" />
                </span>
                <span>{tr('Photo from {time}', {time: todayClock(picture.t)})}</span>
              </div>
            ),
            data: async () => picture.data,
          }
        }
      />
    );
  }
  const paused = offered ? pausedUntil(alarm, now) : null;
  if (paused) return <p className={shared.dim} data-alarm="paused">{tr('Alarm off until {time}', {time: todayClock(paused)})}</p>;
  if (!offered || !alarm || alarm.state === 'none') return note ? <p className={shared.dim}>{note}</p> : null;
  const byHand = alarm.reason === 'RAISED';
  const clear = () => {
    setBusy(true);
    setError(null);
    clearAlarm()
      .then((cleared) => {
        setNote(cleared ? null : tr('The alarm was already cleared.'));
        setAlarm(null);
      })
      .catch((e) => setError(tr("Couldn't clear the alarm ({why}). Try again.", {why: answerError(e)})))
      .finally(() => setBusy(false));
  };
  return (
    <AlarmBox
      state={alarm.state}
      title={byHand ? tr('Alarm: triggered manually') : titleOf(alarm.state)}
      why={
        byHand
          ? undefined
          : alarm.reason
            ? reasonSentence(alarm.reason, 'ALARM', {limit: alarm.limit})
            : alarm.state === 'moved'
              ? tr('It was lifted in the dock or left its charging contacts without a command.')
              : undefined
      }
      since={alarm.since}
      where={knownPosition(alarm)}
      picture={
        photo && {
          shown: (
            <Link className={local.latest} href="/settings#alarm-photos">
              <PhotoImage photo={photo} />
              <span>{tr('Photo from {time}', {time: clock(photo.t, true)})}</span>
            </Link>
          ),
          data: () => alarmPhoto(photo).then(base64Of),
        }
      }
    >
      {sure === 'clear' && <span>{tr('Only clear the alarm once the mower is back where it belongs.')}</span>}
      <button className={[shared.control, sure ? shared.danger : ''].join(' ')} disabled={busy} onClick={() => confirm('clear', clear)} data-alarm-clear>
        {sure ? tr('Tap again to clear the alarm') : tr('Clear the alarm')}
      </button>
      {error && <span className={shared.warn}>{error}</span>}
    </AlarmBox>
  );
}
