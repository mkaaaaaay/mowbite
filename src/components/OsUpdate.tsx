'use client';

import {useAway} from '@/hooks/useAway';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {useSetup} from '@/hooks/useSetup';
import {safetyFailed} from '@/lib/setup';
import {clock, nearClock, numericDay, numericDayClock} from '@/lib/dates';
import {boardName, lockWays, offers, testFirmware, useFirmware, writeFirmware} from '@/lib/firmware';
import {kernelMissing, trialWay, useHost, useHostOnline, useHostTrial} from '@/lib/hostOs';
import {tr, useLang} from '@/lib/i18n';
import {useOsUpdatePath} from '@/lib/mowerOs';
import {pageFromMower} from '@/lib/mowers';
import {isApp} from '@/lib/native';
import {RPC, UPDATE_GATED} from '@/lib/openmower';
import {useGoingOff} from '@/lib/powerOff';
import {
  abortUpdate,
  apiMisfit,
  appTooOld,
  asSystem,
  askUpdateStatus,
  checkUpdates,
  FELL_BACK,
  goingBack,
  INSTALLER,
  loadNews,
  lostText,
  makersKernel,
  netLook,
  newsLines,
  nextByItself,
  partsOf,
  partVersion,
  rollBack,
  runSteps,
  runTarget,
  runsByItself,
  setAutoUpdate,
  setChannel,
  shortRevision,
  startUpdate,
  updating,
  useUpdateStatus,
  versionInText,
  versionLabel,
  versionName,
  wentBackByHand,
  withoutJobWait,
  type Auto,
  type Available,
  type Channel,
  type Component,
  type News,
  type Origin,
  type Step,
  type System,
  type UpdateOpts,
  type UpdateStatus,
  type Version,
} from '@/lib/osUpdate';
import {answerError} from '@/lib/rpcText';
import {APP_VERSION, COUNT_TEXT, FROM_STORE, loadCount, saveCount} from '@/lib/updates';
import {useEffect, useRef, useState} from 'react';
import SelectField from './SelectField';
import shared from './AutoUpdate.module.css';
import Crashes from './Crashes';
import styles from './OsUpdate.module.css';
import {SwitchLine} from './Switch';
import {FirmwareCard, FirmwareLocked, FirmwareRun} from './Firmware';
import {Ask, Bar, CancelRow, GATE_STEP, GATE_WAIT, GateNote, HOUR, Head, Note, ONLY_HERE, PART_TEXT, RIGHT_AWAY, ReloadNote, RunHead, SYSTEM_TEXT, SafetyFailedNote, Steps, canceledText, countText, lastText, updatedText, why} from './updateParts';

// what each part's update asks of the mower. A part a newer MowBite OS adds has none
const HINTS: Record<string, string> = {
  os: 'The mower has to be ready in the dock for this. MowBite OS restarts, that takes a few minutes.',
  planner: 'The mower has to be ready in the dock for this, MowBite OS restarts. A mow that has started is finished first.',
  app: RIGHT_AWAY,
  base: ONLY_HERE,
  kernel: ONLY_HERE,
  host: "Works right away, the mower doesn't have to be in the dock. The updater doesn't answer for a few seconds then.",
};

// a step of an update: still to come or going on, and once it's done
const STEPS: Record<Step, {label: string; title: string; done?: string}> = {
  verifying: {label: 'Checking the update', title: 'Checked', done: 'Source and signature are correct.'},
  unpacking: {label: 'Unpacking', title: 'Unpacked'},
  waiting_gate: GATE_STEP,
  switching: {label: 'Switching', title: 'Switched'},
  checking: {label: 'Check', title: 'Check'},
};

// the app is older than a version needs: which one to update first, by where this one comes from
function appFirst(min: string): string {
  const vars = {min, v: APP_VERSION};
  if (isApp())
    return FROM_STORE
      ? tr('Needs MowBite {min} or newer, this app is {v}. Update it in the Play Store first.', vars)
      : tr('Needs MowBite {min} or newer, this app is {v}. Update it under "This app" first.', vars);
  return pageFromMower()
    ? tr('Needs MowBite {min} or newer, this page is {v}. Update the MowBite App first.', vars)
    : tr('Needs MowBite {min} or newer, this page is {v}. Update the MowBite it comes from first.', vars);
}

