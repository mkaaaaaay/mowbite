'use client';

import {ChevronIcon, LockIcon} from '@/components/icons';
import {dayText} from '@/lib/dates';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {loginSkipped, skipLogin} from '@/lib/auth/login';
import {useAuth} from '@/lib/auth/ui';
import {calibrationWay} from '@/lib/calibration';
import {skipSsh, sshSkipped, useHostSsh} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {RPC} from '@/lib/openmower';
import {
  causeText,
  currentStep,
  firmwareSourceText,
  isDone,
  isSummary,
  stepHref,
  nameById,
  nameOf,
  unmet,
  whyText,
  type Setup,
  type SetupStep,
  type StepState,
} from '@/lib/setup';
import Link from 'next/link';
import {useState} from 'react';
import {FirmwareShare} from './FirmwareShare';
import {SetupReportShare} from './SetupReportShare';
import {StateMark, stateWord, useMoved} from './StateMark';
import styles from './SetupOverview.module.css';

// the line under a stage: what keeps it locked, how far it got, or its state
function stageLine(state: StepState, steps: SetupStep[], all: SetupStep[], lang: string): string {
  if (state === 'locked') {
    const needs = unmet([...new Set(steps.flatMap((s) => s.needs))], all).filter((n) => !steps.some((s) => s.id === n));
    if (needs.length) return tr('First: {steps}', {steps: needs.map((n) => nameById(all, n, lang)).join(', ')});
  }
  if (state === 'open' || state === 'running') {
    const done = steps.filter((s) => isDone(s.state)).length;
    return done ? tr('{done} of {of} done', {done, of: steps.length}) : steps.length === 1 ? tr('1 step') : tr('{n} steps', {n: steps.length});
  }
  return stateWord(state);
}

// a group of the settings (id) offered beside the steps, until skipped for this mower
function Offer({id, title, text, skipped, skip}: {id: string; title: string; text: string; skipped: () => boolean; skip: () => void}) {
  const [asked, setAsked] = useState(() => !skipped());
  if (!asked) return null;
  return (
    <div className={styles.own} data-own={id}>
      <Link href={`/settings#${id}`} className={styles.stage}>
        <span className={styles.text}>
          <b>{title}</b>
          <span>{text}</span>
        </span>
        <ChevronIcon size={16} />
      </Link>
      <button
        type="button"
        className={styles.reset}
        data-flat="tall"
        onClick={() => {
          skip();
          setAsked(false);
        }}
      >
        {tr('Skip')}
      </button>
    </div>
  );
}

