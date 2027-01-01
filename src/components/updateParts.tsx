'use client';

import {useAway} from '@/hooks/useAway';
import {dayClock} from '@/lib/dates';
import {reasonSentence} from '@/lib/events';
import {tr} from '@/lib/i18n';
import {lostText, type Step, type System} from '@/lib/osUpdate';
import Link from 'next/link';
import type {ReactNode} from 'react';
import shared from './AutoUpdate.module.css';
import styles from './OsUpdate.module.css';

// what a part of the software on the mower is, by MowBite OS's id. the updater's ids map onto them
export const PART_TEXT: Record<string, string> = {
  os: 'The software that drives the mower and mows.',
  planner: 'Plans the lanes on your areas and the ways between them.',
  app: 'The interface the mower shows in the browser.',
  host: 'The service on the mower that checks for updates and installs them.',
  base: "The mower's base system, which MowBite OS runs on.",
  kernel: "The core of the mower's system, with the drivers for Wi-Fi, cameras and modem.",
};

// what the app says while another base system or kernel is installed, which restarts the mower
export const SYSTEM_TEXT = {
  base: {
    fallsBack: "If the new base system doesn't run properly, the mower will go back to the previous one on its own.",
    switching: 'The mower is about to restart with the new base system.',
    checking: 'The mower is checking whether everything works with the new base system. That takes up to {min} minutes.',
    intoNew: 'The mower is restarting with the new base system.',
    intoBefore: 'The mower is restarting with the previous base system.',
    late: "This is taking longer than usual. If the new base system doesn't start properly, the mower will go back to the previous one on its own. Please wait until around {t} and don't turn it off.",
    onTrial: 'The new base system is still being checked.',
    held: "During this time, it won't drive or mow because it may restart at any time and go back to the previous base system.",
    returns: 'The mower is going back to the previous base system.',
    failed: "The base system update failed. Until the previous base system is running again, the mower won't drive or mow. It will restart on its own to do that.",
    fellBack: 'Base system rolled back',
  },
  kernel: {
    fallsBack:
      "If the new kernel doesn't run properly, the mower will go back to the previous one on its own. In rare cases it gets stuck while starting. If that happens, disconnect the battery briefly.",
    switching: 'The new kernel is being written and checked, then the mower restarts.',
    checking: 'The mower is checking whether everything works with the new kernel. That takes up to {min} minutes.',
    intoNew: 'The mower is restarting with the new kernel.',
    intoBefore: 'The mower is restarting with the previous kernel.',
    late: "This is taking longer than usual. If the new kernel doesn't start properly, the mower will go back to the previous one on its own. Please wait until around {t}.",
    onTrial: 'The new kernel is still being checked.',
    held: "During this time, it won't drive or mow because it may restart at any time and go back to the previous kernel.",
    returns: 'The mower is going back to the previous kernel.',
    failed: "The kernel update failed. Until the previous kernel is running again, the mower won't drive or mow. It will restart on its own to do that.",
    fellBack: 'Kernel went back',
  },
} as const;

export const Tick = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

// what another kernel or base system asks of the mower and what may happen, in the question before it
export function SystemAsked({of, back}: {of: System[]; back?: boolean}) {
  const away = useAway();
  const off = back ? of.flatMap((s) => s.previousOff) : [];
  const lost = lostText(off);
  const base = of.find((s) => s.id === 'base');
  return (
    <>
      <p>{tr('The mower has to be charging in the dock for this, and no mowing job can be active or paused.')}</p>
      <p>{tr('The mower restarts for this and is back in about {s} s. Until then the app has no connection.', {s: Math.max(...of.map((s) => s.times.expected_s))})}</p>
      {!back && base && (
        <p>
          {tr("Leave the mower in the dock and don't turn it off until the update is finished. Preparing it takes a few minutes, and the check after the restart takes up to {min} minutes.", {
            min: Math.round(base.times.check_s / 60),
          })}
        </p>
      )}
      {!back && of.map((s) => <p key={s.id}>{tr(SYSTEM_TEXT[s.id].fallsBack)}</p>)}
      {base && <p>{tr('The map, settings, Wi-Fi, and login stay as they are.')}</p>}
      {!back && of.some((s) => s.vendorExit) && (
        <p>
          <b>{tr("This removes the manufacturer's kernel as a fallback.")}</b>
        </p>
      )}
      {lost && <p>{tr('The following will no longer work: {list}.', {list: lost})}</p>}
      {off.includes('watchdog_reboot') && <p>{tr("If the system freezes, the mower stops and won't restart on its own anymore.")}</p>}
      {away && off.includes('remote') && <p>{tr("You're connected remotely right now. After this, you can only reach the mower at home.")}</p>}
    </>
  );
}

// a box with its headline
export const Note = ({look, title, children}: {look: string; title?: ReactNode; children: ReactNode}) => (
  <span className={[look, styles.note].join(' ')}>
    {title && <b>{title}</b>}
    {children}
  </span>
);

