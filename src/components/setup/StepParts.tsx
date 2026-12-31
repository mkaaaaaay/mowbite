import {nameOf, words, type SetupPart} from '@/lib/setup';
import {StateMark, stateWord} from './StateMark';
import styles from './StepParts.module.css';

// the parts of a step, each with its own tick; the one to do now is waiting, with what to do in words
// (now: instead of its own help). said: the help of the step above them, which a part doesn't say again
export function StepParts({parts, now, said = '', lang}: {parts: SetupPart[]; now?: string; said?: string; lang: string}) {
  if (!parts.length) return null;
  return (
    <ol className={styles.parts}>
      {parts.map((p) => {
        const word = stateWord(p.state);
        const own = words(p.texts, lang).help;
        const help = p.state === 'waiting' ? now || (said.includes(own) ? '' : own) : '';
        return (
          <li key={p.id} data-state={p.state} className={styles.part}>
            <StateMark state={p.state} />
            <span className={styles.text}>
              <b>{nameOf(p, lang)}</b>
              {word && <span>{word}</span>}
              {help && <span className={styles.help}>{help}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
