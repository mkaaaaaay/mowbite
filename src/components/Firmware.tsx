'use client';

import {useAway} from '@/hooks/useAway';
import type {FirmwareRunning} from '@/hooks/useFirmwareRun';
import {useMowerState} from '@/hooks/useMowerState';
import {left, mmss, useMowerNow} from '@/lib/auth/ui';
import {
  boardName,
  firmwareSteps,
  hasAllBoards,
  heldFor,
  lockWays,
  offers,
  useFirmware,
  useFirmwareHeld,
  type BoardFirmware,
  type Firmware,
  type FirmwareLast,
  type FirmwareStep,
  type HeldFor,
} from '@/lib/firmware';
import {tr} from '@/lib/i18n';
import {POSITIONS_S, STOP_S} from '@/lib/openmower';
import {ONLY_AT_HOME} from '@/lib/rpcText';
import Link from 'next/link';
import {Fragment, useState, type ReactNode} from 'react';
import {EmergencyReset} from './EmergencyReset';
import {filmOf} from './firmwareFilm';
import styles from './Firmware.module.css';
import {HomeOnlyNote} from './HomeOnly';
import shared from './AutoUpdate.module.css';
import {Mower3dStage} from './mower3d/Mower3d';
import look from './OsUpdate.module.css';
import {Ask, Bar, canceledText, CancelRow, GATE_STEP, GATE_WAIT, GateNote, Head, lastText, Note, ONLY_HERE, runTitle, RunHead, Steps, updatedText, why} from './updateParts';

// how the last one ended in a line, null for one that has its box
function lastTime({board, result, t}: FirmwareLast): string | null {
  if (result === 'done') return lastText(t, updatedText(boardName(board)));
  return result === 'aborted' ? lastText(t, canceledText(boardName(board))) : null;
}

// asked before a board is written. again: it's held for this one
function AskWrite({b, again, hasPrevious, locked, onYes, onNo}: {b: BoardFirmware; again?: boolean; hasPrevious: boolean; locked: boolean; onYes: () => void; onNo: () => void}) {
  const vars = {b: boardName(b.board), v: b.offered!};
  return (
    <Ask
      title={tr(again ? '{b}: write firmware {v} again?' : '{b}: install firmware {v}?', vars)}
      yes={tr(again ? 'Write the firmware again' : 'Update')}
      locked={locked}
      onYes={onYes}
      onNo={onNo}
    >
      <p>
        {tr(
          again
            ? "Put the mower in the dock for this if you can. It can't drive, so carry it there."
            : 'The mower has to be charging in the dock for this, with at least 50% battery.',
        )}
      </p>
      <p>{tr("Writing takes about a minute and MowBite OS is off during that time. The mower must not lose power: leave it where it is and don't turn it off.")}</p>
      {/* (the mower doesn't tell whether that one knows the lock) */}
      {hasPrevious && (
        <p>
          <b>{tr("This may delete the previous version of MowBite OS. If it does, you can't go back to it.")}</b>
        </p>
      )}
      <p>
        {tr(
          b.board === 'rtk'
            ? "Afterward, GPS positions have to come in. If the dock is under a roof, carry the mower outdoors for this. It won't drive again until the test has passed."
            : "Stay nearby: afterward you press STOP on the mower once. It won't drive again until the test has passed.",
        )}
      </p>
    </Ask>
  );
}

// each board with what runs on it, what's new and beside it its button. below: across under a board
function Boards({f, button, below}: {f: Firmware; button?: (b: BoardFirmware) => ReactNode; below?: (b: BoardFirmware) => ReactNode}) {
  return (
    <div className={styles.boards}>
      {f.boards.map((b) => (
        <Fragment key={b.board}>
          <span className={styles.board} data-board={b.board}>
            <b>{boardName(b.board)}</b>
            <span className={shared.dim}>
              {b.running ?? tr('not responding')}
              {b.offered && !f.locked && (
                <>
                  {' → '}
                  <b>{b.offered}</b>
                </>
              )}
            </span>
          </span>
          {button?.(b)}
          {below?.(b)}
        </Fragment>
      ))}
    </div>
  );
}

