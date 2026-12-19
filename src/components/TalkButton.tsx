'use client';

import {useTalk, useTalkOffer} from '@/hooks/useTalk';
import {mmss} from '@/lib/auth/ui';
import {tr, useLang} from '@/lib/i18n';
import {askMicrophone, explained, markExplained, press, release, wording} from '@/lib/talk';
import Link from 'next/link';
import {useEffect, useState} from 'react';
import {LockIcon, MicIcon} from './icons';
import styles from './TalkButton.module.css';

const RING = 2 * Math.PI * 27;

// talking through the mower: a round button over the live picture, held to talk. the first press says why the app asks
// for the microphone before Android does. lifted: the cameras' switch is at the bottom, the button goes above it
export default function TalkButton({lifted}: {lifted?: boolean}) {
  useLang();
  const offer = useTalkOffer();
  const talk = useTalk();
  const [asking, setAsking] = useState(false);
  const now = useNow(talk.phase === 'talking');
  // (let go when the page goes away or this view does, the microphone is never left open)
  useEffect(() => {
    const away = () => document.visibilityState === 'hidden' && release();
    document.addEventListener('visibilitychange', away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      release();
    };
  }, []);
  // (held, the button stays while the offer is asked again after a reconnect, so letting go still reaches it)
  const held = talk.phase !== 'idle';
  if (offer === 'none' && !held) return null;
  const place = [styles.talk, lifted ? styles.lifted : ''].join(' ');
  if (offer === 'login' && !held) return <Locked place={place} />;
  const elapsed = Math.max(0, now - talk.since) / 1000;
  const left = talk.phase === 'talking' ? Math.max(0, talk.seconds - elapsed) : talk.seconds;
  const status = talk.phase === 'connecting' ? tr('Connecting …') : talk.phase === 'talking' ? tr("You're talking · {time}", {time: mmss(Math.floor(elapsed))}) : talk.notice;
  const down = () => {
    if (explained()) press();
    else setAsking(true);
  };
  const label = tr('Hold to talk');
  if (asking)
    return (
      <div className={styles.layer}>
        <div className={styles.explain} role="group" aria-label={label}>
          <span>{tr("MowBite needs the microphone so you can talk through the mower's speaker. The sound goes live to the mower only and isn't saved.")}</span>
          <span>{tr('Everyone near the mower hears you. Let go to stop.')}</span>
          <button
            onClick={() => {
              markExplained();
              setAsking(false);
              void askMicrophone();
            }}
          >
            {tr('Continue')}
          </button>
        </div>
      </div>
    );
  return (
    <div className={place}>
      {status && (
        <span className={styles.status} role="status">
          {status}
        </span>
      )}
      <button
        className={[styles.button, held ? styles.on : ''].join(' ')}
        aria-label={label}
        title={label}
        aria-pressed={held}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          down();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            down();
          }
        }}
        onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && release()}
        onBlur={release}
      >
        {talk.phase === 'talking' && (
          <svg className={styles.ring} viewBox="0 0 60 60" aria-hidden="true">
            <circle cx="30" cy="30" r="27" strokeDasharray={RING} strokeDashoffset={RING * (1 - left / Math.max(1, talk.seconds))} />
          </svg>
        )}
        <MicIcon size={26} />
      </button>
    </div>
  );
}

// the login is off: the button dimmed with a lock, a tap says why for a while, the sentence leads to the login
const SAID_MS = 4000;
function Locked({place}: {place: string}) {
  const [said, setSaid] = useState(false);
  useEffect(() => {
    if (!said) return;
    const t = setTimeout(() => setSaid(false), SAID_MS);
    return () => clearTimeout(t);
  }, [said]);
  const text = wording('TALK_REFUSED', 'LOGIN_OPEN');
  return (
    <div className={place}>
      {said && (
        <Link className={styles.hint} href="/settings#login">
          {text}
        </Link>
      )}
      <button className={[styles.button, styles.locked].join(' ')} aria-label={text} title={text} onClick={() => setSaid(true)}>
        <MicIcon size={26} />
        <i className={styles.lock}>
          <LockIcon open={false} size={12} />
        </i>
      </button>
    </div>
  );
}

// the clock in ms, ticking while on
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [on]);
  return now;
}
