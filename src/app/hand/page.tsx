'use client';

import DriveView, {driveStyles as ds, useDrive} from '@/components/DriveView';
import {BladeIcon, CloseIcon} from '@/components/icons';
import {HomeOnlyPage} from '@/components/HomeOnly';
import NoConnection from '@/components/NoConnection';
import PressButton from '@/components/PressButton';
import {TitleRow} from '@/components/TopWeather';
import {useBladeOff} from '@/hooks/useBladeOff';
import {useJustReset} from '@/hooks/useEmergencyReset';
import {COMMAND_MS, failureNote, sendCall, useCommandNote, useTapLock} from '@/hooks/useMowerActions';
import type {Point} from '@/hooks/useMowerMap';
import {useMowerPosition} from '@/hooks/useMowerPosition';
import {isLive, useMowerState} from '@/hooks/useMowerState';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSure} from '@/hooks/useSure';
import {fmt, tr, useLang} from '@/lib/i18n';
import {guardLeaving} from '@/lib/leaving';
import {bladeOff, heldBlade, holdBlade, letGoBlade, onHeldChange} from '@/lib/manualHold';
import {bladeLease, MANUAL, MANUAL_MOWING, MANUAL_PAGE, manualBlade} from '@/lib/manualMowing';
import {callCommand, RpcError} from '@/lib/rpc';
import {plainIdle} from '@/lib/status';
import {useRouter} from 'next/navigation';
import {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import RemoteStop from '@/components/RemoteStop';
import styles from './page.module.css';

// metres across the map shows around the mower
const SPAN = 16;
// blade on held back that long after the question before it closed: a tap meant for it doesn't switch the blade on
const AFTER_ASK_MS = 1000;
// the way driven while the page is open: a point each time the mower moved that far, at most that many
const STEP = 0.1;
const POINTS = 10000;
const TRACK = '#ff8a96';

// pages of mowing by hand open now: one that goes and comes again (a reload of the route) doesn't end the mode
let open = 0;

// Mowing by hand on a mower that has it as a mode of its own (MowBite OS on a Tron, lib/manualMowing): driven with the
// stick, the blade switched on with two taps and held from here (lib/manualHold). Asked before anything is sent each
// time the page opens. Switching the blade off hangs on nothing, switching it on on all that's fresh and calm
export default function HandPage() {
  return (
    <HomeOnlyPage title="Hand mowing" styles={styles}>
      <Hand />
    </HomeOnlyPage>
  );
}

function Hand() {
  useLang();
  const link = useMowerState();
  const {state} = link;
  const live = isLive(link);
  const methods = useRpcMethods();
  const offered = !!methods?.has(MANUAL.start);
  const inMode = state?.current_state === MANUAL_MOWING;
  // the blade as the mower reports it, on until it says off; null outside the mode
  const blade = manualBlade(state);
  const router = useRouter();
  const commandNote = useCommandNote();

  // the question comes every time the page opens, nothing is sent before it's answered
  const [agreed, setAgreed] = useState(false);
  // this page started the mode, drove or switched the blade on: leaving it ends the mode then
  const mine = useRef(false);
  const held = useSyncExternalStore(onHeldChange, () => heldBlade() !== null, () => false);
  // the sideways layout: the question before leaving goes into it, turned with it
  const [remoteEl, setRemoteEl] = useState<HTMLDivElement | null>(null);
  const drive = useDrive({
    show: agreed && inMode,
    mode: MANUAL_MOWING,
    onMove: () => (mine.current = true),
    limit: () => {
      const lease = heldBlade();
      return lease && {forward: lease.max_forward, reverse: lease.max_reverse};
    },
  });

  const [startTapped, startTap] = useTapLock();
  const start = () => {
    startTap('start');
    mine.current = true;
    sendCall(MANUAL.start);
  };
  const [settling, setSettling] = useState(false);
  useEffect(() => {
    if (!settling) return;
    const t = setTimeout(() => setSettling(false), AFTER_ASK_MS);
    return () => clearTimeout(t);
  }, [settling]);
  const understood = () => {
    setAgreed(true);
    setSettling(true);
    if (live && state && plainIdle(state) && !state.emergency) start();
  };

  // blade off: never locked. counted with leaving and a switch of mowers, a blade on still on its way then isn't held
  const offs = useRef(0);
  const bladeOffNow = useBladeOff(blade);
  const switchOff = () => {
    offs.current++;
    bladeOffNow.off();
  };

  // blade on: two taps, only with a fresh state in the mode, without an emergency stop, not right after its reset, a
  // blade tap or the question, not while held from here (reported on only once it turns). a lock in between drops the
  // first tap. held once the mower answered with its lease; one that can't be held goes off at once
  const [tapped, tap] = useTapLock();
  const justReset = useJustReset(!!state?.emergency);
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // (why the last one didn't go through, until the blade's next report)
  const [bladeWas, setBladeWas] = useState(blade);
  if (bladeWas !== blade) {
    setBladeWas(blade);
    setRefused(null);
  }
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const canBladeOn =
    agreed && live && inMode && blade === false && !held && !state?.emergency && !justReset && !tapped && !asking && !settling;
  const {sure, confirm} = useSure(canBladeOn);
  const switchOn = () =>
    confirm('blade', () => {
      tap('on');
      mine.current = true;
      setRefused(null);
      setAsking(true);
      const offsBefore = offs.current;
      const drop = () => void bladeOff().catch(() => {});
      callCommand(MANUAL.bladeOn, {client: 'app'}, COMMAND_MS, (late) => late instanceof RpcError || drop())
        .then(
          (answer) => {
            const lease = bladeLease(answer);
            if (!lease) {
              drop();
              if (here.current) setRefused(tr("The mower's answer to blade on can't be held, the blade is turned off again."));
            } else if (!here.current || offs.current !== offsBefore) drop();
            else holdBlade(lease);
          },
          (e) => {
            // (no answer in time: it may have come on all the same)
            if (e instanceof RpcError && e.code === 'timeout') drop();
            if (here.current) setRefused(failureNote(e).text);
          },
        )
        .finally(() => here.current && setAsking(false));
    });

  // the way driven while the page is open, kept only here
  const position = useMowerPosition() ?? state?.pose;
  const [track, setTrack] = useState<Point[]>([]);
  const end = track[track.length - 1];
  if (agreed && inMode && position && (!end || Math.hypot(position.x - end.x, position.y - end.y) >= STEP))
    setTrack([...track.slice(track.length >= POINTS ? 1 : 0), {x: position.x, y: position.y}]);
  const overlay = useMemo(() => (track.length > 1 ? [{points: track, color: TRACK, closed: false}] : []), [track]);

  // a switch of mowers or a reload while the blade is held from here: the mower stops, the blade goes off first
  const halt = useRef(() => {});
  useEffect(() => {
    halt.current = () => {
      offs.current++;
      drive.stop();
      letGoBlade();
    };
  });
  useEffect(() => {
    if (!held) return;
    guardLeaving('hand', {text: () => tr('When you switch mowers, the blade goes off first and the mower stops.'), before: () => halt.current()});
    return () => guardLeaving('hand', null);
  }, [held]);

  // leaving: a link, a tab or the cross ask while the blade turns, then switch it off and end the mode. without the
  // blade the mode ends where it was this page's. the way back can't ask: the blade goes off, the mode ends the same way
  const [leaving, setLeaving] = useState<string | null>(null);
  // (the blade off by itself meanwhile: nothing left to ask, the page stays)
  if (leaving !== null && !blade) setLeaving(null);
  const away = useRef({inMode, ended: false});
  useEffect(() => {
    away.current.inMode = inMode;
    if (inMode) away.current.ended = false;
  }, [inMode]);
  // to: where to go after it, '' stays here. mode: end the mode in any case (asked or the cross)
  const finish = (to: string, mode: boolean) => {
    offs.current++;
    setLeaving(null);
    drive.stop();
    if (mode) bladeOff().catch(() => {});
    else letGoBlade();
    if (inMode && (mode || mine.current)) {
      away.current.ended = true;
      mine.current = false;
      sendCall(MANUAL.stop);
    }
    if (to) router.push(to);
  };
  const leave = (to: string) => (blade ? setLeaving(to) : finish(to, !to));
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  });
  const inside = agreed && inMode;
  useEffect(() => {
    if (!inside) return;
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!(a instanceof HTMLAnchorElement) || a.target === '_blank' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const url = new URL(a.href);
      if (url.origin !== location.origin || url.pathname.replace(/\/$/, '') === MANUAL_PAGE) return;
      // before the link's own click: it goes nowhere until it's answered
      e.preventDefault();
      e.stopPropagation();
      leaveRef.current(url.pathname + url.search + url.hash);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [inside]);
  useEffect(() => {
    open++;
    const was = away.current;
    return () => {
      open--;
      letGoBlade();
      if (!was.inMode || was.ended || !mine.current) return;
      setTimeout(() => open || sendCall(MANUAL.stop), 300);
    };
  }, []);
  // the question before it starts goes to the overview without anything sent, the one before leaving stays
  const asked = offered && !agreed;
  useEffect(() => {
    if (!asked && leaving === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (leaving !== null) setLeaving(null);
      else router.push('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asked, leaving, router]);

  const warning = [
    tr('The blade turns, also while the mower stands still.'),
    tr("It goes off when you turn it off, leave this page or the app, or don't drive for a while."),
    tr('If the connection drops, it goes off by itself after a few seconds.'),
    tr('If it keeps turning anyway: press STOP on the mower (emergency stop).'),
    tr('Keep the mower in sight yourself. The camera picture is only a help.'),
    tr('Nothing keeps it inside the map: mind gravel, beds and edges.'),
    tr('Never reach for the blade while the mower has power, not even with the emergency stop on.'),
  ];
  // with the blade held from here how fast it may go back, for a moment once it's on
  const lease = held ? heldBlade() : null;
  const say = lease
    ? tr('With the blade on, at most {back} m/s backward.', {back: fmt(lease.max_reverse, 2)})
    : blade
      ? ''
      : tr('Drive with the joystick. Blade on takes two taps.');
  const bladeNote = blade ? {info: warning.join(' '), stop: null} : undefined;
  const why = refused ?? bladeOffNow.why ?? commandNote?.text;
  const onButton = (
    <button key="on" className={sure === 'blade' ? ds.danger : undefined} disabled={!canBladeOn} onClick={switchOn}>
      <BladeIcon size={18} />
      {tr(sure === 'blade' ? 'Sure? Blade on' : 'Blade on')}
    </button>
  );
  // filled in the stop button's red while the blade turns (or may), plain while it's off: never locked
  const offButton = (
    <PressButton key="off" className={blade ? ds.urgent : undefined} aria-busy={bladeOffNow.waits || undefined} onPress={switchOff} now>
      <BladeIcon size={18} />
      {tr('Blade off')}
    </PressButton>
  );

  return (
    <div className={styles.page}>
      <main className={styles.main}>
        <TitleRow back className={inside ? styles.hideOnPhone : undefined} still={inside}>
          <h1>{tr('Hand mowing')}</h1>
        </TitleRow>

        {methods === undefined ? (
          <NoConnection />
        ) : !offered ? (
          <section className={styles.card}>
            <p>{tr("This mower doesn't offer mowing by hand as a mode of its own.")}</p>
          </section>
        ) : inside ? (
          <DriveView
            drive={drive}
            camera="watched"
            tone={blade ? 'hand' : state?.emergency ? 'stop' : undefined}
            stopButton
            say={say}
            step={lease ? 'lease' : blade ? 'blade' : 'drive'}
            status={tr(blade ? 'Blade running' : state?.emergency ? 'Emergency stop' : 'Hand mowing')}
            span={SPAN}
            overlay={overlay}
            warn={why}
            close={{label: tr('End mowing by hand'), onClick: () => leave('')}}
            remoteRef={setRemoteEl}
            blade={bladeNote}
            bottom={
              <div className={ds.remoteButtons}>
                {onButton}
                {offButton}
              </div>
            }
          >
            {why && <p className={ds.warn}>{why}</p>}
            <div className={styles.blade}>
              {onButton}
              {offButton}
            </div>
            <div className={styles.buttons}>
              <PressButton onPress={() => leave('')}>
                <CloseIcon size={18} />
                {tr('End mowing by hand')}
              </PressButton>
            </div>
          </DriveView>
        ) : (
          <section className={styles.card}>
            <p className={styles.dim}>{tr('Drive the mower with the joystick and turn the blade on and off yourself. Nothing is recorded.')}</p>
            <button
              data-primary
              disabled={!agreed || !live || !state || !plainIdle(state) || !!state.emergency || !!startTapped}
              onClick={start}
            >
              <BladeIcon size={18} />
              {tr('Mow by hand')}
            </button>
            {state && !inMode && !plainIdle(state) && <p className={styles.dim}>{tr('Only possible while the mower is idle.')}</p>}
            {commandNote && <p className={styles.warn}>{commandNote.text}</p>}
          </section>
        )}
      </main>

      {asked &&
        createPortal(
          <div className={styles.backdrop}>
            <section className={[styles.card, styles.dialog, styles.ask].join(' ')} role="alertdialog" aria-modal="true" aria-label={tr('Before mowing by hand')}>
              <div>
                <h2>{tr('Before mowing by hand')}</h2>
                {blade && <p className={styles.runs}>{tr('The blade is running.')}</p>}
                {warning.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
              <div className={styles.buttons}>
                {blade && (
                  <button className={styles.off} onClick={switchOff}>
                    <BladeIcon size={18} />
                    {tr('Blade off')}
                  </button>
                )}
                <button data-primary={!blade || undefined} onClick={understood}>
                  {tr('Understood')}
                </button>
                <button className={styles.plain} onClick={() => router.push('/')}>
                  {tr('Cancel')}
                </button>
              </div>
            </section>
            <RemoteStop />
          </div>,
          document.body,
        )}

      {leaving !== null &&
        createPortal(
          <div className={styles.backdrop} onClick={() => setLeaving(null)}>
            <section
              className={[styles.card, styles.dialog].join(' ')}
              role="alertdialog"
              aria-modal="true"
              aria-label={tr('End mowing by hand?')}
              onClick={(e) => e.stopPropagation()}
            >
              <h2>{tr('End mowing by hand?')}</h2>
              <p>{tr('The blade is running. It goes off and mowing by hand ends.')}</p>
              <div className={styles.buttons}>
                <button className={styles.danger} onClick={() => finish(leaving, true)}>
                  {tr('Blade off and end')}
                </button>
                <button onClick={() => setLeaving(null)}>{tr('Stay')}</button>
              </div>
            </section>
            {/* over the remote control the stop it covers, at its place */}
            {remoteEl ? <RemoteStop sideways /> : <RemoteStop />}
          </div>,
          remoteEl ?? document.body,
        )}
    </div>
  );
}
