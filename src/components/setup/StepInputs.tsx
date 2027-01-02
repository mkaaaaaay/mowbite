'use client';

import {dec, tr} from '@/lib/i18n';
import {nameOf, words, type SetupInput, type Words} from '@/lib/setup';
import {useState} from 'react';
import styles from './StepInputs.module.css';

// What a step takes with setup.answer besides the questions it asks while it runs: a choice or a number, all in one
// answer. said: the step's own words above them, under the heading with that id, which an input doesn't say again. saved:
// the mower has them, the button is only there for another answer then. onGiven: what's picked or typed so far, onField: the number typed in
export function StepInputs(props: {
  inputs: SetupInput[];
  said?: Words;
  heading?: string;
  lang: string;
  busy: boolean;
  saved?: boolean;
  onAnswer: (values: Record<string, unknown>) => void;
  onGiven?: (values: Record<string, unknown>) => void;
  onField?: (name: string | null) => void;
}) {
  const {inputs, said, lang, busy, onAnswer} = props;
  const [given, setGiven] = useState<Record<string, unknown>>({});
  const give = (name: string, value: unknown) => {
    setGiven({...given, [name]: value});
    props.onGiven?.({...given, [name]: value});
  };
  if (!inputs.length) return null;
  const valueOf = (i: SetupInput) => (i.name in given ? given[i.name] : i.value);
  const ready = inputs.every((i) => valueOf(i) !== null && valueOf(i) !== undefined && valueOf(i) !== '');
  const answers = !props.saved || inputs.some((i) => valueOf(i) !== i.value);
  return (
    <form
      className={styles.inputs}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && answers) onAnswer(Object.fromEntries(inputs.map((i) => [i.name, valueOf(i)])));
      }}
    >
      {inputs.map((i) => {
        const w = words(i.texts, lang);
        const named = !!w.name && w.name === said?.name;
        return (
          <fieldset key={i.name} className={styles.input} aria-labelledby={named ? props.heading : undefined}>
            {!named && <legend>{w.name || i.name}</legend>}
            {w.help && w.help !== said?.help && <p className={styles.help}>{w.help}</p>}
            {i.type === 'choice' ? (
              (i.values ?? []).map((v) => {
                const help = words(v.texts, lang).help;
                return (
                  <label key={v.id} className={styles.choice}>
                    <input type="radio" name={i.name} value={v.id} checked={valueOf(i) === v.id} onChange={() => give(i.name, v.id)} />
                    <span className={styles.text}>
                      <b>{nameOf(v, lang)}</b>
                      {help && <span>{help}</span>}
                    </span>
                  </label>
                );
              })
            ) : (
              <label className={styles.number}>
                <input
                  type="number"
                  inputMode="decimal"
                  min={i.min}
                  max={i.max}
                  step="any"
                  value={typeof valueOf(i) === 'number' || typeof valueOf(i) === 'string' ? String(valueOf(i)) : ''}
                  onFocus={() => props.onField?.(i.name)}
                  onBlur={() => props.onField?.(null)}
                  onChange={(e) => give(i.name, e.target.value === '' ? '' : Number(e.target.value))}
                />
                <span>{[i.unit, i.min !== undefined && i.max !== undefined ? tr('{min} to {max}', {min: dec(i.min), max: dec(i.max)}) : ''].filter(Boolean).join(', ')}</span>
              </label>
            )}
          </fieldset>
        );
      })}
      {answers && (
        <button type="submit" className={styles.answer} data-primary disabled={busy || !ready}>
          {tr('Save')}
        </button>
      )}
    </form>
  );
}
