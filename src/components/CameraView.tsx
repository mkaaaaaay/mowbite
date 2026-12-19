'use client';

import {CameraIcon, DetectIcon, FitIcon, ShrinkIcon} from '@/components/icons';
import {chooseCamera, showBoxes, useCameras} from '@/hooks/useCameras';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useTalking} from '@/hooks/useTalk';
import {useSure} from '@/hooks/useSure';
import {
  afterClosed,
  blockedHere,
  BUSY_RETRY_MS,
  cameraLabel,
  cameraParts,
  cameraReason,
  closed,
  fallbackProtocol,
  giveBack,
  leave,
  openStream,
  pickProtocol,
  pictureRatio,
  playMjpeg,
  playWhep,
  SETTLE_MS,
  streamFailure,
  streamUrl,
  unlockCamera,
  type Camera,
} from '@/lib/camera';
import {useOverHotspot} from '@/lib/hostOs';
import {tr, useLang} from '@/lib/i18n';
import {useOsApi} from '@/lib/mowerOs';
import {brokerHost} from '@/lib/mqttClient';
import {CAMERA_DETECTIONS_API, CAMERA_LOCKED, CAMERA_REPLACES_API, RPC} from '@/lib/openmower';
import {isApp} from '@/lib/native';
import {hideWhole, showWhole} from '@/lib/wholeScreen';
import {RpcError} from '@/lib/rpc';
import {answerError, rpcErrorText} from '@/lib/rpcText';
import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import RemoteStop from './RemoteStop';
import TalkButton, {TalkNote} from './TalkButton';
import styles from './CameraView.module.css';

