'use client';

import {crashedAt, crashesOf, tellsCrashes, type Crash} from '@/lib/crashes';
import {nearClock} from '@/lib/dates';
import {reasonText} from '@/lib/events';
import {tr} from '@/lib/i18n';
import type {Component} from '@/lib/osUpdate';
import {ACTIVITIES} from '@/lib/stops';
import {upperFirst} from '@/lib/text';
import {useEffect, useState} from 'react';
import shared from './AutoUpdate.module.css';
import styles from './Crashes.module.css';
import {IncidentLink} from './Incidents';

// the ones shown before "Show more"
const SHORT = 3;

// what went wrong: the kernel's own line, MowBite OS's in words (its detail only says the same in general)
function what({event: e}: Crash) {
  if (e.reason === 'KERNEL_CRASH') return e.detail && <code className={styles.what}>{e.detail}</code>;
  const node = e.reason === 'NODE_STALLED' && e.stalled?.node;
  return <span className={styles.what}>{node ? tr('{node} stopped responding', {node}) : upperFirst(reasonText(e))}</span>;
}

// the crashes of a part since its update: how many, and tapped which ones, where the mower tells them
export default function Crashes({part}: {part: Component}) {
  const {id, installed_at: since, crashes_since_install: n} = part;
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [found, setFound] = useState<Crash[] | 'failed' | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    crashesOf(id, n, since).then(
      (c) => alive && setFound(c),
      () => alive && setFound('failed'),
    );
    return () => {
      alive = false;
    };
  }, [open, id, n, since]);

  // (the number stays with the word before it)
  const title = tr('Crashes since this update: {n}.', {n}).replace(/ (?=\S+$)/, '\u00a0');
  if (!tellsCrashes(id)) return <div className={shared.warn}>{title}</div>;
  const toggle = () => {
    setOpen(!open);
    // asked again the next time
    if (found === 'failed') setFound(null);
  };
  const list = Array.isArray(found) ? found : [];
  const more = list.length > SHORT;
  return (
    <div className={shared.warn} data-crashes={id}>
      <div className={styles.box}>
        <button type="button" className={styles.head} data-flat="row" data-fold aria-expanded={open} onClick={toggle}>
          {title}
        </button>
        {open && (
          <>
            {list.length > 0 && (
              <ul className={styles.list}>
                {(all ? list : list.slice(0, SHORT)).map((c) => (
                  <li key={c.event.id || c.event.t} className={styles.crash}>
                    <b>{nearClock(crashedAt(c))}</b>
                    {ACTIVITIES[c.event.state_before ?? ''] && <span className={shared.dim}>{tr(ACTIVITIES[c.event.state_before!])}</span>}
                    {c.incident && <IncidentLink id={c.incident} />}
                    {what(c)}
                  </li>
                ))}
              </ul>
            )}
            {more && (
              <div className={styles.line}>
                <button type="button" className={styles.more} data-flat onClick={() => setAll(!all)}>
                  {all ? tr('Show less') : tr('Show more')}
                </button>
              </div>
            )}
            {found === null && <div className={[styles.line, shared.dim].join(' ')}>{tr('loading…')}</div>}
            {found === 'failed' && <div className={styles.line}>{tr('The mower did not answer.')}</div>}
            {Array.isArray(found) && list.length < n && (all || !more) && (
              <div className={[styles.line, shared.dim].join(' ')}>
                {tr(list.length ? "There's nothing else about this under Activity." : "There's nothing about this under Activity.")}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
