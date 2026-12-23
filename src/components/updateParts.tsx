'use client';

import {tr} from '@/lib/i18n';
import type {ReactNode} from 'react';
import shared from './AutoUpdate.module.css';
import styles from './OsUpdate.module.css';

// what a part of the software on the mower is, by MowBite OS's id. the updater's ids map onto them
export const PART_TEXT: Record<string, string> = {
  os: 'The software that drives the mower and mows.',
  planner: 'Plans the lanes on your areas and the ways between them.',
  app: 'The interface the mower shows in the browser.',
  host: 'The service on the mower that checks for updates and installs them.',
  kernel: "The core of the mower's system, with the drivers for Wi-Fi, cameras and modem.",
};

export const Tick = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

// a box with its headline
export const Note = ({look, title, children}: {look: string; title?: ReactNode; children: ReactNode}) => (
  <span className={[look, styles.note].join(' ')}>
    {title && <b>{title}</b>}
    {children}
  </span>
);

// asked before going back or installing what was held back
// noLocked: Cancel off too, while an answer it can't take back is on its way
export function Ask({
  title,
  yes,
  locked,
  noLocked = false,
  onYes,
  onNo,
  children,
}: {
  title: string;
  yes: string;
  locked: boolean;
  noLocked?: boolean;
  onYes: () => void;
  onNo: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.ask}>
      <h3>{title}</h3>
      {children}
      <div className={styles.answers}>
        <button className={[shared.control, shared.danger].join(' ')} disabled={locked} onClick={onYes}>
          {yes}
        </button>
        <button className={shared.control} disabled={noLocked} onClick={onNo}>
          {tr('Cancel')}
        </button>
      </div>
    </div>
  );
}

export interface StepRow {
  key: string;
  // while it's to come or going on, and once it's done
  label: string;
  title: string;
  // under it while it's going on or done
  more?: ReactNode;
}

// the steps of an update: the done ones ticked, the one going on marked (yellow while it waits), the rest numbered
export function Steps({steps, now, held}: {steps: StepRow[]; now: number; held?: boolean}) {
  return (
    <ol className={styles.steps}>
      {steps.map((step, i) => (
        <li key={step.key} data-step={step.key} className={i < now ? styles.done : i === now ? [styles.now, held ? styles.held : ''].join(' ') : undefined}>
          <span className={styles.dot}>{i < now ? <Tick /> : i === now ? <i /> : i + 1}</span>
          <span>
            <b>{i < now ? step.title : step.label}</b>
            {i <= now && step.more}
          </span>
        </li>
      ))}
    </ol>
  );
}

// how far the step it's on is: the bar, moving while there's no percent, and under it the percent or how many of how
// many and its time
export function Bar({label, pct, detail}: {label: string; pct: number | null; detail: string}) {
  return (
    <span className={styles.bar}>
      <span className={styles.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} aria-valuetext={detail || undefined}>
        {pct === null ? <i className={styles.moving} /> : <i className={styles.fill} style={{width: `${pct}%`}} />}
      </span>
      {detail && <small>{detail}</small>}
    </span>
  );
}

// something it does that has no steps (a look for updates, for room, deleting): what, and the bar with its time or detail
export const Busy = ({label, pct = null, detail}: {label: string; pct?: number | null; detail: string}) => (
  <div className={styles.busy}>
    <b>{label}</b>
    <Bar label={label} pct={pct} detail={detail} />
  </div>
);

export const HOUR = 3600;

// what an update asks of the mower
export const IN_DOCK = 'The mower has to be ready in the dock for this.';
export const RIGHT_AWAY = 'Works right away, even while the mower is mowing.';

export type Tag = {text: string; look: string};

// a part's name, its mark and what it is, then its facts
export function Head({name, tag, text, children}: {name: string; tag: Tag | null; text?: string; children?: ReactNode}) {
  return (
    <>
      <div className={shared.head}>
        <span className={shared.name}>{name}</span>
        {tag && <span className={[shared.badge, tag.look].join(' ')}>{tag.text}</span>}
      </div>
      {text && <span className={shared.dim}>{tr(text)}</span>}
      <div className={styles.facts}>{children}</div>
    </>
  );
}

// a part that can't be changed while another one updates
export const OffCard = ({id, children}: {id: string; children: ReactNode}) => (
  <article className={[shared.part, styles.off].join(' ')} data-part={id}>
    {children}
  </article>
);

// how many updates there are, with none how many are held back
const countText = (count: number, held: number) => {
  if (count) return count === 1 ? tr('1 update available') : tr('{n} updates available', {n: count});
  if (held) return held === 1 ? tr('1 update held back') : tr('{n} updates held back', {n: held});
  return tr('Everything is up to date');
};

// how many updates there are (or what runs right now), when the mower last looked and the button that looks again
export function Summary({
  count,
  held = 0,
  doing,
  checked,
  locked,
  checking,
  onCheck,
}: {
  count: number;
  held?: number;
  doing?: string | null;
  checked: string | null;
  locked: boolean;
  checking?: boolean;
  onCheck: () => void;
}) {
  return (
    <div className={styles.sum}>
      <span>
        <b>{doing || countText(count, held)}</b>
        {checked && <span className={shared.dim}>{tr('Checked: {t}', {t: checked})}</span>}
      </span>
      <button className={shared.control} disabled={locked} onClick={onCheck}>
        {checking ? tr('Checking…') : tr('Check for updates')}
      </button>
    </div>
  );
}

// the heading of an update going on
export const runTitle = (name: string, back: boolean) => (back ? tr('{name} is going back', {name}) : tr('{name} is being updated', {name}));
// the heading of the update going on (or its own title), and a line under it
export const RunHead = ({name, back, sub, title}: {name: string; back: boolean; sub?: string | null; title?: string}) => (
  <div>
    <h3>{title ?? runTitle(name, back)}</h3>
    {sub && <span className={shared.dim}>{sub}</span>}
  </div>
);

// MowBite on the mower is another version than this page: after its update, the page needs loading again
export const ReloadNote = ({v, page}: {v: string; page: string}) => (
  <Note look={styles.info}>
    {tr('The mower now runs MowBite {v}, this page is still {page}.', {v, page})}
    <button className={[shared.control, shared.primary].join(' ')} onClick={() => window.location.reload()}>
      {tr('Reload')}
    </button>
  </Note>
);

// before a way back that an older MowBite OS may not know the lock of (setup.get safety.why CHECK_FAILED)
export const SafetyFailedNote = () => <p className={shared.error}>{tr('A safety step failed. An older MowBite OS may not know that and let the mower drive by itself again.')}</p>;
