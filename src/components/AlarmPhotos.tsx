'use client';

import {useHash} from '@/hooks/useHash';
import {useRpcImage} from '@/hooks/useRpcImage';
import {useSure} from '@/hooks/useSure';
import {alarmPhoto, deletePhotos, loadPhotos, photosText, type AlarmPhoto, type AlarmPhotos as Kept} from '@/lib/alarm';
import {base64Of} from '@/lib/base64';
import {clock, nearClock} from '@/lib/dates';
import {tr} from '@/lib/i18n';
import {onTopic} from '@/lib/mqttClient';
import {TOPIC} from '@/lib/openmower';
import {answerError} from '@/lib/rpcText';
import {canShareFiles, savePieces} from '@/lib/saveFile';
import {useEffect, useState} from 'react';
import local from './AlarmPhotos.module.css';
import FoldCard from './FoldCard';
import {SaidLine} from './NotifyFields';

// small ones loaded in one go, more by a tap
const AT_ONCE = 12;
const CAMERA: Record<string, string> = {stereo: 'Front', oa_left: 'Left', oa_right: 'Right', rear: 'Rear'};
const cameraOf = (p: AlarmPhoto) => tr(CAMERA[p.camera_id] ?? p.camera_id);

export function PhotoImage({photo}: {photo: AlarmPhoto}) {
  const {url, failed} = useRpcImage(photo, alarmPhoto);
  return (
    <span className={local.image}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data url held in memory, nothing to optimise */}
      {url ? <img src={url} alt={`${cameraOf(photo)}, ${clock(photo.t, true)}`} /> : failed && <small>{tr('Photo not loaded: {why}', {why: failed})}</small>}
    </span>
  );
}

// The photos the mower kept of its alarms (alarm.photos.*, api 157): a line for each alarm, its photos small, one large.
// on: the settings are open. taking: it takes some in an alarm, else it shows only while there are any
export function AlarmPhotos({on, taking, styles}: {on: boolean; taking: boolean; styles: Record<string, string>}) {
  const linked = useHash() === 'alarm-photos';
  const [kept, setKept] = useState<Kept>();
  // the alarm unfolded, null: none
  const [alarm, setAlarm] = useState<number | null>(null);
  const [large, setLarge] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const {sure, confirm} = useSure(!busy);

  // those of one alarm, without one the newest's
  const look = (which?: number) =>
    loadPhotos({...(which !== undefined && {alarm: which}), limit: AT_ONCE}).then(
      (k) => {
        setKept(k);
        setAlarm(which ?? k.alarms[0]?.alarm ?? null);
        setLarge(null);
        setError(null);
      },
      (e) => setError(answerError(e)),
    );
  useEffect(() => {
    if (!on) return;
    void look();
    return onTopic(TOPIC.events, (payload) => {
      if (payload.toString().includes('"ALARM_PHOTOS"')) void look();
    });
  }, [on]);

  const count = kept?.alarms.reduce((n, a) => n + a.photos, 0);
  if (!taking && !count) return null;
  const failed = (e: unknown) => setError(answerError(e));
  const older = () =>
    void loadPhotos({before: kept!.photos.at(-1)!.name, limit: AT_ONCE}).then((k) => setKept((now) => now && {...now, photos: [...now.photos, ...k.photos], more: k.more}), failed);
  const remove = (which: number) => {
    setBusy(true);
    void deletePhotos(which)
      .then(() => look(), failed)
      .finally(() => setBusy(false));
  };
  const save = (p: AlarmPhoto) =>
    void alarmPhoto(p)
      .then((url) => savePieces(`mowbite-alarm-${p.name}.jpg`, 'image/jpeg', (put) => put(base64Of(url))))
      .catch(failed);
  const shown = kept?.photos.find((p) => p.name === large);
  return (
    <FoldCard id="alarm-photos" lazy open={linked} title={<h3>{tr('Alarm photos')}</h3>} summary={count === undefined ? null : count ? photosText(count) : tr('none yet')}>
      {count === 0 && <p className={styles.dim}>{tr('No photos yet.')}</p>}
      {!!kept && !!count && (
        <>
          <div className={local.alarms}>
            {kept.alarms.map((a) => (
              <section key={a.alarm}>
                <button type="button" data-flat="row" className={local.alarm} aria-expanded={a.alarm === alarm} onClick={() => (a.alarm === alarm ? setAlarm(null) : void look(a.alarm))}>
                  <b>{nearClock(a.alarm)}</b>
                  <span>{photosText(a.photos)}</span>
                </button>
                {a.alarm === alarm && (
                  <div className={local.open}>
                    {shown && (
                      <figure className={local.large}>
                        <PhotoImage photo={shown} />
                        <figcaption>
                          <span>
                            {cameraOf(shown)}, {clock(shown.t, true)}
                          </span>
                          <button type="button" className={styles.pillButton} onClick={() => save(shown)}>
                            {canShareFiles() ? tr('Save or share') : tr('Download')}
                          </button>
                        </figcaption>
                      </figure>
                    )}
                    <div className={local.grid}>
                      {kept.photos.map((p) => (
                        <button key={p.name} type="button" aria-pressed={p.name === large} onClick={() => setLarge(p.name === large ? null : p.name)}>
                          <PhotoImage photo={p} />
                        </button>
                      ))}
                    </div>
                    <div className={local.row}>
                      {kept.more && (
                        <button type="button" className={styles.pillButton} onClick={older}>
                          {tr('Show older')}
                        </button>
                      )}
                      <button type="button" className={styles.pillButton} disabled={busy} onClick={() => confirm(`${a.alarm}`, () => remove(a.alarm))}>
                        {sure === `${a.alarm}` ? tr('Sure? Delete') : tr('Delete these photos')}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            ))}
          </div>
          <p className={styles.dim}>{tr('The mower deletes them after {n} days.', {n: kept.limit.days})}</p>
        </>
      )}
      <SaidLine said={{error}} styles={styles} />
    </FoldCard>
  );
}