// The program as a whole: whether the lock of driving alone is open, how far it got, the stages, and the steps of the
// one open (the stage of the chosen step, else the first with something to do)
export function SetupOverview({setup, lang, selected, onSelect}: {setup: Setup; lang: string; selected: string | null; onSelect: (step: string) => void}) {
  const chosenStage = setup.steps.find((s) => s.id === selected)?.stage;
  const [open, setOpen] = useState<string | null>(null);
  const shown = open ?? chosenStage ?? setup.stage ?? setup.stages[0]?.id;
  const done = setup.steps.filter((s) => isDone(s.state)).length;
  const skipped = setup.steps.filter((s) => s.state === 'skipped').length;
  const next = currentStep(setup);
  const {safety} = setup;
  const lockMoved = useMoved(safety.open);
  const releasing = setup.steps.some((s) => isSummary(s) && s.state === 'running');
  // an OS whose program has no step for the calibration drive (before api 67): a line of the app's own under the stages
  const methods = useRpcMethods();
  const calibration = calibrationWay(methods, true) === 'os' && !setup.steps.some((s) => s.id === 'calibration');
  // the whole setup as a file to share (api 91)
  const [reporting, setReporting] = useState(false);
  // the login and SSH for root offered while they're off
  const login = useAuth().view === 'open';
  const ssh = useHostSsh();
  // the firmware measured and released: its stage is gone then, the result stays to share
  const [sharing, setSharing] = useState(false);
  return (
    <section className={styles.overview} aria-label={tr('Setup')}>
      <p className={styles.lock} data-open={safety.open} data-moved={lockMoved || undefined}>
        <LockIcon open={safety.open} />
        {safety.open ? (
          <span>
            <b>{tr('Safety measured')}</b>
            {(safety.date || safety.source) && (
              <span>
                {[
                  safety.date && dayText(safety.date),
                  safety.source && tr(safety.source === 'program' ? 'With the setup program' : 'Entered by hand'),
                  safety.firmware && tr('Firmware {v}', {v: safety.firmware}),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {!!safety.other_firmware?.length && (
              <span data-other-firmware>
                {tr("The board reports other firmware than measured. The mower still drives and mows by itself, but this firmware isn't measured. Repeat the marked steps.")}
              </span>
            )}
          </span>
        ) : (
          <span>
            <b>{tr('Safety measurement missing')}</b>
            <span>{releasing ? tr('Releasing: MowBite OS is restarting') : whyText(safety.why)}</span>
            {safety.closed?.map((c) => (
              <span key={`${c.step}-${c.t}`} data-cause={c.reason}>
                {causeText(c, setup.steps, lang)}
              </span>
            ))}
          </span>
        )}
      </p>
      <div className={styles.card}>
        <div className={styles.progress}>
          <p className={styles.count}>
            <b>{setup.complete ? tr('Setup complete') : tr('{done} of {of} steps done', {done, of: setup.steps.length})}</b>
            {skipped > 0 && <span>{tr('{n} skipped', {n: skipped})}</span>}
          </p>
          <div className={styles.segments} style={{gridTemplateColumns: `repeat(${setup.steps.length}, minmax(0, 1fr))`}} aria-hidden="true">
            {setup.steps.map((s) => (
              <i key={s.id} data-state={s.state} />
            ))}
          </div>
        </div>
        {next && next.id !== selected && (
          <Link href={stepHref(next.id)} className={styles.next} data-primary>
            {tr('Continue: {step}', {step: nameOf(next, lang)})}
          </Link>
        )}
        <ol className={styles.stages}>
          {setup.stages.map((st) => {
            const steps = setup.steps.filter((s) => s.stage === st.id);
            const isShown = shown === st.id;
            return (
              <li key={st.id} data-state={st.state}>
                <button type="button" className={styles.stage} data-flat="row" aria-expanded={isShown} onClick={() => setOpen(isShown ? '' : st.id)}>
                  <StateMark state={st.state} />
                  <span className={styles.text}>
                    <b>{nameOf(st, lang)}</b>
                    <span>{stageLine(st.state, steps, setup.steps, lang)}</span>
                  </span>
                  <ChevronIcon size={16} />
                </button>
                {isShown && (
                  <ol className={styles.steps}>
                    {steps.map((s) => (
                      <li key={s.id} data-state={s.state}>
                        <button type="button" className={styles.step} data-flat="row" aria-current={s.id === selected || undefined} onClick={() => onSelect(s.id)}>
                          <StateMark state={s.state} size="small" />
                          <span className={styles.name}>{nameOf(s, lang)}</span>
                          <span className={styles.note}>
                            {s.state === 'running' && s.progress
                              ? tr('{n} of {m}', {n: s.progress.n, m: s.progress.of})
                              : safety.other_firmware?.includes(s.id)
                                ? tr('measured with other firmware')
                                : stateWord(s.state)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ol>
        {safety.firmware_source === 'measured' && (
          <div className={styles.own} data-own="firmware">
            <div className={styles.stage}>
              <StateMark state="ok" />
              <span className={styles.text}>
                <b>{tr('Firmware released')}</b>
                <span>{firmwareSourceText('measured')}</span>
              </span>
            </div>
            {!!setup.firmware?.runs && (
              <button type="button" className={styles.reset} data-flat="tall" onClick={() => setSharing(true)} data-share-result>
                {tr('Share the result')}
              </button>
            )}
          </div>
        )}
        {calibration && (
          <Link href="/calibration" className={styles.stage} data-own="calibration">
            <span className={styles.text}>
              <b>{tr('Calibration drive')}</b>
              <span>{tr('The mower measures its dimensions itself on a drive.')}</span>
            </span>
            <ChevronIcon size={16} />
          </Link>
        )}
        {login && (
          <Offer
            id="login"
            title={tr('Turn on login?')}
            text={tr('Recommended: without a login, any device on your Wi-Fi can control the mower.')}
            skipped={loginSkipped}
            skip={skipLogin}
          />
        )}
        {ssh && !ssh.enabled && (
          <Offer
            id="ssh"
            title={tr('Turn on SSH access?')}
            text={tr('Optional: sign in to the mower from a computer as root.')}
            skipped={sshSkipped}
            skip={skipSsh}
          />
        )}
      </div>
      {methods?.has(RPC.setupExport) && (
        <button type="button" className={styles.reset} data-flat="tall" onClick={() => setReporting(true)} data-setup-report-open>
          {tr('Setup report')}
        </button>
      )}
      {sharing && <FirmwareShare onClose={() => setSharing(false)} />}
      {reporting && <SetupReportShare onClose={() => setReporting(false)} />}
    </section>
  );
}