// asked before going back or installing what was held back
// noLocked: Cancel off too, while an answer it can't take back is on its way. refused: why the last yes went wrong
export function Ask({
  title,
  yes,
  locked,
  noLocked = false,
  refused,
  onYes,
  onNo,
  children,
}: {
  title?: string;
  yes: string;
  locked: boolean;
  noLocked?: boolean;
  refused?: ReactNode;
  onYes: () => void;
  onNo: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.ask}>
      {title && <h3>{title}</h3>}
      {children}
      <div className={styles.answers}>
        <button className={[shared.control, shared.danger].join(' ')} disabled={locked} onClick={onYes}>
          {yes}
        </button>
        <button className={shared.control} disabled={noLocked} onClick={onNo}>
          {tr('Cancel')}
        </button>
      </div>
      {refused}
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

// one the automatic update never installs
export const ONLY_HERE = 'This update only installs when you start it here, never automatically.';

// a reason of the updater in words, as a sentence
export const why = (reason: string, type = 'UPDATE', fields: object = {}) => reasonSentence(reason, type, fields);

// how it goes on with what waits at the gate, the others once the mower is ready in the dock
const GATE_NEXT: Record<string, string> = {
  BUSY: 'The update continues once the mower is done and ready in the dock. You can also send it home.',
  SCHEDULED_START: 'No update starts until then.',
  JOB_OPEN: 'The update continues once the mow is finished or discarded.',
  // of a kernel, a base system and the firmware
  NOT_CHARGING: 'Check that the charging station has power and the mower sits properly on the contacts.',
  BATTERY_LOW: 'The update waits until the battery has charged enough.',
};
// what waits at the gate and how it goes on, children: said instead
export const GateNote = ({reason, fields, children}: {reason: string; fields?: object; children?: ReactNode}) => (
  <Note look={shared.warn} title={reason === 'JOB_OPEN' ? tr('A mow is still open.') : why(reason, 'UPDATE', fields)}>
    {children || tr(GATE_NEXT[reason] ?? 'The update continues once the mower is ready in the dock.')}
  </Note>
);
export const GATE_WAIT = 'The update waits 30 minutes at most. After that it stops and everything stays as it is. Start it again later.';

// the step at the gate, and the ways out of an update while it can still be called off
export const GATE_STEP = {label: 'Waiting for the mower', title: 'Mower is ready in the dock'};
// a step of an update: still to come or going on, and once it's done
export const STEPS: Record<Step, {label: string; title: string; done?: string}> = {
  verifying: {label: 'Checking the update', title: 'Checked', done: 'Source and signature are correct.'},
  unpacking: {label: 'Unpacking', title: 'Unpacked'},
  waiting_gate: GATE_STEP,
  switching: {label: 'Switching', title: 'Switched'},
  checking: {label: 'Check', title: 'Check'},
};

export const CancelRow = ({busy, onAbort}: {busy: boolean; onAbort: () => void}) => (
  <div className={styles.ways}>
    <button className={shared.control} disabled={busy} onClick={onAbort}>
      {tr('Cancel')}
    </button>
    <Link href="/" className={[shared.control, styles.link].join(' ')}>
      {tr('To the dashboard')}
    </Link>
  </div>
);

export type Tag = {text: string; look: string};

// what a part is, then its facts
export const About = ({text, children}: {text?: string; children?: ReactNode}) => (
  <>
    {text && <span className={shared.dim}>{tr(text)}</span>}
    <div className={styles.facts}>{children}</div>
  </>
);

// a part's name, its mark and what it is, then its facts
export function Head({name, tag, text, children}: {name: string; tag: Tag | null; text?: string; children?: ReactNode}) {
  return (
    <>
      <div className={shared.head}>
        <span className={shared.name}>{name}</span>
        {tag && <span className={[shared.badge, tag.look].join(' ')}>{tag.text}</span>}
      </div>
      <About text={text}>{children}</About>
    </>
  );
}

// how many updates there are, with none how many are held back
export const countText = (count: number, held = 0) => {
  if (count) return count === 1 ? tr('1 update available') : tr('{n} updates available', {n: count});
  if (held) return held === 1 ? tr('1 update held back') : tr('{n} updates held back', {n: held});
  return tr('Everything is up to date');
};

// how the last one ended, in a line
export const lastText = (t: number, what: string) => tr('Last time ({when}): {what}', {when: dayClock(t), what});
export const updatedText = (name: string) => tr('{name} updated.', {name});
export const canceledText = (name: string) => tr('update of {name} canceled.', {name});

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
    <button className={shared.control} data-primary onClick={() => window.location.reload()}>
      {tr('Reload')}
    </button>
  </Note>
);

// before a way back that an older MowBite OS may not know the lock of (setup.get safety.why CHECK_FAILED)
export const SafetyFailedNote = () => <p className={shared.error}>{tr('A safety step failed. An older MowBite OS may not know that and let the mower drive by itself again.')}</p>;