// the firmware among the parts. off: something updates, it only shows what runs
export function FirmwareCard({f, off, locked, hasPrevious, onWrite}: {f: Firmware; off: boolean; locked: boolean; hasPrevious: boolean; onWrite: (board: string) => void}) {
  const away = !!useAway();
  const [ask, setAsk] = useState<string | null>(null);
  const some = offers(f).length > 0;
  const fine = !f.locked && f.boards.every((b) => b.running !== null && !b.missing);
  const tag = some ? {text: tr('Update available'), look: shared.badgeNew} : fine ? {text: tr('Up to date'), look: ''} : null;
  // (it names the three boards and their maker)
  const text = hasAllBoards(f) ? "The manufacturer's software on the three boards in the mower: drive, blade and GPS." : undefined;
  const done = f.last && lastTime(f.last);
  if (off)
    return (
      <article className={[shared.part, look.off].join(' ')} data-part="firmware">
        <Head name={tr('Firmware')} tag={null} />
        <Boards f={f} />
      </article>
    );
  return (
    <article className={shared.part} data-part="firmware">
      <Head name={tr('Firmware')} tag={tag} text={text} />
      <Boards
        f={f}
        button={(b) =>
          b.offered &&
          !f.locked &&
          !away &&
          ask !== b.board && (
            <button className={[shared.control, styles.go].join(' ')} data-primary disabled={locked} onClick={() => setAsk(b.board)}>
              {tr('Update')}
            </button>
          )
        }
        below={(b) => (
          <>
            {b.missing && <span className={[shared.warn, styles.across].join(' ')}>{tr("There's newer firmware, but it isn't on the mower yet. Update MowBite OS first.")}</span>}
            {b.running === null && !f.locked && <span className={[shared.warn, styles.across].join(' ')}>{why('BOARD_SILENT', 'UPDATE_REFUSED')}</span>}
            {ask === b.board && b.offered && !f.locked && !away && (
              <div className={styles.across}>
                <AskWrite
                  b={b}
                  hasPrevious={hasPrevious}
                  locked={locked}
                  onNo={() => setAsk(null)}
                  onYes={() => {
                    setAsk(null);
                    onWrite(b.board);
                  }}
                />
              </div>
            )}
          </>
        )}
      />
      {some && <span className={shared.dim}>{tr(ONLY_HERE)}</span>}
      {some && away && (
        <div data-home-only>
          <Note look={look.info}>{tr(ONLY_AT_HOME)}</Note>
        </div>
      )}
      {done && <span className={shared.dim}>{done}</span>}
    </article>
  );
}

// the mower held for its firmware with nothing going on: why, and the ways on (lockWays), none around it
export function FirmwareLocked({f, locked, hasPrevious, onWrite, onTest}: {f: Firmware; locked: boolean; hasPrevious: boolean; onWrite: (board: string) => void; onTest: () => void}) {
  const away = !!useAway();
  const [ask, setAsk] = useState<string | null>(null);
  const {say, pick, test, write} = lockWays(f);
  const asked = away ? undefined : f.boards.find((b) => b.board === ask && b.offered && (pick || b === write));
  const silent = f.boards.some((b) => b.running === null && b.offered);
  return (
    <>
      <div className={[shared.error, styles.lock].join(' ')} role="alert" data-firmware-lock>
        <b>{tr('The mower stays stopped.')}</b>
        {say.map((reason) => (
          <span key={reason}>
            {f.locked?.board && <b>{boardName(f.locked.board)}: </b>}
            {why(reason, 'FIRMWARE')}
          </span>
        ))}
        {pick && (
          <>
            <span>{tr("The mower doesn't know which board didn't finish. Start with the one that isn't responding.")}</span>
            <Boards
              f={f}
              button={(b) =>
                b.offered &&
                !away && (
                  <button
                    className={[shared.control, styles.go].join(' ')}
                    data-primary={b.running === null || undefined}
                    disabled={locked}
                    onClick={() => setAsk(b.board)}
                  >
                    {tr('Write')}
                  </button>
                )
              }
            />
          </>
        )}
        {test && !away && (
          <button className={shared.control} data-primary={!(pick && silent) || undefined} disabled={locked} onClick={onTest}>
            {tr('Start the test again')}
          </button>
        )}
        {write && !asked && !away && (
          <button className={shared.control} data-primary={!test || undefined} disabled={locked} onClick={() => setAsk(write.board)}>
            {tr('Write the firmware again')}
          </button>
        )}
        {away && (test || pick || write) && <HomeOnlyNote />}
      </div>
      {asked && (
        <AskWrite
          b={asked}
          again
          hasPrevious={hasPrevious}
          locked={locked}
          onNo={() => setAsk(null)}
          onYes={() => {
            setAsk(null);
            onWrite(asked.board);
          }}
        />
      )}
    </>
  );
}