// the picture of one of the mower's cameras, streamed only while it's shown and the page is in front; one without a
// picture says why and connects once the mower says it can again. on the picture its name, the other cameras, the whole
// screen and (onHide) taking it off the page: a tap on the picture puts them away and brings them back.
// plain: the picture alone. fill: as big as the place it's put in, else as wide as it and as high as the cameras need.
// onPicture: told each new picture with its time (lib/camera), for a page that says when it stood still
export default function CameraView({plain, fill, onHide, onPicture}: {plain?: boolean; fill?: boolean; onHide?: () => void; onPicture?: (at: number) => void}) {
  useLang();
  const {on, list, failed, camera, changes, boxes} = useCameras();
  const api = useOsApi();
  // the boxes asked for only where the camera has them and the mower takes the switch, else as the mower sends them
  const detections = camera?.detections && api >= CAMERA_DETECTIONS_API ? boxes : undefined;
  const shown = usePageShown();
  const overHotspot = useOverHotspot();
  const [live, setLive] = useState(false);
  const [hidden, setHidden] = useState(false);
  // (the buttons stay while talking, so the tap that stops it is always there)
  const talking = useTalking();
  const bare = hidden && !talking;
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useWholeScreen(box);
  if (!on) return null;
  const playing = !!camera?.available && shown && !overHotspot;
  const whole = fill || full;
  const wholeText = tr(full ? 'Leave full screen' : 'Full screen');
  return (
    <div
      ref={box}
      className={[styles.camera, plain ? styles.plain : '', whole ? styles.fill : '', full ? styles.full : '', bare ? styles.bare : ''].join(' ')}
      data-camera
      data-no-swipe={full || undefined}
    >
      <div className={styles.picture} style={whole ? undefined : {aspectRatio: pictureRatio(list ?? [])}}>
        {overHotspot ? (
          <Note title={tr('No picture')} text={tr("The live view isn't available on the mower's Wi-Fi yet. Switch to your home Wi-Fi to see it.")} />
        ) : !list ? (
          failed ? (
            <Note title={tr('No picture')} text={failed} />
          ) : (
            <Note busy text={tr('Loading the cameras…')} />
          )
        ) : !camera ? (
          <Note text={tr('The mower reports no camera.')} />
        ) : !camera.available ? (
          <Note title={tr('No picture')} text={cameraReason(camera.reason)} detail={camera.detail}>
            {camera.reason === CAMERA_LOCKED && <Unlock id={camera.id} />}
          </Note>
        ) : (
          shown && (
            <Player
              key={`${camera.id} ${changes[camera.id] ?? 0} ${detections}`}
              camera={camera}
              detections={detections}
              replaces={api >= CAMERA_REPLACES_API}
              onLive={setLive}
              onPicture={onPicture}
            />
          )
        )}
        {!plain && (
          <>
            <button className={styles.tap} aria-label={tr(bare ? 'Show the buttons' : 'Hide the buttons')} onClick={() => setHidden(!bare)} />
            <div className={styles.over}>
              {camera && list && (
                <span className={[styles.badge, playing && live ? styles.live : ''].join(' ')}>
                  <i />
                  {cameraLabel(camera, list)}
                </span>
              )}
              <span className={styles.corner}>
                {detections !== undefined && (
                  <button
                    aria-label={tr('AI view')}
                    aria-pressed={detections}
                    title={tr(detections ? 'AI view on: boxes around what the mower recognizes' : 'AI view off: the plain picture')}
                    onClick={() => showBoxes(!detections)}
                  >
                    <DetectIcon size={18} off={!detections} />
                  </button>
                )}
                {camera?.available && <TalkButton />}
                {onHide && !full && (
                  <button aria-label={tr('Hide the camera picture')} title={tr('Hide the camera picture')} onClick={onHide}>
                    <CameraIcon size={18} off />
                  </button>
                )}
                <button aria-label={wholeText} title={wholeText} onClick={() => setFull(!full)}>
                  {full ? <ShrinkIcon size={18} /> : <FitIcon size={18} />}
                </button>
              </span>
              {camera?.available && <TalkNote />}
              {list && list.length > 1 && (
                <div className={styles.switcher} role="group" aria-label={tr('Camera')}>
                  {cameraParts(list).map((p) => (
                    <button
                      key={p.key}
                      className={p.key === camera?.id ? styles.on : undefined}
                      aria-pressed={p.key === camera?.id}
                      aria-label={p.name}
                      onClick={() => chooseCamera(p.key)}
                    >
                      {p.text}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {full && <RemoteStop />}
    </div>
  );
}

// a camera locked after a crash while it ran, unlocked with two taps where the mower offers it
function Unlock({id}: {id: string}) {
  const offered = !!useRpcMethods()?.has(RPC.cameraUnlock);
  const {sure, confirm} = useSure();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!offered) return null;
  const unlock = () => {
    setBusy(true);
    setError(null);
    unlockCamera(id)
      .catch((e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <span>{tr("Unlock it only once it's clear the crash didn't come from the camera.")}</span>
      <button disabled={busy} onClick={() => confirm('unlock', unlock)} data-camera-unlock="">
        {sure === 'unlock' ? tr('Really unlock the camera?') : tr('Unlock the camera')}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}

// in the picture's middle: what it waits for, or why there's none
function Note({busy, title, text, detail, children}: {busy?: boolean; title?: string; text: string; detail?: string; children?: React.ReactNode}) {
  return (
    <div className={styles.note}>
      {busy && <i className={styles.busy} />}
      {title && <strong>{title}</strong>}
      <span>{text}</span>
      {detail && <small>{detail}</small>}
      {children}
    </div>
  );
}

type Shown = {phase: 'connecting' | 'playing' | 'ended'} | {phase: 'failed'; text: string; detail?: string};

// one connection to a camera, closed when it goes (another camera, the page left or put away). each try asks the
// mower for a stream anew, its address is good for one connection
function Player({
  camera,
  detections,
  replaces,
  onLive,
  onPicture,
}: {
  camera: Camera;
  detections?: boolean;
  replaces: boolean;
  onLive: (live: boolean) => void;
  onPicture?: (at: number) => void;
}) {
  const [shown, setShown] = useState<Shown>({phase: 'connecting'});
  // each picture's time only where it's asked for: a webrtc stream counts its frames for it
  const picture = useRef(onPicture);
  useEffect(() => {
    picture.current = onPicture;
  });
  const watched = !!onPicture;
  useEffect(() => onLive(shown.phase === 'playing'), [shown.phase, onLive]);
  const [tries, setTries] = useState(0);
  // whether a CAMERA_BUSY was tried again already, quietly
  const busyTried = useRef(false);
  const video = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // mjpeg once webrtc was turned down, until tried again
  const [fallback, setFallback] = useState<string | null>(null);
  const protocol = fallback ?? pickProtocol(camera.protocols);
  // the mower answers with the one asked for
  const mjpeg = protocol === 'mjpeg';
  const other = fallbackProtocol(protocol, camera.protocols);

  useEffect(() => {
    if (!protocol) return;
    let alive = true;
    let close: (() => Promise<void>) | null = null;
    // the mower's url of the stream, its place freed by the next one
    let url: string | null = null;
    const shut = () => {
      if (close) closed(close);
      if (url) leave(url);
      close = url = null;
    };
    // (some browsers tell it with every frame)
    const playing = () => alive && setShown((s) => (s.phase === 'playing' ? s : {phase: 'playing'}));
    const told = watched ? (at: number) => void (alive && picture.current?.(at)) : undefined;
    // (its place on the mower is given back right away, a picture still on its way doesn't count any more)
    const ended = () => {
      if (!alive) return;
      alive = false;
      shut();
      setShown({phase: 'ended'});
    };
    const failed = (text: string, detail?: string) => void (alive && setShown({phase: 'failed', text, detail}));
    (async () => {
      await new Promise((settled) => setTimeout(settled, SETTLE_MS));
      // (the last one closed first, else switching could hold both places for a moment)
      if (alive) await afterClosed();
      if (!alive) return;
      const s = await openStream(camera.id, protocol, detections, replaces);
      const at = streamUrl(s.url, brokerHost());
      if (!alive) {
        // (the view went meanwhile: its place given back)
        leave(s.url);
        if (!blockedHere(at)) closed(() => giveBack(s, at));
        return;
      }
      url = s.url;
      if (blockedHere(at))
        return failed(tr("This page is open over https, the browser doesn't load the camera's picture over plain http. Open MowBite over http or use the app."));
      if (s.protocol === 'webrtc') {
        const v = video.current!;
        v.onplaying = playing;
        close = await playWhep(at, v, ended, told);
      } else if (s.protocol === 'mjpeg') {
        const img = new Image();
        img.alt = '';
        const stop = await playMjpeg(
          at,
          img,
          (t) => {
            playing();
            told?.(t);
          },
          ended,
        );
        // (one given up while it connected never gets onto the page)
        if (alive) box.current?.appendChild(img);
        close = async () => {
          await stop();
          img.remove();
        };
      } else return failed(unknownProtocol(s.protocol));
      if (!alive) shut();
    })().catch((e) => {
      if (e instanceof RpcError && e.data?.event === 'CAMERA_REFUSED' && other) {
        if (alive) setFallback(other);
      } else if (e instanceof RpcError && e.data?.event === 'CAMERA_REFUSED' && e.data.reason === 'CAMERA_BUSY' && !busyTried.current) {
        busyTried.current = true;
        setTimeout(() => alive && setTries((t) => t + 1), BUSY_RETRY_MS);
      } else if (e instanceof RpcError && e.data?.event === 'CAMERA_REFUSED')
        failed(cameraReason(e.data.reason as string | undefined, e.data.message as string | undefined));
      else if (e instanceof RpcError) failed(rpcErrorText(e));
      else {
        const {text, detail} = streamFailure(e);
        failed(text, detail);
      }
    });
    return () => {
      alive = false;
      shut();
    };
  }, [camera.id, other, protocol, tries, detections, replaces, watched]);

  if (!protocol) return <Note text={unknownProtocol(camera.protocols.join(', '))} />;
  const again = (
    <button
      onClick={() => {
        setShown({phase: 'connecting'});
        setFallback(null);
        busyTried.current = false;
        setTries(tries + 1);
      }}
    >
      {tr('Try again')}
    </button>
  );
  return (
    <>
      {/* (hidden until its picture plays: an empty one shows the browser's own play button on iPhones) */}
      <video ref={video} className={mjpeg ? styles.gone : shown.phase === 'playing' ? undefined : styles.waiting} autoPlay muted playsInline />
      <div ref={box} className={styles.mjpeg} />
      {shown.phase === 'connecting' && <Note busy text={tr('Connecting to the camera…')} />}
      {shown.phase === 'ended' && (
        <Note title={tr('The picture cut out')} text={tr('The connection to the camera was lost.')}>
          {again}
        </Note>
      )}
      {shown.phase === 'failed' && (
        <Note title={tr('No picture')} text={shown.text} detail={shown.detail}>
          {again}
        </Note>
      )}
    </>
  );
}

const unknownProtocol = (protocols: string) => tr("This camera sends {protocols}, MowBite can't show that yet.", {protocols});

// the page in front: a phone put away or another tab stops the picture
const onVisibility = (l: () => void) => {
  document.addEventListener('visibilitychange', l);
  return () => document.removeEventListener('visibilitychange', l);
};
const usePageShown = () =>
  useSyncExternalStore(
    onVisibility,
    () => !document.hidden,
    () => false,
  );

// over the whole screen and back: the browser's own full screen where it has one, else laid over the page (the app,
// iPhones). Escape and the browser's own way out end it too
function useWholeScreen(box: React.RefObject<HTMLDivElement | null>) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const shown = box.current;
    showWhole(shown);
    const left = () => void (document.fullscreenElement || setFull(false));
    const key = (e: KeyboardEvent) => void (e.key === 'Escape' && setFull(false));
    document.addEventListener('fullscreenchange', left);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      window.removeEventListener('keydown', key);
      hideWhole(shown);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, [full, box]);
  const set = (on: boolean) => {
    setFull(on);
    // (asked for in the tap itself, browsers take it only from there)
    if (on && !isApp()) void box.current?.requestFullscreen?.().catch(() => {});
  };
  return [full, set] as const;
}