// how the last update ended when it didn't go through, in a box
function Result({last, name, type}: {last: {result: string; reason: string | null; t: number}; name: string; type?: string}) {
  const box = (look: string, title: string, more?: string) => (
    <Note look={look} title={title}>
      {last.reason && why(last.reason, type, last)}
      {more && ` ${more}`}
      <small>{nearClock(last.t)}</small>
    </Note>
  );
  if (last.result === 'rolled_back')
    return box(shared.error, tr('{name}: update rolled back', {name}), tr("You don't have to do anything, it runs as before."));
  if (last.result === 'failed') return box(shared.error, tr('{name}: update failed', {name}));
  if (last.result === 'refused') return box(shared.warn, tr('{name}: update not installed', {name}), tr('Everything stays as it is.'));
  return null;
}

// only the planner's update goes on without the end of an open mow (reset_jobs)
const canSkipJob = (s: UpdateStatus) => s.reason === 'JOB_OPEN' && s.component === 'planner';

// the mark of a part: held back and how, something new, just updated or up to date
function tagOf(a: Available | null, fresh: boolean, installed: boolean): {text: string; look: string} {
  const b = a?.blocked;
  if (b) return {text: b.result === 'rolled_back' ? tr('Rolled back') : b.result === 'failed' ? tr('Failed') : tr('Held back'), look: shared.badgeBad};
  if (a) return {text: tr('Update available'), look: shared.badgeNew};
  if (!installed) return {text: tr('Not installed'), look: ''};
  return fresh ? {text: tr('Just updated'), look: shared.badgeNew} : {text: tr('Up to date'), look: ''};
}

// the update going on: its steps, why it waits, and the way out while there is one
function Running({
  s,
  c,
  busy,
  onAbort,
  onSkipJob,
}: {
  s: UpdateStatus;
  c: Component;
  busy: boolean;
  onAbort: () => void;
  onSkipJob: () => void;
}) {
  const {steps, now} = runSteps(s);
  const back = goingBack(s);
  const target = runTarget(s);
  const gated = steps.includes('waiting_gate');
  const switched = s.phase === 'switching' || s.phase === 'checking';
  const held = s.phase === 'waiting_gate' && !!s.reason;
  const system = asSystem(c);

  const detail = (step: Step) => {
    if (step === 'waiting_gate' && held)
      return (
        <>
          <GateNote reason={s.reason!} fields={s}>
            {canSkipJob(s) && tr("The update continues once the mow is finished. You can also install it right away, then the started area begins again at the next mow.")}
          </GateNote>
          <small>
            {tr(
              runsByItself(s)
                ? 'The update waits 30 minutes at most and never past the time window. After that it stops, everything stays as it is and it tries again the next night.'
                : GATE_WAIT,
            )}
          </small>
        </>
      );
    if ((step === 'verifying' || step === 'unpacking') && typeof s.percent === 'number') {
      const mb = typeof s.bytes === 'number' ? ` · ${tr(step === 'verifying' ? '{mb} MB copied' : '{mb} MB unpacked', {mb: Math.round(s.bytes / 1e6)})}` : '';
      return <Bar label={tr(STEPS[step].label)} pct={s.percent} detail={`${s.percent} %${mb}`} />;
    }
    if (step === 'switching' && system) return back ? null : <small>{tr(SYSTEM_TEXT[system.id].switching)}</small>;
    if (step === 'switching' && gated) return <small>{tr("MowBite OS restarts. The mower stays in the dock, the app's displays freeze until then.")}</small>;
    if (step === 'checking')
      return (
        <>
          <Bar label={tr(STEPS[step].label)} pct={s.percent ?? null} detail={typeof s.percent === 'number' ? `${s.percent} %` : ''} />
          <small>
            {system && !back
              ? tr(SYSTEM_TEXT[system.id].checking, {min: Math.round(system.times.check_s / 60)})
              : c.id === 'host'
                ? tr('The new version has to run for a minute, then it stays. Otherwise the host goes back to the previous one by itself.')
                : tr('The mower checks whether the new version runs properly.')}
          </small>
        </>
      );
    return null;
  };

  return (
    <div className={styles.run} data-update={c.id}>
      <RunHead name={c.name} back={back} sub={target && tr('to {v}', {v: versionLabel(target)})} />
      <Steps
        steps={steps.map((step, i) => ({
          key: step,
          label: tr(STEPS[step].label),
          title: tr(STEPS[step].title),
          more: i < now ? STEPS[step].done && <small>{tr(STEPS[step].done!)}</small> : detail(step),
        }))}
        now={now}
        held={held}
      />
      {/* (the restart into another system says itself what to do: SystemRestart) */}
      {switched && gated && !system?.restart && (
        <Note look={styles.info} title={tr("Don't do anything now, don't turn the mower off.")}>
          {tr("Canceling isn't possible from here on. If the new version doesn't run properly, the mower goes back to the previous one by itself.")}
        </Note>
      )}
      {switched && c.id === 'host' && (
        <Note look={styles.info} title={tr('The host is restarting.')}>
          {tr("For a few seconds nothing arrives here. That's not an error, the mower drives and mows on as usual.")}
        </Note>
      )}
      {held && canSkipJob(s) && (
        <button className={shared.control} disabled={busy} onClick={onSkipJob}>
          {tr("Don't wait for the mow")}
        </button>
      )}
      {!switched && (
        <>
          <CancelRow busy={busy} onAbort={onAbort} />
          <span className={shared.dim}>{tr('You can cancel until the switch.')}</span>
        </>
      )}
    </div>
  );
}