const STEP_TEXT: Record<FirmwareStep, {label: string; title: string}> = {
  gate: GATE_STEP,
  write: {label: 'Write firmware', title: 'Firmware written'},
  restart: {label: 'Restart MowBite OS', title: 'MowBite OS is running again'},
  stop: {label: 'Test STOP on the mower', title: 'STOP tested'},
  positions: {label: 'Check GPS positions', title: 'GPS positions are coming in'},
  check: {label: 'Check connection to the boards', title: 'Check connection to the boards'},
};

// what's left of the time a step has, by the mower's clock
function TimeLeft({until, of, label}: {until: number; of: number; label: string}) {
  const s = Math.min(of, left(until, useMowerNow()));
  return (
    <>
      <b className={styles.left}>{tr('{t} left', {t: mmss(s)})}</b>
      <Bar label={label} pct={(100 * s) / of} detail="" />
    </>
  );
}

// the button on the mower, not the app's STOP: that one doesn't count here
const Press = () => (
  <svg viewBox="0 0 48 48" width="50" height="50" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M24 4v12M18.5 11l5.5 5.5 5.5-5.5" />
    <path d="M12 32c0-7 5-10 12-10s12 3 12 10z" fill="#d8352c" stroke="none" />
    <path d="M17 32v5h14v-5M4 43c1-4 4-6 8-6h24c4 0 7 2 8 6" />
  </svg>
);

const Reset = ({plain}: {plain?: boolean}) => (
  <div className={styles.reset}>
    <EmergencyReset button={[shared.control, styles.wide].join(' ')} plain={plain} />
  </div>
);

