'use client';

import {nameOf, words, type SetupPart} from '@/lib/setup';
import {useEffect, useRef} from 'react';
import {StateMark, stateWord} from './StateMark';
import styles from './StepParts.module.css';

// the parts of a step, each with its own tick; the one to do now is waiting, with what to do in words
// (now: instead of its own help). said: the help of the step above them, which a part doesn't say again. follow: the one to
// do now comes into view as a whole, those done take one line. staged: the 3D stage is over the step. asks: a question is over
// them, they stay where they are
export function StepParts(props: {parts: SetupPart[]; now?: string; said?: string; follow?: boolean; staged?: boolean; asks?: boolean; lang: string}) {
  const {parts, now, said = '', follow = false, staged = false, asks = false, lang} = props;
  const waiting = useRef<HTMLLIElement>(null);
  const id = parts.find((p) => p.state === 'waiting')?.id;
  const first = !!id && id === parts[0].id;
  useEffect(() => {
    const part = waiting.current;
    if (!follow || asks || !part) return;
    // (the first one with the picture over it, its start may be far down)
    if (first && staged) window.scrollTo({top: 0, behavior: 'smooth'});
    else if (first) part.closest('section')?.scrollIntoView({block: 'start', behavior: 'smooth'});
    else part.scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }, [follow, id, now, first, staged, asks]);
  if (!parts.length) return null;
  return (
    <ol className={styles.parts} data-short={follow || undefined}>
      {parts.map((p) => {
        const word = stateWord(p.state);
        const own = words(p.texts, lang).help;
        const help = p.state === 'waiting' ? now || (said.includes(own) ? '' : own) : '';
        return (
          <li key={p.id} ref={p.id === id ? waiting : undefined} data-state={p.state} className={styles.part}>
            <StateMark state={p.state} />
            <span className={styles.text}>
              <b>{nameOf(p, lang)}</b>
              {word && <span className={styles.word}>{word}</span>}
              {help && <span className={styles.help}>{help}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