// what another kernel or base system asks of the mower and what may happen, in the question before it
function SystemAsked({of, back}: {of: System; back?: boolean}) {
  const away = useAway();
  const off = back ? of.previousOff : [];
  const lost = lostText(off);
  return (
    <>
      <p>{tr('The mower has to be charging in the dock for this, and no mowing job can be active or paused.')}</p>
      <p>{tr('The mower restarts for this and is back in about {s} s. Until then the app has no connection.', {s: of.times.expected_s})}</p>
      {!back && of.id === 'base' && (
        <p>{tr("Leave the mower in the dock and don't turn it off until the update is finished. Preparing it takes a few minutes, and the check after the restart takes up to {min} minutes.", {
            min: Math.round(of.times.check_s / 60),
          })}</p>
      )}
      {!back && <p>{tr(SYSTEM_TEXT[of.id].fallsBack)}</p>}
      {of.id === 'base' && <p>{tr('The map, settings, Wi-Fi, and login stay as they are.')}</p>}
      {!back && of.vendorExit && (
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

// after the version of a kernel of the maker's
const FromMaker = ({id, v}: {id: string; v: Version}) =>
  makersKernel(id, v) && <small className={shared.dim}>{` ${tr('from the manufacturer')}`}</small>;

// what an update brings, release by release: asked for once it's opened, and again for another update
function WhatsNew({id, revision}: {id: string; revision: string}) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [told, setTold] = useState<{revision: string; news: News[]; error?: string} | null>(null);
  const got = told?.revision === revision ? told : null;
  const asking = open && !got;
  useEffect(() => {
    if (!asking) return;
    let stop = false;
    loadNews(id, revision).then(
      (news) => !stop && news && setTold({revision, news}),
      (e) => !stop && setTold({revision, news: [], error: answerError(e)}),
    );
    return () => {
      stop = true;
    };
  }, [asking, id, revision]);
  if (got && !got.error && !got.news.length) return null;
  const toggle = () => {
    // without an answer it's asked again the next time
    if (got?.error) setTold(null);
    setOpen(!open);
  };
  return (
    <>
      <button className={styles.more} data-flat data-fold aria-expanded={open} onClick={toggle}>
        {tr("What's new")}
      </button>
      {open && (
        <div className={styles.news} data-news>
          {!got && <span className={shared.dim}>{tr('loading…')}</span>}
          {got?.error && <span className={styles.failed}>{got.error}</span>}
          {got?.news.map((n) => (
            <div key={n.revision}>
              <b>{versionLabel(n)}</b>
              <ul>
                {newsLines(n, lang).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// one part of the software on the mower: what runs, what's new, updating it, and in the details the way back
function Part({
  c,
  fresh,
  locked,
  off,
  onStart,
  onBack,
  checkFailed,
  told,
}: {
  c: Component;
  // its update went through within the last hour
  fresh: boolean;
  // nothing can be started now
  locked: boolean;
  // another part updates, this one only shows what runs
  off: boolean;
  onStart: (opts?: UpdateOpts & {revision?: string}) => void;
  onBack: (opts: UpdateOpts) => void;
  // a safety step failed and closed the lock (setup.get safety.why)
  checkFailed: boolean;
  // the reason the box of the last update says above, not said again here
  told: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState<'back' | 'install' | null>(null);
  const [resetJobs, setResetJobs] = useState(false);
  const {available: a, running, previous} = c;
  const toMakers = !!previous && makersKernel(c.id, previous);
  const blocked = a?.blocked ?? null;
  const system = asSystem(c);
  const tooOld = appTooOld(a);
  const misfit = apiMisfit(a);
  // the mower runs another version of the app than this page shows
  const reload = c.id === 'app' && pageFromMower() && !!running?.version && running.version !== APP_VERSION;

  const tag = tagOf(a, fresh, !!running);
  const text = PART_TEXT[c.id];
  const hint = HINTS[c.id];
  const install = tr(blocked ? 'Install anyway' : 'Update');
  const answer = (go?: () => void) => () => {
    setAsk(null);
    go?.();
  };

  const head = (
    <Head name={c.name} tag={tag} text={off ? undefined : text}>
      <span>{tr('Runs')}</span>
      <span>
        {!running
          ? tr('nothing yet')
          : c.source === 'bundled'
            ? tr('{v}, came with MowBite OS', {v: running.version ?? versionLabel(running)})
            : versionLabel(running)}
        {running && <FromMaker id={c.id} v={running} />}
      </span>
      {a && (
        <>
          <span>{tr('New')}</span>
          <span>
            {blocked ? versionLabel(a) : <b>{versionLabel(a)}</b>}
            {a.from === 'net' && <small className={shared.dim}>{` ${tr('from the net')}`}</small>}
          </span>
        </>
      )}
    </Head>
  );
  // (it can't be changed while another one updates)
  if (off)
    return (
      <article className={[shared.part, styles.off].join(' ')} data-part={c.id}>
        {head}
      </article>
    );

  return (
    <article className={shared.part} data-part={c.id}>
      {head}
      {/* (OLD_SERIAL: what MowBite OS brings is as new or newer) */}
      {c.own_skipped && c.own_skipped.reason !== 'OLD_SERIAL' && (
        <div className={shared.warn}>
          {tr("Your own version ({rev}) isn't used.", {rev: shortRevision(c.own_skipped.revision)})} {why(c.own_skipped.reason)}{' '}
          {tr('The one that came with MowBite OS is running.')}
        </div>
      )}
      {reload && <ReloadNote v={running.version!} page={APP_VERSION} />}
      {system?.fallback && (
        <Note look={shared.warn} title={tr(SYSTEM_TEXT[system.id].fellBack)}>
          {why(system.fallback.reason, system.id === 'base' ? 'BASE_FELL_BACK' : 'KERNEL_FALLBACK')}
          <small>{[system.id === 'kernel' && system.fallback.revision, nearClock(system.fallback.t)].filter(Boolean).join(' · ')}</small>
        </Note>
      )}
      {blocked && system && (
        <div className={shared.warn}>
          {blocked.reason === FELL_BACK[system.id]
            ? tr('The mower has already rolled back from this version once.')
            : why(blocked.reason, 'UPDATE', {component: system.id})}
        </div>
      )}
      {blocked && !system && (
        <div className={shared.warn}>
          {blocked.reason === 'ROLLED_BACK_BY_HAND'
            ? `${why(blocked.reason)}${blocked.result ? ` ${tr('A newer one is.')}` : ''}`
            : `${blocked.result ? tr("This version is no longer installed automatically, a newer one is.") : tr("This version isn't installed automatically.")}${blocked.reason === told ? '' : ` ${why(blocked.reason)}`}`}
        </div>
      )}
      {a && tooOld && <div className={shared.warn}>{appFirst(a.min_app!)}</div>}
      {a && !tooOld && misfit && (
        <div className={shared.warn}>
          {misfit === 'OS_TOO_OLD'
            ? why(misfit)
            : tr("This app ({v}) doesn't match the interface of this version. After the update the mower shows the app that comes with MowBite OS until you update this app too.", {v: APP_VERSION})}
        </div>
      )}
      {a && !blocked && !tooOld && hint && <span className={shared.dim}>{tr(hint)}</span>}
      {a?.news && <WhatsNew id={c.id} revision={a.revision} />}
      {a && ask !== 'install' && (
        <button
          className={shared.control}
          data-primary={!blocked || undefined}
          disabled={locked || tooOld}
          onClick={() => (blocked || system ? setAsk('install') : onStart())}
        >
          {install}
        </button>
      )}
      {a && ask === 'install' && (
        <Ask
          title={tr(blocked ? 'Install {what} anyway?' : 'Install {what}?', {what: partVersion(c.name, a)})}
          yes={install}
          locked={locked}
          onYes={answer(() => onStart({revision: a.revision, ...(system && {confirm: true})}))}
          onNo={answer()}
        >
          {system ? <SystemAsked of={system} /> : <p>{tr("If it doesn't run properly, the mower goes back to the previous version by itself.")}</p>}
        </Ask>
      )}

      <button className={styles.more} data-flat data-fold aria-expanded={open} onClick={() => setOpen(!open)}>
        {tr('Details and the previous version')}
      </button>
      {open && running && (
        <>
          <div className={styles.facts}>
            {c.installed_at !== null && (
              <>
                <span>{tr('Installed')}</span>
                <span>{numericDayClock(c.installed_at)}</span>
              </>
            )}
            {/* (a kernel is called by it, the base system of the installer has none) */}
            {running.version !== running.revision && running.revision !== INSTALLER && (
              <>
                <span>{tr('Revision')}</span>
                <span>{shortRevision(running.revision)}</span>
              </>
            )}
            {previous && (
              <>
                <span>{tr('Previous version')}</span>
                <span>
                  {versionLabel(previous)}
                  <FromMaker id={c.id} v={previous} />
                </span>
              </>
            )}
          </div>
          {c.crashes_since_install > 0 && <Crashes part={c} />}
          {!previous && <span className={shared.dim}>{why('NO_PREVIOUS', 'UPDATE_REFUSED')}</span>}
          {previous && ask !== 'back' && (
            <>
              <span className={shared.dim}>
                {toMakers
                  ? tr("Something wrong since the last update? Go back to the manufacturer's kernel.")
                  : tr('Something wrong since the last update? Go back to {v}.', {v: versionInText(previous)})}
              </span>
              <button className={shared.control} disabled={locked} onClick={() => setAsk('back')}>
                {tr('Back to the previous version')}
              </button>
            </>
          )}
          {previous && ask === 'back' && (
            <Ask
              title={toMakers ? tr("Back to the manufacturer's kernel?") : tr('Back to {what}?', {what: partVersion(c.name, previous)})}
              yes={toMakers ? tr("Back to the manufacturer's kernel") : tr('Back to {v}', {v: versionName(previous)})}
              locked={locked}
              onYes={answer(() => onBack({...(resetJobs && {reset_jobs: true}), ...(system && {confirm: true})}))}
              onNo={answer()}
            >
              {c.id === 'os' && checkFailed && (
                // an OS before the lock could be taken back (api 45) opens it again by the date kept by hand
                <SafetyFailedNote />
              )}
              {system ? (
                <SystemAsked of={system} back />
              ) : (
                <>
                  {UPDATE_GATED.includes(c.id) && (
                    <p>
                      {tr('The mower has to be ready in the dock for this.')}
                      {c.id === 'planner' && ` ${tr('A mow that has started is finished first.')}`}
                    </p>
                  )}
                  {c.id === 'planner' && (
                    <label className={shared.check}>
                      <input type="checkbox" checked={resetJobs} onChange={(e) => setResetJobs(e.target.checked)} />
                      <span>{tr("Don't wait for the mow. The started area begins again afterward.")}</span>
                    </label>
                  )}
                  <p>
                    {running.version || !running.date
                      ? tr("{v} won't be installed automatically afterward. You can reinstall it here at any time.", {v: versionName(running)})
                      : tr("The version of {day} won't be installed automatically afterward. You can reinstall it here at any time.", {day: numericDay(running.date)})}
                  </p>
                </>
              )}
            </Ask>
          )}
        </>
      )}
    </article>
  );
}

// the release index on the net: stable releases only or previews too, and how the last look at it went
function Net({origin, canPick, locked, onPick}: {origin: Origin; canPick: boolean; locked: boolean; onPick: (c: Channel) => void}) {
  const look = netLook(origin);
  return (
    <div className={shared.part} data-net>
      <span className={shared.name}>{tr('Updates from the net')}</span>
      {canPick && (
        <SelectField
          title={tr('Channel')}
          className={shared.control}
          value={origin.channel}
          disabled={locked}
          onChange={(e) => onPick(e.target.value as Channel)}
        >
          <option value="stable">{tr('Stable only')}</option>
          <option value="preview">{tr('Previews too')}</option>
        </SelectField>
      )}
      <span className={look.bad ? shared.warn : shared.dim} title={origin.message ?? undefined}>
        {look.text}
        {look.at !== undefined && <small>{` ${nearClock(look.at)}`}</small>}
      </span>
      <span className={shared.dim}>
        {tr('The mower checks now and then and whenever you check, and only downloads updates. You install them yourself, or the automatic update does it.')}
      </span>
    </div>
  );
}

// the updates of a mower with MowBite OS (lib/osUpdate): each part with what runs and what's new, the update going on
// step by step, the automatic one at night and how the last one ended
// MowBite OS on a mower that doesn't list update.status: no updates from here, said with the way it has instead
export function OsByHand() {
  const path = useOsUpdatePath();
  return (
    <div data-os-by-hand>
      <Note look={styles.info} title={tr('MowBite OS can’t be updated from the app here yet.')}>
        {path === 'compose'
          ? tr('On this mower MowBite OS is updated by hand, as a whole image.')
          : path === 'native'
            ? tr('On this mower MowBite OS is updated by hand, with a bundle.')
            : tr('On this mower MowBite OS is updated by hand.')}
      </Note>
    </div>
  );
}

// the kernel under MowBite OS on a Tron (api 100), what of the hardware didn't come up under it, a test start that
// didn't happen; whatever way the OS is updated
export function OsKernel() {
  const host = useHost();
  // its card among the updates names it already
  const named = !!useUpdateStatus()?.status.kernel;
  if (!host?.kernel) return null;
  const missing = kernelMissing(host);
  if (named && !missing.length && !host.kernel_probe_failed) return null;
  return (
    <div className={shared.part} data-kernel>
      {!named && (
        <span>
          {tr('Kernel')} {host.kernel.release}
          {host.kernel.kind === 'vendor' && <small className={shared.dim}>{` ${tr("the maker's")}`}</small>}
        </span>
      )}
      {missing.length > 0 && (
        <span className={shared.warn} data-kernel-missing>
          {tr("Not found under this kernel: {parts}. MowBite OS can't use them.", {parts: missing.join(', ')})}
        </span>
      )}
      {host.kernel_probe_failed && (
        <span className={shared.warn}>
          {tr("The test start of the kernel didn't happen ({clock}).", {clock: clock(host.kernel_probe_failed.t)})}
          {host.kernel_probe_failed.error && <small className={shared.dim}>{` ${host.kernel_probe_failed.error}`}</small>}
        </span>
      )}
    </div>
  );
}

// the switch of the count of mowers, held by what sends the report (the updater's is in AutoUpdate): load gives null when
// there is none
export function CountSwitch({load, save}: {load: () => Promise<boolean | null>; save: (on: boolean) => Promise<boolean>}) {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    load().then(setOn, (e) => setError(answerError(e)));
  }, [load]);
  if (on === null && !error) return null;
  // it moves once the mower has it
  const change = (next: boolean) => {
    setBusy(true);
    setError(null);
    save(next)
      .then(setOn, (e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={shared.part} data-count>
      <SwitchLine className={shared.toggle} checked={!!on} disabled={on === null || busy} onChange={change}>
        {tr('Count this mower')}
      </SwitchLine>
      <span className={shared.dim}>{tr(COUNT_TEXT)}</span>
      {error && <span className={shared.warn}>{error}</span>}
    </div>
  );
}

// MowBite OS sends the report itself (count.*, api 93), the updater then doesn't
export function OsCount() {
  return useRpcMethods()?.has(RPC.countGet) ? <CountSwitch load={loadCount} save={saveCount} /> : null;
}

export function OsUpdate() {
  const seen = useUpdateStatus();
  const online = useHostOnline() !== false;
  const host = useHost();
  const trial = useHostTrial();
  const methods = useRpcMethods();
  const setup = useSetup();
  const firmware = useFirmware();
  const goingOff = useGoingOff();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unanswered, setUnanswered] = useState(false);
  const [checked, setChecked] = useState<number | null>(null);
  // the window as typed, until the mower has it: kept while a save is on its way
  const [typed, setTyped] = useState<Partial<Omit<Auto, 'enabled'>>>({});
  // the channel picked, until the mower has it
  const [picked, setPicked] = useState<Channel | null>(null);
  const saving = useRef(0);

  useEffect(() => {
    askUpdateStatus().catch(() => setUnanswered(true));
  }, []);

  if (!seen) return unanswered ? <span className={shared.dim}>{tr('The mower did not answer.')}</span> : null;
  const {status: s, at} = seen;
  const run = (go: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    go()
      .catch((e) => setError(answerError(e)))
      .finally(() => setBusy(false));
  };
  const auto = {...s.auto, ...typed};
  const saveAuto = (patch: Partial<Omit<Auto, 'enabled'>>) => {
    setTyped({...typed, ...patch});
    saving.current++;
    run(() => setAutoUpdate(patch).finally(() => --saving.current || setTyped({})));
  };

  const now = updating(s);
  // one after the other: a part or the firmware of a board
  const going = !!now || !!firmware?.job;
  const locked = busy || goingOff || !online || s.phase !== 'idle' || !!firmware?.job;
  const held = !going && firmware?.locked ? firmware : null;
  // one held back isn't counted, it's only installed when asked
  const parts = partsOf(s);
  const count = parts.filter((c) => c.available && !c.available.blocked).length + offers(firmware).length;
  const heldBack = parts.filter((c) => c.available?.blocked).length;
  const next = nextByItself(s);
  const last = s.last;
  const lastName = last && (parts.find((c) => c.id === last.component)?.name ?? last.name ?? last.component);
  const hasPrevious = !!parts.find((c) => c.id === 'os')?.previous;
  const write = (board: string) => run(() => writeFirmware(board));
  const freshId = last?.result === 'installed' && at - last.t < HOUR ? last.component : null;

  return (
    <div className={shared.panel}>
      {held && <FirmwareLocked f={held} locked={locked} hasPrevious={hasPrevious} onWrite={write} onTest={() => run(testFirmware)} />}
      {firmware?.job ? (
        <FirmwareRun job={firmware.job} busy={busy} onAbort={() => run(abortUpdate)} />
      ) : now ? (
        <Running
          s={s}
          c={now}
          busy={busy}
          onAbort={() => run(abortUpdate)}
          onSkipJob={() => run(() => withoutJobWait(s))}
        />
      ) : (
        <div className={styles.sum}>
          <span>
            <b>
              {!count && !heldBack && s.components.some((c) => c.id === 'os' && !c.running)
                ? tr("MowBite OS isn't installed on this mower.")
                : countText(count, heldBack)}
            </b>
            {checked !== null && <span className={shared.dim}>{tr('Checked: {t}', {t: clock(checked)})}</span>}
          </span>
          <button className={shared.control} disabled={locked} onClick={() => run(() => checkUpdates().then(() => setChecked(Date.now() / 1000)))}>
            {tr('Check for updates')}
          </button>
        </div>
      )}
      {!online && <span className={shared.dim}>{tr("The mower's updater doesn't answer right now, this shows what it said at {t}.", {t: clock(at)})}</span>}
      {error && <span className={shared.warn}>{error}</span>}
      {!going && last && !(trial && trialWay(host, last) === 'failed') && <Result last={last} name={lastName!} />}
      {!going && !held && firmware?.last && <Result last={firmware.last} name={boardName(firmware.last.board)} type="FIRMWARE" />}

      <div className={styles.parts}>
        {parts
          .filter((c) => c.id !== now?.id)
          .map((c) => (
            <Part
              key={c.id}
              c={c}
              fresh={c.id === freshId}
              locked={locked}
              off={going}
              onStart={(opts) => run(() => startUpdate(c.id, opts))}
              onBack={(opts) => run(() => rollBack(c.id, opts))}
              checkFailed={safetyFailed(setup)}
              told={last && last.component === c.id && last.result !== 'installed' && last.result !== 'aborted' ? last.reason : null}
            />
          ))}
        {/* (choosing the board to write names all of them) */}
        {firmware && !(held && lockWays(held).pick) && (
          <FirmwareCard f={firmware} off={going} locked={locked} hasPrevious={hasPrevious} onWrite={write} />
        )}
      </div>
      {going && <span className={shared.dim}>{tr('The other parts can only be changed after it: always one update after the other.')}</span>}

      {!going && s.origin?.url && (
        <Net
          origin={{...s.origin, ...(picked && {channel: picked})}}
          canPick={!!methods?.has(RPC.updateSetChannel)}
          locked={busy || !online}
          onPick={(c) => {
            setPicked(c);
            run(() => setChannel(c).finally(() => setPicked(null)));
          }}
        />
      )}

      {!going && (
        <div className={shared.part}>
          <SwitchLine className={shared.toggle} checked={auto.enabled} disabled={busy || !online} onChange={(enabled) => run(() => setAutoUpdate({enabled}))}>
            {tr('Update automatically at night')}
          </SwitchLine>
          {auto.enabled && (
            <div className={styles.window}>
              <span className={shared.dim}>{tr('between')}</span>
              <input
                className={shared.control}
                type="time"
                aria-label={tr('From')}
                value={auto.from}
                onChange={(e) => e.target.value && saveAuto({from: e.target.value})}
              />
              <span className={shared.dim}>{tr('and')}</span>
              <input
                className={shared.control}
                type="time"
                aria-label={tr('To')}
                value={auto.to}
                onChange={(e) => e.target.value && saveAuto({to: e.target.value})}
              />
            </div>
          )}
          <span className={shared.dim}>
            {tr(
              "Only when the mower is ready in the dock. Each update is tried at most once a night. If a new version doesn't run properly, the mower goes back to the previous one by itself.",
            )}
          </span>
          {auto.enabled && (next || s.components.some((c) => c.available?.blocked?.result)) && (
            <span className={shared.dim}>
              <b>{tr('Next in line:')}</b>{' '}
              {next ? `${next.name}.` : tr("nothing. The automatic update doesn't install a version again that was rolled back or failed, but it does install a newer one.")}
            </span>
          )}
        </div>
      )}

      {!going && last && (last.result === 'installed' || last.result === 'aborted') && (
        <span className={shared.dim}>
          {lastText(
            last.t,
            last.result === 'aborted'
              ? canceledText(lastName!)
              : wentBackByHand(s)
                ? tr('{name} went back to the previous version.', {name: lastName!})
                : updatedText(lastName!),
          )}
        </span>
      )}
    </div>
  );
}