// the firmware on its way: its steps, what the owner has to do at the mower, and the way out until it's written
export function FirmwareRun({run: {job, passed, mower, onCant}, busy, onAbort}: {run: FirmwareRunning; busy: boolean; onAbort: () => void}) {
  const emergency = !!useMowerState().state?.emergency;
  const {steps, now} = firmwareSteps(job);
  const at = steps[now];
  const name = boardName(job.board);
  const label = tr(STEP_TEXT[at].label);

  const detail = (): ReactNode => {
    if (at === 'gate')
      return (
        <>
          {job.reason && <GateNote reason={job.reason} />}
          <small>{tr(GATE_WAIT)}</small>
        </>
      );
    if (at === 'write') {
      const again = job.round !== null && job.round > 1 ? ` · ${tr('attempt {n}', {n: job.round})}` : '';
      return <Bar label={label} pct={job.percent} detail={job.percent === null ? '' : `${job.percent} %${again}`} />;
    }
    if (at === 'restart') return <Bar label={label} pct={null} detail="" />;
    if (at === 'stop')
      return (
        <>
          {job.reason === 'EMERGENCY' ? (
            <Note look={shared.warn} title={tr('Reset the emergency stop first.')}>
              {tr('STOP on the mower only counts after that.')}
              <Reset />
            </Note>
          ) : (
            <span className={[shared.warn, styles.press].join(' ')} role="alert" data-press-stop>
              <Press />
              <span>
                <b>{tr('Press STOP on the mower now, then release it.')}</b>
                <span>{tr('Only the button on the mower counts, not STOP in the app.')}</span>
              </span>
            </span>
          )}
          {job.ends_at !== null && <TimeLeft until={job.ends_at} of={STOP_S} label={label} />}
        </>
      );
    if (at === 'positions')
      return (
        <>
          <Note look={shared.warn} title={tr('Carry the mower outdoors.')}>
            {tr("No GPS positions are coming in yet. The mower can't drive yet.")}
          </Note>
          {job.ends_at !== null && <TimeLeft until={job.ends_at} of={POSITIONS_S} label={label} />}
        </>
      );
    return (
      <>
        <Bar label={label} pct={null} detail="" />
        <small>{tr('The test passes once all boards have responded without errors for a minute.')}</small>
        {emergency && (
          <Note look={look.info}>
            {tr('The emergency stop stays on until you reset it.')}
            <Reset plain />
          </Note>
        )}
      </>
    );
  };

  return (
    <div className={look.run} data-update="firmware">
      {job.to ? (
        <RunHead name={name} back={false} sub={tr('to {v}', {v: job.to})} />
      ) : (
        <RunHead name={name} back={false} title={tr('Testing the firmware')} sub={job.board && name} />
      )}
      {mower && (
        <div className={styles.film}>
          <Mower3dStage scene={filmOf(job, passed, mower)} onCant={onCant} />
        </div>
      )}
      <Steps
        steps={steps.map((step, i) => ({
          key: step,
          label: tr(STEP_TEXT[step].label),
          title: tr(STEP_TEXT[step].title),
          more: i === now && !passed && detail(),
        }))}
        now={passed ? steps.length : now}
        held={at === 'gate' ? !!job.reason : at === 'stop' || at === 'positions'}
      />
      {passed ? null : at === 'gate' ? (
        <CancelRow busy={busy} onAbort={onAbort} />
      ) : job.to && (at === 'write' || at === 'restart') ? (
        <Note look={look.info} title={tr("Don't do anything now, don't turn the mower off.")}>
          {tr("You can't cancel anymore. If the mower loses power, the firmware has to be written again and the mower stays stopped until then.")}
        </Note>
      ) : (
        <span className={shared.dim}>{tr(NOT_YET)}</span>
      )}
    </div>
  );
}

const NOT_YET = "The mower won't drive again until the new firmware has been tested.";
const HELD: Record<Exclude<HeldFor, 'busy'>, {title: string; more: string}> = {
  locked: {title: 'The mower stays stopped.', more: ''},
  stop: {title: 'Press STOP on the mower now, then release it.', more: NOT_YET},
  reset: {title: 'Reset the emergency stop first.', more: 'STOP on the mower only counts after that.'},
  outdoors: {title: 'Carry the mower outdoors.', more: NOT_YET},
};
// on the overview while the mower is held for its firmware: why it doesn't start, and the way to where that goes on
export function FirmwareBanner() {
  const f = useFirmware();
  const kind = f && heldFor(f);
  if (!useFirmwareHeld() || !f || !kind) return null;
  const {job} = f;
  const title = kind === 'busy' ? (job?.to ? runTitle(boardName(job.board), false) : tr('Testing the firmware')) : tr(HELD[kind].title);
  return (
    // (the panel's for the fill of its boxes)
    <div className={[shared.panel, shared.banner, styles.banner].join(' ')} role="status" data-firmware-held={kind}>
      <Note look={kind === 'locked' ? shared.error : kind === 'busy' ? look.info : shared.warn} title={title}>
        {kind === 'locked' ? why('FIRMWARE_LOCKED', 'FIRMWARE') : tr(kind === 'busy' ? NOT_YET : HELD[kind].more)}
        <Link href="/settings#update" className={[shared.control, styles.link].join(' ')}>
          {tr('To the updates')}
        </Link>
      </Note>
    </div>
  );
}
