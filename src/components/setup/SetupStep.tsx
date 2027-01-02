'use client';

import {LockIcon} from '@/components/icons';
import {useCharger} from '@/hooks/useDock';
import {useMowerStateValue} from '@/hooks/useMowerState';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {stillPreferred} from '@/lib/eggs';
import {reasonSentence} from '@/lib/events';
import {tr} from '@/lib/i18n';
import type {Geometry} from '@/lib/mowerBody';
import {useOsApi} from '@/lib/mowerOs';
import {DOCK_TEST_BLADE_API, RPC} from '@/lib/openmower';
import {useUpdateStatus} from '@/lib/osUpdate';
import {keepScreenOn} from '@/lib/screenOn';
import {
  asked,
  checksOnly,
  currentStep,
  firmwareSourceText,
  firstFirmwareStep,
  held,
  isDone,
  isFirmwareStep,
  isPlatformStep,
  isRelease,
  isSummary,
  keepStep,
  keptHere,
  KEEP_MS,
  letGo,
  moves,
  mowsInStep,
  releasesBlade,
  nameById,
  nameOf,
  measuredFirmware,
  openScreen,
  ownInputs,
  restartsWith,
  runsText,
  safetyDue,
  stepHref,
  unmet,
  words,
  type Blocked,
  type Setup,
  type SetupStep as Step,
} from '@/lib/setup';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Fragment, useEffect, useState} from 'react';
import {ConfirmSheet} from './ConfirmSheet';
import {EmergencyBlock} from './EmergencyBlock';
import {FirmwareShare} from './FirmwareShare';
import {RestartWait} from './RestartWait';
import {SkipSheet} from './SkipSheet';
import {PASSED_MS, StateMark, useMoved, usePassed} from './StateMark';
import {DriveButtons, DriveNotes, DriveParts} from './StepDrive';
import {hasFigure, StepFigure} from './StepFigure';
import {StepInputs} from './StepInputs';
import {StepLines} from './StepLines';
import {StepNtrip} from './StepNtrip';
import {StepParts} from './StepParts';
import {StepPlatform} from './StepPlatform';
import {StepQuestion} from './StepQuestion';
import {ANTENNA_STEP, sizesKind, StepSizes} from './StepSizes';
import {OnStage, StageDoor, useCanStage, useStageMower} from './StepStage';
import {driveAt, sceneOf} from './stepScene';
import {StepUpdates} from './StepUpdates';
import {StepValues} from './StepValues';
import {useStepShow} from './useStepShow';
import styles from './SetupStep.module.css';

export interface StepActions {
  start: (step: string, confirm: string[]) => void;
  answer: (step: string, values: Record<string, unknown>) => void;
  skip: (step: string, reason: string, note: string) => void;
  abort: (step: string) => void;
}

// a step on the stage passed goes on once its green was seen (ms)
const STAGED_MS = 2200;

// the reason to skip a step for now
const LATER = 'later';

// the most steps of the firmware run a note names one by one
const MAX_LINKS = 3;

// what keeps the step from going on, the steps it names linked (needs: those of the firmware run), those skipped apart
function BlockedNote({b, steps, lang}: {b: Blocked; steps: Step[]; lang: string}) {
  const skipped = b.skipped ?? [];
  const due = (b.steps ?? b.needs ?? []).filter((id) => !skipped.includes(id));
  const link = (id: string) => <Link href={stepHref(id)}>{nameById(steps, id, lang)}</Link>;
  // counted: a long list as its count and the first of it
  const links = (label: string, ids: string[], counted = false) =>
    counted && ids.length > MAX_LINKS ? (
      <span className={styles.links} data-list={label} data-count={ids.length}>
        {tr('{n} steps still open, next:', {n: ids.length})} {link(ids[0])}
      </span>
    ) : ids.length > 0 && (
      <span className={styles.links} data-list={label}>
        {tr(label)}{' '}
        {ids.map((id, i) => (
          <Fragment key={id}>
            {i > 0 && ', '}
            {link(id)}
          </Fragment>
        ))}
      </span>
    );
  return (
    <p className={styles.note} data-tone="warn" data-blocked={b.reason}>
      {reasonSentence(b.reason, 'SETUP_BLOCKED', b)}
      {/* only the steps of a firmware run are counted, safety steps still due are always named each */}
      {links('Not passed yet:', due, !b.steps)}
      {links('Skipped:', skipped)}
    </p>
  );
}

