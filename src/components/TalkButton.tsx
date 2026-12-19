'use client';

import {useTalk, useTalkOffer} from '@/hooks/useTalk';
import {mmss} from '@/lib/auth/ui';
import {tr, useLang} from '@/lib/i18n';
import {askMicrophone, explained, markExplained, press, release, showHint, wording} from '@/lib/talk';
import Link from 'next/link';
import {useEffect, useState, type CSSProperties} from 'react';
import {LockIcon, MicIcon} from './icons';
import styles from './TalkButton.module.css';

const RING = 2 * Math.PI * 27;

// talking through the mower: a round button among those at the top right of the live view, tapped to start and tapped
// again to stop. the first tap says why the app asks for the microphone before Android does
export default function TalkButton() {
  useLang();
  const offer = useTalkOffer();
  const talk = useTalk();
  // (stopped when the page goes away or this view does, the microphone is never left open)
  useEffect(() => {
    const away = () => document.visibilityState === 'hidden' && release();
    document.addEventListener('visibilitychange', away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      release();
      showHint(null);
    };
  }, []);
  // (on, the button stays while the offer is asked again after a reconnect, so a tap still stops it)
  const on = talk.phase !== 'idle';
  if (offer === 'none' && !on) return null;
  if (offer === 'login' && !on) {
    const text = wording('TALK_REFUSED', 'LOGIN_OPEN');
    return (
      <button className={[styles.button, styles.locked].join(' ')} aria-label={text} title={text} onClick={() => showHint('lock')}>
        <MicIcon size={18} />
        <i className={styles.lock}>
          <LockIcon open={false} size={9} />
        </i>
      </button>
    );
  }
  const label = on ? tr('Tap to stop') : tr('Tap to talk');
  return (
    <button
      className={[styles.button, on ? styles.on : ''].join(' ')}
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={() => {
        if (on) release();
        else if (explained()) press();
        else showHint('ask');
      }}
    >
      {talk.phase === 'talking' && (
        <svg className={styles.ring} viewBox="0 0 60 60" aria-hidden="true">
          <circle cx="30" cy="30" r="27" strokeDasharray={RING} style={{'--ring': RING, animationDuration: `${talk.seconds}s`} as CSSProperties} />
        </svg>
      )}
      <MicIcon size={18} />
    </button>
  );
}

// under the buttons at the top right: how the talk goes, why the button is locked, or the explanation before the first
// talk over the picture
export function TalkNote() {
  useLang();
  const talk = useTalk();
  const now = useNow(talk.phase === 'talking');
  if (talk.hint === 'ask')
    return (
      <div className={styles.layer}>
        <div className={styles.explain} role="group" aria-label={tr('Tap to talk')}>
          <span>{tr("MowBite needs the microphone so you can talk through the mower's speaker. The sound goes live to the mower only and isn't saved.")}</span>
          <span>{tr('Everyone near the mower can hear you. Tap again to stop.')}</span>
          <button
            onClick={() => {
              markExplained();
              showHint(null);
              void askMicrophone();
            }}
          >
            {tr('Continue')}
          </button>
        </div>
      </div>
    );
  if (talk.hint === 'lock')
    return (
      <div className={styles.note}>
        <Link className={styles.hint} href="/settings#login">
          {wording('TALK_REFUSED', 'LOGIN_OPEN')}
        </Link>
      </div>
    );
  const elapsed = Math.max(0, now - talk.since) / 1000;
  const status =
    talk.phase === 'connecting' ? tr('Connecting …') : talk.phase === 'talking' ? tr("You're talking · {time}", {time: mmss(Math.floor(elapsed))}) : talk.notice;
  if (!status) return null;
  return (
    <div className={styles.note}>
      <span className={styles.status} role="status">
        {status}
      </span>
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
