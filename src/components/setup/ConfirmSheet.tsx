'use client';

import {fmt, tr} from '@/lib/i18n';
import {dayText} from '@/lib/dates';
import {reasonSentence} from '@/lib/events';
import {held, isRelease, isSummary, moves, nameOf, releasesBlade, summaryPreview, words, type SetupStep, type SetupValue} from '@/lib/setup';
import {useState} from 'react';
import {Sheet} from './Sheet';
import styles from './Sheet.module.css';
import {StepSymbol} from './StepSymbol';
import {StepValues} from './StepValues';

// the release of the firmware measurement: whether it writes (the last run needed for firmware the driver doesn't
// know), whether the firmware is known already (forced, nothing to write), the firmware seen and the runs needed in a row
export type Release = {writes: boolean; known: boolean; firmware: string; needed: number};

// what moves in a step, as its start button says it; a blade still locked is released first
function startLabel(step: SetupStep, release?: Release): string {
  const {motion} = step;
  if (isRelease(step)) return release?.writes ? tr('Release the firmware') : release?.known ? tr('Finish the check') : tr('Finish the run');
  if (motion?.blade) return releasesBlade(step) ? tr('Release the blade') : tr('Let the blade turn');
  if (motion?.wheels) return motion.raised ? tr('Let the wheels turn') : tr('Let the mower drive');
  if (isSummary(step)) return tr('Release the mower');
  return tr('Start');
}

// the summary's values as it will write them
function writtenValues(step: SetupStep, steps: SetupStep[]): SetupValue[] {
  const {date, failsafe} = summaryPreview(steps);
  const shown: Record<string, unknown> = {date: dayText(date), failsafe};
  return step.values.map((v) => (v.id in shown ? {...v, value: shown[v.id]} : v));
}

// one thing that moves (or stays still) in the step, with its sign
const Move = ({sign, still, children}: {sign: string; still?: boolean; children: React.ReactNode}) => (
  <p className={styles.move} data-still={still || undefined}>
    <StepSymbol name={sign} size={20} />
    {children}
  </p>
);

// Before a start: what moves or what the release writes, every point of the step ticked off, the start names what moves
export function ConfirmSheet(props: {
  step: SetupStep;
  steps: SetupStep[];
  lang: string;
  busy: boolean;
  risky: boolean;
  release?: Release;
  onStart: (confirm: string[]) => void;
  onClose: () => void;
}) {
  const {step, lang, busy, risky, release, onStart, onClose} = props;
  const written = isSummary(step) ? writtenValues(step, props.steps) : null;
  const [ticked, setTicked] = useState<string[]>([]);
  const all = step.confirm.every((c) => ticked.includes(c.id));
  const m = moves(step.motion) ? step.motion : null;
  const ground = !!m?.wheels && !m.raised;
  return (
    <Sheet title={m ? tr('The mower moves in a moment') : release?.known ? tr('Finish the check') : words(step.texts, lang).name} onClose={onClose}>
      {m && (
        <div className={styles.list}>
          {!!m.wheels && m.raised && <Move sign="wheels">{tr('The wheels turn in the air')}</Move>}
          {ground && <Move sign="ground">{tr('The mower drives')}</Move>}
          {m.wheels === false && (
            <Move sign="wheels" still>
              {tr('The wheels stay still')}
            </Move>
          )}
          {!!m.blade && <Move sign="blade">{tr('The blade turns')}</Move>}
          {m.blade === false && (
            <Move sign="blade" still>
              {tr('The blade stays off')}
            </Move>
          )}
          {ground && (
            <>
              <p className={styles.limit}>
                {m.max_speed
                  ? tr("At most {n} m/s, the map borders don't apply (like the remote control)", {n: fmt(m.max_speed, 2)})
                  : tr("The map borders don't apply (like the remote control)")}
              </p>
              <p className={styles.warn} data-ground>
                {tr("Before you start: clear the lawn of obstacles and have something heavy and padded ready. Don't hold it during the check.")}
              </p>
            </>
          )}
          {!!m.max_time && <p className={styles.limit}>{tr('Each move at most {n} s, then it stops by itself', {n: m.max_time})}</p>}
          <p className={styles.limit}>{tr('Keep this page open: if it closes, the mower stops.')}</p>
        </div>
      )}
      {written && (
        <div className={styles.list} data-summary>
          <p className={styles.limit}>{tr('The mower records:')}</p>
          <StepValues values={written} lang={lang} />
          <p className={styles.limit}>{tr('MowBite OS restarts once, the lock opens when it is back.')}</p>
        </div>
      )}
      {release && (
        <div className={styles.list} data-release={release.writes || undefined}>
          {release.writes ? (
            <>
              <p className={styles.limit}>
                {release.firmware
                  ? tr('Releases exactly this firmware ({firmware}) on exactly this mower.', {firmware: release.firmware})
                  : tr('Releases exactly this firmware on exactly this mower.')}
              </p>
              <p className={styles.limit}>
                {tr('Then the mower drives with it like with a known firmware. It drives and mows by itself only after the safety measurement.')}
              </p>
              <p className={styles.limit}>{tr('MowBite OS restarts once for it.')}</p>
            </>
          ) : release.known ? (
            <p className={styles.limit}>{tr('Checks the whole run. This firmware is known already, nothing is released.')}</p>
          ) : (
            <p className={styles.limit}>{tr('Checks the whole run. After a failed run, {n} runs have to pass in a row: this one counts, the release comes with the last one.', {n: release.needed})}</p>
          )}
        </div>
      )}
      {risky && (
        <p className={styles.warn} data-risky>
          {tr("If it doesn't pass this time, the mower stays locked until it passes again.")}
        </p>
      )}
      {step.confirm.length > 0 && (
        <div className={styles.list}>
          {step.confirm.map((c) => (
            <label key={c.id} className={styles.check} data-point={c.id}>
              <input
                type="checkbox"
                checked={ticked.includes(c.id)}
                onChange={(e) => setTicked(e.target.checked ? [...ticked, c.id] : ticked.filter((t) => t !== c.id))}
              />
              {nameOf(c, lang)}
            </label>
          ))}
        </div>
      )}
      {/* what came up while the sheet is open keeps the start off */}
      {held(step) &&
        step.blocked.map((b) => (
          <p key={b.reason} className={styles.warn} data-blocked={b.reason} role="alert">
            {reasonSentence(b.reason, 'SETUP_BLOCKED', b)}
          </p>
        ))}
      <div className={styles.buttons}>
        <button type="button" className={styles.button} onClick={onClose}>
          {tr('Cancel')}
        </button>
        <button type="button" className={styles.button} data-primary disabled={busy || !all || held(step)} onClick={() => onStart(ticked)}>
          {startLabel(step, release)}
        </button>
      </div>
    </Sheet>
  );
}
