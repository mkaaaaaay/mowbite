'use client';

import SelectField from '@/components/SelectField';
import NoConnection from '@/components/NoConnection';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {usePoll} from '@/hooks/usePoll';
import {CopyButton} from '@/lib/clipboard';
import {clock, dayKey, shortDay} from '@/lib/dates';
import {filterLog, lineKey, logNodes, logText, moreLog, POLL_MS, type LogFilter} from '@/lib/expert';
import {tr} from '@/lib/i18n';
import type {RpcLogLine} from '@/lib/roslog';
import {memo, useMemo, useState} from 'react';
import styles from './page.module.css';

const LEVELS: [LogFilter['level'], string][] = [
  ['all', 'All'],
  ['warnings', 'Warnings'],
  ['errors', 'Errors'],
];

// the day only for a line that isn't from today
const time = (t: number) => (dayKey(new Date(t * 1000)) === dayKey(new Date()) ? '' : `${shortDay(t)} `) + clock(t, true);

// a line as the mower has it, a long one whole after a tap. drawn once, a thousand of them stand on the page
const Line = memo(function Line({line}: {line: RpcLogLine}) {
  const [open, setOpen] = useState(false);
  return (
    <li className={line.level === 'WARN' ? styles.line : `${styles.line} ${styles.bad}`} data-level={line.level}>
      <button data-flat="row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={styles.lineHead}>
          <b>{line.level}</b>
          <span>{time(line.t)}</span>
          <span>{line.node}</span>
        </span>
        <span className={open ? styles.said : `${styles.said} ${styles.cut}`}>{line.msg}</span>
      </button>
    </li>
  );
});

function waitingText(n: number) {
  if (n === 0) return tr('Paused. No new lines.');
  return n === 1 ? tr('Paused. 1 new line is waiting.') : tr('Paused. {n} new lines are waiting.', {n});
}

export default function Log() {
  // at: when the mower last answered, unix s
  const [log, setLog] = useState<{lines: readonly RpcLogLine[]; at: number; failed: boolean} | null>(null);
  usePoll(async () => {
    try {
      const lines = await moreLog(log?.lines ?? []);
      setLog({lines, at: Date.now() / 1000, failed: false});
    } catch {
      setLog((l) => l && {...l, failed: true});
    }
  }, POLL_MS);
  const offline = useMowerStateValue((l) => !l.connected && !l.resuming);
  // paused: the lines there were then
  const [held, setHeld] = useState<readonly RpcLogLine[] | null>(null);
  const [filter, setFilter] = useState<LogFilter>({level: 'all', node: null, text: ''});
  const known = log?.lines;
  const from = held ?? known;
  const lines = useMemo(() => filterLog(from ?? [], filter), [from, filter]);
  const newest = useMemo(() => [...lines].reverse(), [lines]);
  const waiting = useMemo(() => {
    if (!held || !known) return 0;
    const had = new Set(held);
    return filterLog(known, filter).filter((l) => !had.has(l)).length;
  }, [held, known, filter]);
  const nodes = useMemo(() => logNodes(from ?? [], filter.node), [from, filter.node]);
  if (!log || !from) return <NoConnection />;
  return (
    <>
      <section className={styles.card}>
        <p className={styles.dim}>{tr("The mower's warnings and errors. The newest are at the top.")}</p>
        <input
          type="search"
          value={filter.text}
          onChange={(e) => setFilter({...filter, text: e.target.value})}
          placeholder={tr('Search the log')}
          aria-label={tr('Search the log')}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <div className={styles.row}>
          <div className={styles.levels}>
            {LEVELS.map(([level, name]) => (
              <button key={level} className={level === filter.level ? styles.on : undefined} aria-pressed={level === filter.level} onClick={() => setFilter({...filter, level})}>
                {tr(name)}
              </button>
            ))}
          </div>
          <SelectField title={tr('Source')} value={filter.node ?? ''} onChange={(e) => setFilter({...filter, node: e.target.value || null})}>
            <option value="">{tr('All sources')}</option>
            {nodes.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </SelectField>
        </div>
      </section>
      <section className={styles.card}>
        <div className={styles.row}>
          <button className={styles.button} onClick={() => setHeld(held ? null : from)}>
            {held ? tr('Continue') : tr('Pause')}
          </button>
          <CopyButton className={styles.button} text={() => logText(lines)} disabled={!lines.length} />
        </div>
        {log.failed || offline ? (
          <p className={styles.warn}>{tr("The mower isn't responding right now. These lines are from {time}.", {time: clock(log.at, true)})}</p>
        ) : (
          <p className={styles.dim}>{held ? waitingText(waiting) : tr('New lines arrive every few seconds.')}</p>
        )}
        {newest.length > 0 ? (
          <ul className={styles.lines}>
            {newest.map((l) => (
              <Line key={lineKey(l)} line={l} />
            ))}
          </ul>
        ) : (
          <p className={styles.dim}>{from.length ? tr('No line matches the filter.') : tr('The mower reported no warnings or errors.')}</p>
        )}
      </section>
    </>
  );
}