// an emergency stop that stands on with no step running: only steps that measure name it (blocked), after the motion sensor
// none may for a while. MowBite OS takes the one of its own checks back within LEFT_MS, and the one of each part of latch
const LEFT_MS = 2000;
function useEmergencyLeft(idle: boolean): boolean {
  return useStood(useMowerStateValue((l) => !!l.state?.emergency) && idle);
}
function useStood(on: boolean): boolean {
  const [stood, setStood] = useState(false);
  if (stood && !on) setStood(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setStood(true), LEFT_MS);
    return () => clearTimeout(timer);
  }, [on]);
  return on && stood;
}

// One step: where it is in its stage, what to do, its parts and values, what keeps it from going on, and its buttons
export function SetupStep(props: {
  setup: Setup;
  step: Step;
  lang: string;
  sizes: Geometry | null;
  onSizes: (g: Geometry) => void;
  busy: boolean;
  error: string | null;
  act: StepActions;
}) {
  const {setup, step, lang, busy, act} = props;
  const [sheet, setSheet] = useState<'confirm' | 'skip' | 'share' | null>(null);
  const w = words(step.texts, lang);
  const heading = `step-${step.id}`;
  const named = step.blocked.some((b) => b.reason === 'EMERGENCY');
  const between = named && step.check === 'latch' && step.state === 'running';
  const stands = useStood(between);
  const waits = between ? stands : named;
  const left = useEmergencyLeft(!setup.steps.some((s) => s.state === 'running'));
  // an emergency the restart under way doesn't wait for isn't the user's to reset
  const through = useMowerStateValue((l) => restartsWith(l.state?.emergency_reason)) && setup.restart_pending;
  const emergency = (waits || left) && !through;
  // the part under way says itself that its input has to be let go of
  const now = letGo(step);
  const others = step.blocked.filter((b) => b.reason !== 'EMERGENCY' && !(now && b.reason === 'INPUT_ACTIVE'));
  const running = step.state === 'running';
  const done = isDone(step.state);
  const needs = step.state === 'locked' ? unmet(step.needs, setup.steps) : [];
  // repeating a passed safety step while the lock is open: failing it closes the lock again
  const risky = !!step.safety && step.state === 'ok' && setup.safety.open;
  // the firmware measurement: its state, where its runs begin, and its last step, which releases the firmware
  const fw = isFirmwareStep(step) ? setup.firmware : undefined;
  const first = fw ? firstFirmwareStep(setup) : undefined;
  const release = isRelease(step);
  // a release that writes nothing is named for what it does
  const checks = checksOnly(setup, step);
  // the release restarts the OS only where it writes: firmware the driver doesn't know, on the last run needed
  const writes = release && step.restart;
  // the first start of the measurement allows the blade of its stage and restarts the OS, the run begins with the next start
  const bladeFirst = first?.id === step.id && !release && !running && step.restart;
  const restarting = step.restart && setup.restart_pending;
  const start = () => (step.confirm.length || moves(step.motion) || risky || release ? setSheet('confirm') : act.start(step.id, []));
  // cancelled here: kept alive no longer, also when the mower never got the cancel. a new run is kept again
  const [cancelled, setCancelled] = useState(false);
  if (cancelled && !running) setCancelled(false);
  // only the run started from this page is kept going
  const kept = running && moves(step.motion) && !cancelled && keptHere(step);
  useEffect(() => {
    if (!kept) return;
    // only while the page is seen: a phone put away or a closed tab lets the step end and the wheels stop
    const keep = () =>
      document.visibilityState === 'visible' &&
      keepStep(step.id)
        // a screen that times out would end the step like a phone put away. let go of without the mower's answer
        .then((a) => a.running && keepScreenOn())
        .catch(() => {});
    keep();
    const timer = setInterval(keep, KEEP_MS);
    return () => clearInterval(timer);
  }, [kept, step.id]);
  const r = step.result;
  // the run passed, but after one that failed more have to pass in a row: the measurement begins again from its first step
  const again = release && r?.reason === 'RUN_AGAIN' && step.state !== 'ok';
  const releases = releasesBlade(step);
  const released = isSummary(step) && step.state === 'ok' && setup.safety.open;
  const releaseMoved = useMoved(released);
  const canStart = step.start && !running && step.state !== 'locked' && !again;
  const passed = usePassed(step.state);
  // what's done right in the step instead of on a page of its own
  const methods = useRpcMethods();
  const api = useOsApi();
  const ntrip = step.open === 'ntrip' && !done && !!methods?.has(RPC.ntripSet);
  // (without a word about the blade it isn't started from here)
  const drives = mowsInStep(step) && (step.open === 'mow' || api >= DOCK_TEST_BLADE_API);
  const drivesNow = drives && !done && step.state !== 'locked';
  const sized = methods?.has(RPC.geometrySet) && step.state !== 'locked' ? sizesKind(step, props.sizes, passed) : null;
  const mower = useStageMower();
  const canStage = useCanStage();
  const [given, setGiven] = useState<Record<string, unknown>>({});
  const driven = useMowerStateValue((l) => (drives ? l.state : null));
  const drive = driveAt(driven?.current_state, useCharger(driven));
  const [field, setField] = useState<string | null>(null);
  const bits = useMowerStateValue((l) => (l.state?.emergency ? (l.state.emergency_reason ?? 0) : 0));
  const scene = canStage ? sceneOf(step, mower, {restarts: restarting, given, field, steps: setup.steps, drive, emergency: bits}) : null;
  const platform = isPlatformStep(step);
  const updates = step.open === 'updates' && !!methods?.has(RPC.updateStartAll);
  const staged = !!sized || !!scene || ((platform || updates) && canStage);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const installing = !!useUpdateStatus()?.status.chain?.running && updates;
  const opens = !done && !ntrip && !drives && !sized && !updates ? openScreen(step) : null;
  const advanced = step.inputs.filter((i) => i.advanced);
  const questions = asked(step);
  const show = useStepShow(step, passed);
  const figure = emergency ? <EmergencyBlock /> : platform || sized || scene || updates || !(show || hasFigure(step, props.sizes)) ? null : <StepFigure step={step} sizes={props.sizes} show={show} />;
  // while the model shows what to do, the parts come first
  const partsFirst = running && (!!show || (!!scene && step.parts.length > 0));
  const answer = (values: Record<string, unknown>) => act.answer(step.id, values);
  const router = useRouter();
  const current = currentStep(setup);
  const next = done && current?.id !== step.id ? current : undefined;
  const goTo = passed && !isSummary(step) ? next?.id : undefined;
  useEffect(() => {
    if (!goTo) return;
    const timer = setTimeout(() => router.push(stepHref(goTo)), staged ? STAGED_MS : PASSED_MS);
    // a touch or a key on the page keeps the step open
    const stay = () => clearTimeout(timer);
    document.addEventListener('pointerdown', stay, true);
    document.addEventListener('keydown', stay, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', stay, true);
      document.removeEventListener('keydown', stay, true);
    };
  }, [goTo, router, staged]);
  // what was typed in is gone or done once it's saved, the stage and the tick are over it
  const savedBelow = passed && (sized === 'body' || (step.open === 'ntrip' && !!scene));
  // (a check without parts to follow plays on the stage alone)
  const playsAbove = running && !!scene && !partsFirst;
  useEffect(() => {
    if (savedBelow || playsAbove) window.scrollTo({top: 0, behavior: stillPreferred() ? 'instant' : 'smooth'});
  }, [savedBelow, playsAbove]);
  const verdict = passed && !released && (
    <div className={styles.result} data-result="passed">
      <div className={styles.verdict}>
        <StateMark state="ok" size="big" />
        <p>
          <b>{tr('Passed')}</b>
          {goTo && next && <span>{tr('Next: {step}', {step: nameOf(next, lang)})}</span>}
        </p>
      </div>
    </div>
  );
  const failure = r && !r.ok && r.reason && !again && !running && (
    <div className={styles.result} data-result="failed">
      <div className={styles.verdict}>
        <StateMark state="failed" size="big" />
        <p>
          <b>{tr('Not passed')}</b>
          {r.attempt > 0 && <span>{tr('Attempt {n}', {n: r.attempt})}</span>}
        </p>
      </div>
      <p className={styles.reason}>{reasonSentence(r.reason, 'SETUP_STEP', {check: step.check, step: step.id})}</p>
      {w.fix && (
        <div className={styles.fix}>
          <h3>{tr('How to fix it')}</h3>
          <p>{w.fix}</p>
        </div>
      )}
    </div>
  );
  // the blade's long help would push it behind the buttons
  const verdictFirst = step.check === 'blade' && !!(verdict || failure);
  // (the many fields of the dimensions would too)
  const verdictLast = !!sized && sized !== 'body';
  // with that as its only reason there's nothing to ask
  const later = step.skip_reasons.length === 1 && step.skip_reasons[0].id === LATER;
  const skip = step.skippable && !done && !running && !installing && (
    <button type="button" className={styles.button} disabled={busy} onClick={() => (later ? act.skip(step.id, LATER, '') : setSheet('skip'))}>
      {tr(later ? 'Later' : 'Skip')}
    </button>
  );
  return (
    <section className={styles.step} data-state={step.state} data-step={step.id} data-skippable={step.skippable || undefined} data-free-text aria-labelledby={heading}>
      <div className={styles.body}>
        {questions.length > 0 && (
          <div className={styles.asked}>
            {step.ask && (
              <p className={styles.note} data-asked-line={step.ask.line}>
                {tr(step.ask.active_high ? '{part}: seen on line {line}, it switches high' : '{part}: seen on line {line}, it switches low', {
                  part: nameById(step.parts, step.ask.part, lang),
                  line: step.ask.line,
                })}
              </p>
            )}
            {questions.map((i) => (
              <StepQuestion key={i.name} input={i} staged={!!scene} endsAt={step.ends_at} lang={lang} busy={busy} onAnswer={answer} />
            ))}
          </div>
        )}
        {(figure || restarting) && (
          <div className={styles.visual}>
            {figure}
            {restarting && !emergency && <RestartWait again={releases || bladeFirst} />}
          </div>
        )}
        <div className={styles.content} data-held={(waits && !through) || undefined}>
          <div className={styles.lead}>
            <h2 id={heading}>{checks ? tr('Finish the check') : w.name || step.id}</h2>
            {safetyDue(step) ? (
              <p data-due>{tr('Not all checks passed yet')}</p>
            ) : checks ? (
              <p data-checks-only>{tr('Checks the run, the firmware is known already.')}</p>
            ) : (
              !partsFirst && !verdictFirst && w.help && <p>{w.help}</p>
            )}
          </div>
          {verdictFirst && (
            <>
              {verdict}
              {failure}
              {w.help && <p className={styles.after}>{w.help}</p>}
            </>
          )}
          {/* why it doesn't start, in view with the start on the phone */}
          {needs.length > 0 && (
            <p className={styles.note}>
              {tr('First: {steps}', {steps: needs.map((n) => nameById(setup.steps, n, lang)).join(', ')})}
            </p>
          )}
          {others.map((b) => (
            <BlockedNote key={b.reason} b={b} steps={setup.steps} lang={lang} />
          ))}
          {first?.id === step.id && !done && (
            <p className={styles.note} data-firmware-intro>
              {tr(
                "Measure with the rear of the mower propped up, its wheels free, the blade disc taken off and a hand on STOP. A run is every step of this stage in order. A handling mistake doesn't count against the firmware; after the third one at the same part the run starts over.",
              )}
            </p>
          )}
          {fw && (first?.id === step.id || release) && (
            <p className={styles.note} data-firmware={setup.safety.firmware_source || undefined}>
              {firmwareSourceText(setup.safety.firmware_source)}
              <span className={styles.count} data-runs>
                {runsText(fw)}
              </span>
            </p>
          )}
          {released && (
            <div className={styles.released} data-released data-moved={releaseMoved || undefined}>
              <span className={styles.seal} aria-hidden="true">
                <LockIcon open size={26} />
                <svg className={styles.tick} viewBox="0 0 24 24">
                  <path d="M6 12.5l4 4 8-9" />
                </svg>
              </span>
              <p>
                <b>{tr('Mower released')}</b>
                <span>{tr('Every safety check passed, it may drive and mow by itself now')}</span>
              </p>
            </div>
          )}
          {!verdictLast && !verdictFirst && verdict}
          {again && (
            <div className={styles.result} data-result="again">
              <div className={styles.verdict}>
                <StateMark state="open" size="big" />
                <p>
                  <b>{tr('One more run')}</b>
                  {fw && <span>{runsText(fw)}</span>}
                </p>
              </div>
              <p className={styles.reason}>
                {tr('This run passed. Because an earlier one failed, another one has to pass in a row: start the measurement again from its first step.')}
              </p>
            </div>
          )}
          {!verdictFirst && failure}
          {!running && !done && (step.check === 'hardware' || writes) && (
            <p className={styles.note} data-restarts>
              {tr('MowBite OS restarts for it. The app reconnects by itself.')}
            </p>
          )}
          {(releases || bladeFirst) && !setup.restart_pending && (
            <p className={styles.note} data-releases>
              {tr('At the first start the blade is released and MowBite OS restarts; then tap Start again.')}
            </p>
          )}
          {ntrip && <StepNtrip />}
          {/* (the emergency stop is shown in place of it) */}
          <StageDoor closed={emergency}>
            {platform && <StepPlatform setup={setup} lang={lang} passed={step.state === 'ok'} slot={slot} />}
            {scene && <OnStage scene={{...scene, endsAt: running && !questions.length ? step.ends_at : null, progress: running ? step.progress : null}} />}
            {sized && <StepSizes kind={sized} ownAntenna={setup.steps.some((s) => s.id === ANTENNA_STEP)} geo={props.sizes} onGeo={props.onSizes} done={done} busy={busy} slot={slot} />}
          </StageDoor>
          {/* (what's shown of the sizes stays where it is) */}
          {verdictLast && verdict}
          {updates && <StepUpdates done={done} busy={busy} slot={slot} />}
          {drivesNow && <DriveNotes />}
          {drives && (!done || passed) && <DriveParts passed={passed} lang={lang} />}
          <StepParts parts={step.parts} now={now} said={w.help} follow={partsFirst} staged={!!scene} asks={questions.length > 0} lang={lang} />
          {partsFirst && w.help && <p className={styles.after}>{w.help}</p>}
          {/* the release's runs stand in its counter line */}
          <StepValues values={release ? step.values.filter((v) => v.id !== 'runs') : step.values} lang={lang} />
          <StepInputs inputs={ownInputs(step)} said={w} heading={heading} lang={lang} busy={busy} saved={step.state === 'ok'} onAnswer={answer} onGiven={setGiven} onField={setField} />
          <StepLines lines={step.lines} />
          {step.state === 'ok' && advanced.length > 0 && (
            <details className={styles.advanced}>
              <summary>{tr('Advanced')}</summary>
              <StepInputs key="advanced" inputs={advanced} lang={lang} busy={busy} onAnswer={answer} />
            </details>
          )}
          {r?.skip && (
            <p className={styles.note} data-result="skipped">
              {tr('Skipped: {why}', {why: nameById(step.skip_reasons, r.skip, lang)})}
              {r.note && ` (${r.note})`}
            </p>
          )}
          {props.error && (
            <p className={styles.note} data-tone="bad" role="alert">
              {props.error}
            </p>
          )}
        </div>
      </div>
      <div className={styles.dock}>
        {next && (
          <Link href={stepHref(next.id)} className={styles.button} data-primary data-next>
            {tr('Continue: {step}', {step: nameOf(next, lang)})}
          </Link>
        )}
        {again && first && (
          <Link href={stepHref(first.id)} className={styles.button} data-primary data-again>
            {tr('Start the measurement again')}
          </Link>
        )}
        {release && (fw?.runs ?? 0) > 0 && !running && (
          <button type="button" className={styles.button} onClick={() => setSheet('share')} data-share-result>
            {tr('Share the result')}
          </button>
        )}
        {(platform || sized || updates) && <div ref={setSlot} className={styles.slot} />}
        {opens && (
          <Link href={opens.href} className={styles.button} data-primary={!canStart || undefined}>
            {tr(opens.label)}
          </Link>
        )}
        {canStart && (
          <button type="button" className={styles.button} data-primary={!next || undefined} disabled={busy || held(step) || setup.restart_pending} onClick={start}>
            {step.state === 'open' && !r ? tr('Start') : tr('Repeat')}
          </button>
        )}
        {running && !restarting && (
          <button type="button" className={styles.button} onClick={() => {
              setCancelled(true);
              act.abort(step.id);
            }}
          >
            {tr('Cancel')}
          </button>
        )}
        {drivesNow ? <DriveButtons>{skip}</DriveButtons> : skip}
      </div>
      {sheet === 'confirm' && (
        <ConfirmSheet
          step={step}
          steps={setup.steps}
          lang={lang}
          busy={busy}
          risky={risky}
          release={
            release ? {writes, known: checks, firmware: measuredFirmware(setup), needed: fw?.needed ?? 2} : undefined
          }
          onClose={() => setSheet(null)}
          onStart={(confirm) => {
            setSheet(null);
            act.start(step.id, confirm);
          }}
        />
      )}
      {sheet === 'share' && <FirmwareShare onClose={() => setSheet(null)} />}
      {sheet === 'skip' && (
        <SkipSheet
          step={step}
          lang={lang}
          busy={busy}
          onClose={() => setSheet(null)}
          onSkip={(reason, note) => {
            setSheet(null);
            act.skip(step.id, reason, note);
          }}
        />
      )}
    </section>
  );
}
