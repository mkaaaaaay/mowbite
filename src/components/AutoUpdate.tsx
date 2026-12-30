'use client';

import {useGroupOpen} from '@/hooks/useGroupOpen';
import {useOsModels, type OsModels} from '@/hooks/useOsModels';
import {useSetup} from '@/hooks/useSetup';
import {BACK_STARTS} from '@/lib/openmowerBack';
import {useGoingOff} from '@/lib/powerOff';
import {platformWords, safetyFailed} from '@/lib/setup';
import {DOUBLE_TAP, useSure} from '@/hooks/useSure';
import Link from 'next/link';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {
  bothOffer,
  elapsed,
  firmwareFresh,
  freeMb,
  heldText,
  isNew,
  lastChecked,
  loadUpdate,
  lookHeld,
  lookingSince,
  missingOf,
  nameOf as partName,
  noFirmware,
  noKeep,
  NO_OPENMOWER,
  lacksPlanner,
  openMowerChoices,
  osBackLeft,
  osHead,
  osModelMissing,
  osModelOf,
  osModelsOf,
  osOnItsPage,
  osResult,
  osStepWords,
  osSteps,
  osSwitchOf,
  osWayOf,
  outOfReach,
  reachLine,
  PART_NAMES,
  tagName,
  partInfo,
  partResult,
  partsOf,
  partsWithNews,
  progressOf,
  requestBack,
  requestCheck,
  requestNoKeep,
  requestRoom,
  requestSelf,
  requestSwitch,
  freeRoom,
  roomLabel,
  roomNote,
  roomLoose,
  roomTotal,
  runParts,
  runSteps,
  size,
  stepDetail,
  stepLabel,
  stepTitle,
  requestUpdate,
  restartsOpenMower,
  runResult,
  saveUpdateConf,
  mowerNow,
  selfInfo,
  silentSince,
  taken,
  updaterAlive,
  updaterWhere,
  WEEKDAYS,
  working,
  UPDATER_PLATFORM,
  type Availability,
  type Held,
  type OsModel,
  type OsWay,
  type Part,
  type PartResult,
  type Progress,
  type SelfInfo,
  type UpdateConf,
  type UpdatePart,
  type UpdateState,
} from '@/lib/autoUpdate';
import {CopyButton} from '@/lib/clipboard';
import {useDockgeUrl, useUpdaterPageUrl} from '@/lib/dockge';
import {fmt, tr, useLang} from '@/lib/i18n';
import {isDemo, pageFromMower} from '@/lib/mowers';
import {useMowbiteOs, useOpenMower, useOsPlatform} from '@/lib/mowerOs';
import {useThemeChoice} from '@/lib/theme';
import {APP_VERSION, COUNT_TEXT, loadAppCount, saveAppCount, useUpdates} from '@/lib/updates';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {RPC} from '@/lib/openmower';
import SelectField from './SelectField';
import local from './AutoUpdate.module.css';
import os from './OsUpdate.module.css';
import {CountSwitch} from './OsUpdate';
import {SwitchLine} from './Switch';
import {PlatformPicture} from './setup/PlatformPicture';
import {Sheet} from './setup/Sheet';
import sheet from './setup/Sheet.module.css';
import chooser from './setup/StepPlatform.module.css';
import {About, Ask, Bar, Busy, HOUR, Head, IN_DOCK, Note, PART_TEXT, RIGHT_AWAY, ReloadNote, RunHead, countText, runTitle, Steps, type Tag} from './updateParts';

// the updater's part of compose.yaml, as in the repository's
const UPDATER_YAML = `  updater:
    image: ghcr.io/mkaaaaaay/mowbite-updater:latest
    container_name: mowbite-updater
    restart: unless-stopped
    network_mode: host
    logging:
      driver: json-file
      options:
        max-size: 1m
        max-file: "2"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - /opt/stacks:/opt/stacks
      - /etc/localtime:/etc/localtime:ro
      - /etc/os-release:/host/os-release:ro
    labels:
      openmower.ui: "true"
      openmower.ui.name: MowBite Updater
      openmower.ui.port: "8083"
      openmower.ui.icon: SystemUpdateAlt
      openmower.ui.description: Updates OpenMower, MowBite, the planner and other apps, with the mower idle in the dock
`;

// MowBite runs as a container there (it told its version), the demo doesn't: else there's no stack to update in dockge
function useContainer(): boolean {
  return useUpdates().level !== null && !isDemo();
}

// MowBite updated by hand in dockge, step by step
export function DockgeUpdateGuide() {
  const dockge = useDockgeUrl();
  if (!useContainer()) return null;
  return (
    <details className={local.part}>
      <summary className={`${local.name} ${local.fold}`}>{tr('Update MowBite in Dockge')}</summary>
      <ol className={local.steps}>
        <li>
          {tr('Open Dockge on the mower:')}{' '}
          <a href={dockge} target="_blank" rel="noreferrer">
            {dockge}
          </a>
        </li>
        <li>{tr('Pick the stack "mowbite" on the left.')}</li>
        <li>{tr('Tap "Update". Dockge fetches the newest version and starts it, that takes about a minute.')}</li>
        <li>{tr('Reload this page. Your settings stay, they are kept apart from the app.')}</li>
      </ol>
    </details>
  );
}

// how to add the updater, step by step, while it isn't there
function AddUpdater() {
  const dockge = useDockgeUrl();
  return (
    <details className={local.part}>
      <summary className={local.fold}>
        <span>
          <span className={local.name}>{tr('Updates from the app')}</span> <span className={local.dim}>{tr('not set up yet, how to:')}</span>
        </span>
      </summary>
      <span className={local.dim}>
        {tr("They need a second, small container next to MowBite, the MowBite Updater. It's added once, then everything is set here or on its own page.")}
      </span>
      <ol className={local.steps}>
        <li>
          {tr('Open Dockge on the mower:')}{' '}
          <a href={dockge} target="_blank" rel="noreferrer">
            {dockge}
          </a>
        </li>
        <li>{tr('Pick the stack "mowbite" and tap "Edit".')}</li>
        <li>
          {tr(
            'In compose.yaml, at the very end there\'s "volumes:" with "settings:" under it. Paste the lines below directly above that "volumes:" line, as they are: they start with two spaces, like "mowbite:" further up.',
          )}
        </li>
        <li>{tr('Tap "Save", then "Update": that also gets the newest MowBite, which these updates need.')}</li>
        <li>{tr('After about a minute the updates show up here.')}</li>
      </ol>
      <pre className={local.code}>{UPDATER_YAML}</pre>
      <div className={local.row}>
        <CopyButton text={UPDATER_YAML} className={local.control} />
      </div>
      <span className={local.dim}>
        {tr('If your stacks aren\'t in /opt/stacks (Dockge\'s folder), change both sides of the line "/opt/stacks:/opt/stacks" to yours.')}
      </span>
    </details>
  );
}

// the updater's parts as the ones of MowBite OS, for what each is
const AS_OS: Record<string, string> = {openmower: 'os', mowbite: 'app', planner: 'planner'};

const TAG: Record<Availability, string> = {
  yes: 'Update available',
  switch: 'Switch to the selected version',
  no: 'Up to date',
  failed: 'Skipped',
  unknown: 'Not known yet',
  local: 'Built here',
  firmware: 'Firmware update needed',
};

const FROM_REGISTRY = 'This is a custom-built version, not one from its registry. "Update" replaces it with the one from there.';

// the mark of a part: something new, a firmware update needed, just updated, left out or up to date
function tagOf(available: Availability, fresh: boolean): Tag {
  if (isNew(available)) return {text: tr(TAG[available]), look: local.badgeNew};
  if (available === 'firmware') return {text: tr(TAG.firmware), look: `${local.badgeBad} ${local.badgeLong}`};
  if (fresh) return {text: tr('Just updated'), look: local.badgeNew};
  return {text: tr(TAG[available]), look: available === 'failed' ? local.badgeBad : ''};
}

// updated within the last hour (<part>: "updated <t> ..."), or what else it did (did)
const freshly = (s: UpdateState, part: Part, now: number, did = 'updated') => {
  const [state, t] = (s.status[part] ?? '').split(' ');
  return state === did && now - Number(t) < HOUR;
};

// a line of the view: a name, what's on it and its mark, opened up the rest. start: opens by itself once it's so. notes
// and question: what has to be seen (an error, a warning, something to answer), below the line while it's closed. folded:
// only then, the rest says it itself. onOpen: opened up
export function Line({
  name,
  sub,
  tag,
  off,
  start = false,
  about,
  notes,
  question,
  folded,
  onOpen,
  children,
  ...data
}: {
  name: string;
  sub: string | null;
  tag?: Tag | null;
  // can't be changed while something else updates
  off?: boolean;
  start?: boolean;
  about?: ReactNode;
  notes?: ReactNode;
  question?: ReactNode;
  folded?: ReactNode;
  onOpen?: () => void;
  children?: ReactNode;
  'data-part'?: string;
  'data-row'?: string;
}) {
  const [open, setOpen] = useState(start);
  const [was, setWas] = useState(start);
  if (start !== was) {
    setWas(start);
    if (start) setOpen(true);
  }
  return (
    <article className={off ? os.off : undefined} {...data}>
      <details
        open={open}
        onToggle={(e) => {
          setOpen(e.currentTarget.open);
          if (e.currentTarget.open) onOpen?.();
        }}
      >
        <summary className={local.lineHead}>
          <span className={local.name}>{name}</span>
          {sub && <small className={local.sub}>{sub}</small>}
          {tag && <small className={[local.badge, tag.look].join(' ')}>{tag.text}</small>}
        </summary>
        <div className={local.lineBody}>
          {about}
          {open && notes}
          {children}
          {open && question}
        </div>
      </details>
      {!open && (
        <div className={local.lineBody}>
          {notes}
          {question}
          {folded}
        </div>
      )}
    </article>
  );
}

// what it did last with a part: in passing, or in a box when it's something to know or went wrong
// (more: said with it)
function LastTime({r, more = null}: {r: PartResult; more?: string | null}) {
  if (r.level === 'ok')
    return (
      <>
        <span className={local.dim}>{r.at ? tr('Last time ({when}): {what}', {when: r.at, what: r.text}) : tr('Last time: {what}', {what: r.text})}</span>
        <Warn text={more} />
      </>
    );
  return (
    <Note look={r.level === 'error' ? local.error : local.warn}>
      {more ? `${r.text} ${more}` : r.text}
      {r.at && <small>{r.at}</small>}
    </Note>
  );
}

// a request that didn't arrive or a setting not saved, where it was tapped
const Warn = ({text}: {text: string | null}) => (text ? <span className={local.warn}>{text}</span> : null);

// what runs, what's new and its channel
const Facts = ({running, fresh, channel}: {running: string; fresh?: string | null; channel: ReactNode}) => (
  <>
    <span>{tr('Runs')}</span>
    <span>{running}</span>
    {fresh && (
      <>
        <span>{tr('New')}</span>
        <b>{fresh}</b>
      </>
    )}
    <span>{tr('Channel')}</span>
    <span>{channel}</span>
  </>
);

// updating a part: what it asks of the mower when there's something new, and the button (again: OpenMower once more,
// missing after its update without a copy or left out for its firmware)
function UpdateAction({available, inDock, locked, again, onUpdate}: {available: Availability | null; inDock: boolean; locked: boolean; again?: boolean; onUpdate: () => void}) {
  if (available === 'no' && !again) return null;
  return (
    <>
      {isNew(available) && <span className={local.dim}>{tr(inDock ? IN_DOCK : RIGHT_AWAY)}</span>}
      <button className={local.control} data-primary={isNew(available) || undefined} disabled={locked} onClick={onUpdate}>
        {again ? tr('Try again') : tr('Update')}
      </button>
    </>
  );
}

// before OpenMower's restart by hand: the updater looks what that would end, then what it said with both answers
function HeldQuestion({held, locked, onYes, onNo}: {held: HeldAsk; locked: boolean; onYes: () => void; onNo: () => void}) {
  if (!held.why) return <span className={local.dim}>{tr('Checking whether OpenMower is paused…')}</span>;
  return (
    <Ask
      yes={held.word.startsWith('nokeep') ? tr('Delete and update anyway') : tr('Restart anyway')}
      locked={locked}
      // (a double tap on the button before doesn't answer it)
      onYes={() => Date.now() - held.at > DOUBLE_TAP && onYes()}
      onNo={onNo}
    >
      <p>{heldText(held.why)}</p>
    </Ask>
  );
}

// OpenMower without room for both versions: deleting the one that runs first, with what goes, two taps; or why not
function NoKeepOffer({s, part, locked, onYes}: {s: UpdateState; part: Part; locked: boolean; onYes: () => void}) {
  const {sure, confirm} = useSure();
  const offer = noKeep(s, part);
  if (!offer) return null;
  if (!offer.ok) return <span className={local.dim}>{tr("Deleting the old version first isn't possible here: {why}.", {why: offer.why})}</span>;
  return (
    <>
      <span className={local.warn}>
        {tr(
          "Both versions don't fit side by side. So the running version is deleted first, then the new one is downloaded ({size}). Until then the mower has no OpenMower and can't mow.",
          {size: offer.size},
        )}
      </span>
      <span className={local.dim}>
        {tr(
          "There's no way back on the mower itself: if the new one doesn't start, the updater downloads the old one again (that takes as long as the update and needs the internet).",
        )}
      </span>
      {offer.parts.length > 0 && (
        <span className={local.dim}>
          {tr("What's built on OpenMower ({names}) is deleted with it and built again afterward. If building fails, the mower can only mow again once it's built.", {
            names: offer.parts.join(', '),
          })}
        </span>
      )}
      {offer.back.length > 0 && <span className={local.dim}>{tr('Deleted and downloaded or built again: {tags}.', {tags: offer.back.join(', ')})}</span>}
      {offer.gone.length > 0 && <span className={local.dim}>{tr('Deleted for good: {tags}.', {tags: offer.gone.join(', ')})}</span>}
      <button className={[local.control, sure === 'nokeep' ? local.danger : ''].join(' ')} disabled={locked} onClick={() => confirm('nokeep', onYes)}>
        {sure === 'nokeep' ? tr('Really delete it first?') : tr('Delete the old version and update')}
      </button>
    </>
  );
}

// OpenMower not on the mower after its update without a copy: its next try, and both ways by hand
function MissingNote({s}: {s: UpdateState}) {
  const m = missingOf(s);
  if (!m) return null;
  const by = (said: string, text: string) => (
    <>
      <span className={local.dim}>{tr(said)}</span>
      <pre className={local.code}>{text}</pre>
      <div className={local.row}>
        <CopyButton text={text} className={local.control} />
      </div>
    </>
  );
  return (
    <>
      <span className={local.error}>{tr(NO_OPENMOWER)}</span>
      <span className={local.dim}>{m.next ? tr('Next automatic try: {when}.', {when: m.next}) : tr('No more automatic tries: tap Try again.')}</span>
      {m.fresh && by('By hand in a terminal on the mower, the new version:', m.fresh)}
      {by(m.fresh ? 'or the previous version:' : 'By hand in a terminal on the mower, the previous version:', m.before)}
    </>
  );
}

// OpenMower's new version needs other firmware: what the updater's page does about it, or that it's left alone. tried
// before, its last result says how that goes
function FirmwareNote({s, offer, page}: {s: UpdateState; offer: ReturnType<typeof bothOffer>; page: string | null}) {
  const last = s.status.openmower ?? '';
  return (
    <>
      {offer && !last.startsWith('rolled_back both') && (
        <span className={local.text}>
          {tr("OpenMower {v} needs firmware {fw} on the mower's board. The updater can install both together. If that doesn't work, it goes back to the previous version and installs firmware {old}.", offer)}
        </span>
      )}
      {!offer && last !== 'rolled_back firmware' && (
        <div className={local.warn}>
          {tr("The new version won't be installed because it isn't compatible with the firmware on the mower's board. Both have to be updated together. The updater's page explains what to do next.")}
        </div>
      )}
      <UpdaterLink page={page} primary={!!offer} />
    </>
  );
}

// no firmware runs on the mower's board: it can't drive, the updater's page puts it on again
const NoFirmwareNote = ({page}: {page: string | null}) => (
  <>
    <Note look={local.error} title={tr("The mower's board has no working firmware right now.")}>
      {tr(
        "The mower can't drive or mow until firmware is installed. Leave it in the dock and install the firmware again on the updater's page. If that doesn't help, turn the mower off and back on, then try again.",
      )}
    </Note>
    <UpdaterLink page={page} primary />
  </>
);

const UpdaterLink = ({page, primary}: {page: string | null; primary: boolean}) =>
  page && (
    <a className={local.control} data-primary={primary || undefined} href={page} target="_blank" rel="noreferrer">
      {tr("The updater's page")}
    </a>
  );

// the run going on, where it was asked for: its steps, on the one it's on a bar with how far it is. tapped here (follow)
// it stays in sight while the lines above it get shorter. way: a switch to MowBite OS or back, away: it
// goes on on the updater's page (page)
function Running({
  s,
  p,
  name,
  now,
  asked,
  follow,
  way,
  away,
  page,
  children,
}: {
  s: UpdateState;
  p: Progress;
  name: string;
  now: number;
  asked: boolean;
  follow: boolean;
  way?: OsWay;
  away?: boolean;
  page: string;
  children?: ReactNode;
}) {
  const {steps, now: at, back} = way ? {...osSteps(s, p, way), back: false} : runSteps(s, p, asked);
  const words = (step: Progress['step']) => (way ? osStepWords({...p, step}, way) : [stepLabel({...p, step}), stepTitle(step)]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (follow) ref.current?.scrollIntoView({block: 'nearest'});
  }, [follow]);
  return (
    <div ref={ref} className={os.run} data-update={p.part || 'all'}>
      <RunHead name={name} back={back} title={way && osHead(way)} />
      {away ? (
        <OnItsPage page={page} />
      ) : at < 0 ? (
        // (a step of the switch not in its list)
        <Busy label={tr('The switch goes on')} pct={p.pct} detail={stepDetail(p, now)} />
      ) : (
        <Steps
          steps={steps.map((step, i) => {
            const [label, title] = words(step);
            const more = i === at && (
              <>
                <Bar label={label} pct={p.pct} detail={stepDetail(p, now)} />
                {step === 'firmware' && <span className={local.warn}>{tr("Don't turn the mower off now.")}</span>}
              </>
            );
            return {key: step, label, title, more};
          })}
          now={at}
        />
      )}
      {children}
    </div>
  );
}

// the version to pick: beta or stable of an image with releases, OpenMower's tag, else what it's made from
function ChannelPick({p, s, off, onConf}: {p: UpdatePart; s: UpdateState; off: boolean; onConf: (patch: Record<string, string | number>) => void}) {
  const part = p.id;
  if (p.kind === 'local') return tr('Local copy');
  if (p.kind === 'build') return tr('Newest version');
  if (p.kind === 'openmower')
    return (
      <SelectField title={tr('Channel')} className={local.control} value={String(s.conf.openmower ?? 'edge')} disabled={off} onChange={(e) => onConf({openmower: e.target.value})}>
        {openMowerChoices(s).map((t) => (
          <option key={t} value={t}>
            {t === 'edge' ? tr('Edge (newest)') : t === 'latest' ? tr('Release') : t}
          </option>
        ))}
      </SelectField>
    );
  if (!s.status[`${part}_stable`]) return imageTag(s, part);
  const channel = String(s.conf[part] ?? 'beta');
  return (
    <SelectField title={tr('Channel')} className={local.control} value={channel} disabled={off} onChange={(e) => onConf({[part]: e.target.value})}>
      <option value="beta">{tr('Beta')}</option>
      {/* only an image with releases without "beta" */}
      {(s.status[`${part}_stable`] !== 'no' || channel === 'stable') && <option value="stable">{tr('Stable')}</option>}
    </SelectField>
  );
}

export function PartCard({
  p,
  s,
  locked,
  off,
  only,
  queued,
  now,
  error,
  page,
  onConf,
  onUpdate,
  onBack,
  onNoKeep,
  held,
  onChannel,
  children,
}: {
  p: UpdatePart;
  s: UpdateState;
  locked: boolean;
  // another part updates, this one only shows what runs
  off: boolean;
  // nothing else has an update: its line is open
  only: boolean;
  // its turn comes in the run going on
  queued: boolean;
  now: number;
  // a request from this line that didn't arrive, or a setting not saved
  error: string | null;
  // the updater's page, null when it isn't known
  page: string | null;
  onConf: (patch: Record<string, string | number>) => void;
  onUpdate: () => void;
  onBack: () => void;
  onNoKeep: () => void;
  // the question before OpenMower's restart, in place of the button tapped
  held: ReactNode;
  // another channel picked
  onChannel: (patch: Record<string, string | number>) => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(false);
  const part = p.id;
  const info = partInfo(s, part);
  if (!info.running) return null;
  const result = partResult(s, part);
  // built from a copy here, or coming with the os: nothing to update from here
  const fixed = p.kind === 'local' || p.kind === 'os';
  const noFw = p.kind === 'openmower' && noFirmware(s);
  // (firmware went onto the board lately: its result isn't folded away)
  const testStop = p.kind === 'openmower' && firmwareFresh(s, now) ? tr('Test the emergency stop before you mow again.') : null;
  const folded = result?.level === 'ok' && !testStop ? result : null;
  const tag = noFw ? {text: tr('Firmware missing'), look: local.badgeLost} : info.available && !fixed ? tagOf(info.available, freshly(s, part, now)) : null;
  const plannerHere = partsOf(s).some((x) => x.id === 'planner' && partInfo(s, 'planner').running);
  const auto = !!s.conf[`${part}_auto`];
  const channel = String(s.conf[part] ?? 'beta');
  // an image with releases (MowBite's own): beta or stable
  const releases = p.kind === 'image' && !!s.status[`${part}_stable`];
  const canBack = p.kind === 'image' && s.status[`${part}_back`] === 'yes';
  const both = p.kind === 'openmower' ? bothOffer(s) : null;

  const facts = (
    <About text={off ? undefined : PART_TEXT[AS_OS[part]]}>
      {p.kind === 'os' ? (
        <>
          <span>{tr('Runs')}</span>
          <span>{info.running}</span>
        </>
      ) : (
        <Facts running={info.running} fresh={both && tr('{v} with firmware {fw}', both)} channel={<ChannelPick p={p} s={s} off={off} onConf={onChannel} />} />
      )}
    </About>
  );
  const line = {name: tr(p.name), sub: info.short, tag, start: only, 'data-part': part};

  if (off) return <Line {...line} off about={facts} notes={queued && <span className={local.dim}>{tr('Next in line.')}</span>} />;

  const firmware = info.available === 'firmware';
  const missing = p.kind === 'openmower' && !!missingOf(s);
  const again = missing || (p.kind === 'openmower' && !!s.status.openmower_fw);
  const action = !held && !fixed && !noFw && (missing || !firmware) && <UpdateAction available={info.available} inDock={p.gate !== 'none'} locked={locked} again={again} onUpdate={onUpdate} />;
  return (
    <Line
      {...line}
      about={
        <>
          {facts}
          {p.kind === 'image' && info.available === 'local' && (
            <span className={local.dim}>
              {part === 'mowbite'
                ? tr('This is a custom-built version, not one from GitHub. "Update" replaces it with the {channel} version from GitHub.', {
                    channel: channel === 'stable' ? tr('Stable') : tr('Beta'),
                  })
                : tr(FROM_REGISTRY)}
            </span>
          )}
          {releases && channel === 'stable' && (
            <span className={local.dim}>
              {tr('Stable is the newest release without "beta". It can be older than the beta running now, and switching to it drops what came since.')}
            </span>
          )}
          {p.kind === 'local' && <span className={local.dim}>{tr('Built from a local copy, it is left as it is.')}</span>}
        </>
      }
      notes={
        <>
          {children}
          {info.available === 'failed' && <div className={local.warn}>{tr("This version didn't start, it's left out until a newer one comes.")}</div>}
          {p.kind === 'openmower' && lacksPlanner(String(s.conf.openmower ?? 'edge')) && plannerHere && (
            <span className={local.warn}>
              {tr(
                "With this version the MowBite Planner doesn't work: it needs two changes that came with OpenMower 1.5.0 (OM_PLANNER=external and keeping the planner's settings per area). MowBite also loses the mowing plan from the mower, OpenMower's settings, the ROS log, dropping an interrupted mow and areas set to not mow.",
              )}
            </span>
          )}
          {noFw && <NoFirmwareNote page={page} />}
          {result && !folded && <LastTime r={result} more={testStop} />}
          {firmware && !noFw && <FirmwareNote s={s} offer={both} page={page} />}
          {p.kind === 'openmower' && <MissingNote s={s} />}
          {!held && p.kind === 'openmower' && !firmware && (s.status[part] ?? '').startsWith('nospace') && <NoKeepOffer s={s} part={part} locked={locked} onYes={onNoKeep} />}
          <Warn text={error} />
          {held}
          {again && action}
        </>
      }
      question={
        canBack &&
        ask && (
          <Ask
            title={tr('Take {name} back to the previous version?', {name: tr(p.name)})}
            yes={tr('Go back')}
            locked={locked}
            onYes={() => {
              setAsk(false);
              onBack();
            }}
            onNo={() => setAsk(false)}
          >
            {p.gate !== 'none' && <p>{tr(IN_DOCK)}</p>}
            <p>{tr("The version running now won't be installed automatically again, but a newer one will.")}</p>
          </Ask>
        )
      }
    >
      {!again && action}
      {!fixed && (
        <SwitchLine className={local.toggle} checked={auto} onChange={(on) => onConf({[`${part}_auto`]: on ? 1 : 0})}>
          {tr('Automatically at night')}
        </SwitchLine>
      )}
      {p.kind === 'openmower' && auto && (
        <span className={local.dim}>
          {tr("Edge changes often, an update at night can bring a new fault. Only when there's room for the old and the new image at once.")}
        </span>
      )}

      {(folded || canBack) && (
        <button className={os.more} data-flat data-fold aria-expanded={open} onClick={() => setOpen(!open)}>
          {tr('Details and the previous version')}
        </button>
      )}
      {open && (
        <>
          {folded && <LastTime r={folded} />}
          {canBack && !ask && (
            <>
              <span className={local.dim}>{tr('Something wrong since the last update? Go back to the previous version.')}</span>
              <button className={local.control} disabled={locked} onClick={() => setAsk(true)}>
                {tr('Back to the previous version')}
              </button>
            </>
          )}
        </>
      )}
    </Line>
  );
}

// a safety step failed and closed MowBite OS's lock (setup.get safety.why): said before going back
const UNLOCKED = "A safety step failed. OpenMower doesn't know MowBite OS's lock and lets the mower drive by itself again.";

// the switch on the updater's own page: MowBite's container is stopped with OpenMower for it
const OnItsPage = ({page}: {page: string}) => (
  <Note look={os.info} title={tr("Continue on the updater's page")}>
    {tr("OpenMower and MowBite on the mower are stopped for the switch, this page can't follow it. The updater's own page shows how it goes on.")}
    <UpdaterLink page={page} primary />
  </Note>
);

// the model MowBite OS starts as, of those that fit: a row in the line of the switch, the choice in a sheet with each model's picture,
// name and what it is. one with a warning is sent only once the owner ticked it
function OsModelChoice({s, list, locked, onPick}: {s: UpdateState; list: OsModels | null; locked: boolean; onPick: (key: string) => void}) {
  const lang = useLang();
  const chosen = osModelOf(s);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  if (!list) return <span className={local.dim}>{tr('connecting…')}</span>;
  const words = (m: OsModel) => platformWords({name: m.key, texts: m.texts}, lang);
  const model = list.models.find((m) => m.key === chosen);
  const pick = list.models.find((m) => m.key === (picked ?? chosen));
  const warning = pick && pick.key !== chosen ? pick.warning[lang] || pick.warning.en || '' : '';
  const close = () => {
    setOpen(false);
    setPicked(null);
    setSure(false);
  };
  const send = () => {
    if (pick) onPick(pick.key);
    close();
  };
  return (
    <>
      <div className={local.model}>
        {model && <PlatformPicture name="" url={list.pics[model.key]} className={chooser.pic} />}
        <span className={chooser.words}>
          {model ? (
            <>
              <span>{tr('This mower')}</span>
              <b>{words(model).name}</b>
            </>
          ) : (
            <>
              <b>{tr('Which mower is this?')}</b>
              <span>{tr('Not chosen yet')}</span>
            </>
          )}
        </span>
        <button className={local.control} data-primary={!model || undefined} disabled={locked} onClick={() => setOpen(true)}>
          {model ? tr('Change') : tr('Choose the mower')}
        </button>
      </div>
      {open && (
        <Sheet title={tr('Which mower is this?')} sub={tr('MowBite OS starts as the chosen model. Only models that fit this mower are listed.')} onClose={close}>
          <fieldset className={chooser.platforms} disabled={locked} data-models={chosen ?? 'none'}>
            {list.models.map((m) => {
              const w = words(m);
              return (
                <label key={m.key} className={chooser.platform} data-model={m.key}>
                  <PlatformPicture name="" url={list.pics[m.key]} className={chooser.pic} />
                  <span className={chooser.words}>
                    <b>{w.name}</b>
                    {m.key === chosen && <i>{tr('Chosen')}</i>}
                    {w.text && <span>{w.text}</span>}
                  </span>
                  <input
                    type="radio"
                    name="os_model"
                    checked={m.key === pick?.key}
                    onChange={() => {
                      setPicked(m.key);
                      setSure(false);
                    }}
                  />
                </label>
              );
            })}
          </fieldset>
          {warning && (
            <>
              <p className={sheet.warn}>{warning}</p>
              <label className={sheet.check}>
                <input type="checkbox" checked={sure} disabled={locked} onChange={(e) => setSure(e.target.checked)} />
                {tr('I have checked this')}
              </label>
            </>
          )}
          <p className={sheet.limit}>{tr('After the switch the mower drives only by remote control and the blade stays off until its safety is measured in the setup.')}</p>
          <div className={sheet.buttons}>
            <button type="button" className={sheet.button} onClick={close}>
              {tr('Cancel')}
            </button>
            <button type="button" className={sheet.button} data-primary disabled={locked || !pick || pick.key === chosen || (!!warning && !sure)} onClick={send}>
              {tr('Choose this mower')}
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

// MowBite OS in OpenMower's place where the updater offers it (os_switch), on two taps, and on MowBite OS the way back
// the same. what came of the last switch, after one to MowBite OS the way to its setup until that released the mower
export function OsSwitchCard({
  s,
  locked,
  off,
  now,
  error,
  checkFailed,
  released,
  page,
  onSwitch,
  onModel,
}: {
  s: UpdateState;
  locked: boolean;
  off: boolean;
  now: number;
  error: string | null;
  checkFailed: boolean;
  released: boolean;
  page: string;
  onSwitch: (to: 'os' | 'openmower') => void;
  onModel: (key: string) => void;
}) {
  // the question asked, of the way there or back
  const [ask, setAsk] = useState<'os' | 'openmower' | null>(null);
  const lang = useLang();
  const [opened, setOpened] = useState(false);
  const models = useOsModels((osModelsOf(s) ?? []).join(','), useGroupOpen() && opened);
  const found = osSwitchOf(s);
  const left = osBackLeft(s);
  if (!found && !left) return null;
  // (the way back left halfway goes on first)
  const offer = left && found?.state === 'yes' ? null : found;
  const result = osResult(s);
  const on = offer?.state === 'on';
  const back = on || left;
  const answer = (to?: 'os' | 'openmower') => () => {
    setAsk(null);
    if (to) onSwitch(to);
  };
  const facts = (
    <About text={off ? undefined : PART_TEXT.os}>
      {on && (
        <>
          <span>{tr('Runs')}</span>
          <span>{tr('since {time}', {time: offer.since})}</span>
        </>
      )}
      {offer?.state === 'yes' && (
        <>
          <span>{tr('Download size')}</span>
          <span>{offer.size ?? tr('on the mower already')}</span>
          <span>{tr('OpenMower')}</span>
          <span>{offer.drop ? tr('deleted first, downloaded again on the way back') : tr('stays on the mower, stopped')}</span>
          <span>{tr('Map')}</span>
          <span>{offer.kept ? tr('its own from an earlier switch') : tr('taken from OpenMower')}</span>
        </>
      )}
    </About>
  );
  const line = {
    name: 'MowBite OS',
    sub: on ? tr('since {time}', {time: offer.since}) : back ? tr('Back to OpenMower') : tr('Switch to MowBite OS'),
    tag: on ? {text: tr('In place of OpenMower'), look: local.badgeNew} : null,
    'data-part': 'os',
    onOpen: () => setOpened(true),
  };
  if (off) return <Line {...line} off about={facts} />;
  const there = (s.status.os ?? '').startsWith('switched ');
  const switched = on && there && !released;
  // (back just now: that shows without opening the line. what it couldn't take over only until its setup is done)
  const told = result && !there && (result.level !== 'ok' || freshly(s, 'os', now, 'back'));
  // (the choice of the model while MowBite OS doesn't run, the switch only with one of those that fit)
  const choosing = !back && !!osModelsOf(s)?.length;
  const noModel = osModelMissing(s);
  const ready = offer?.state === 'yes' && !noModel ? offer : null;
  // (the updater holds the switch back only for the model: said by the line of the choice, the switch shown greyed)
  const waits = offer?.state === 'no' && offer.code === 'model' && choosing;
  const model = models?.models.find((m) => m.key === osModelOf(s));
  const askThere = ask === 'os' && ready;
  const askBack = ask === 'openmower' && back;
  const backButton = back && !askBack && (
    <button className={local.control} disabled={locked} onClick={() => setAsk('openmower')}>
      {tr('Back to OpenMower')}
    </button>
  );

  return (
    <Line
      {...line}
      about={
        <>
          {facts}
          {offer?.state === 'no' && !waits && <span className={local.dim}>{tr("MowBite OS can't take OpenMower's place right now: {why}.", {why: offer.why})}</span>}
        </>
      }
      notes={
        <>
          {switched && result ? (
            <Note look={os.info} title={tr('Next: its setup')}>
              {result.text} {tr('The mower drives only by remote control until its setup is done.')}
              <Link className={local.control} data-primary href="/setup">
                {tr('To the setup')}
              </Link>
            </Note>
          ) : (
            told && <LastTime r={result} />
          )}
          <Warn text={error} />
          {choosing && models?.failed && <span className={local.error}>{tr("The models of MowBite OS couldn't be loaded.")}</span>}
          {left && backButton}
        </>
      }
      question={
        <>
          {askThere && (
            <Ask title={tr('Switch to MowBite OS?')} yes={tr('Switch')} locked={locked} onYes={answer('os')} onNo={answer()}>
              <p>
                {tr(IN_DOCK)} {tr('It takes a few minutes.')}
              </p>
              {model && <p>{tr('MowBite OS starts as {mower}.', {mower: platformWords({name: model.key, texts: model.texts}, lang).name})}</p>}
              <p>{tr('Before the first switch make a full image of the eMMC by hand. The updater keeps only the map and mower_params.yaml.')}</p>
              <p>
                {tr("Once OpenMower stops, MowBite on the mower stops too: from there the switch goes on on the updater's own page.")}{' '}
                <a href={page} target="_blank" rel="noreferrer">
                  {page.split('/?')[0]}
                </a>
              </p>
              <p>
                {ready.drop
                  ? tr("There isn't room for both: OpenMower's version and what's built on it, like the planner, are deleted first. The way back downloads them again, that needs the internet.")
                  : tr('OpenMower stays on the mower, stopped: the way back starts it again.')}
              </p>
              <p>
                {ready.kept
                  ? tr("MowBite OS keeps its own data from an earlier switch: what changed in OpenMower since then isn't taken.")
                  : tr("MowBite OS takes OpenMower's map and mower_params.yaml, OpenMower's own stay as they are.")}
              </p>
              <p>{tr("If MowBite OS doesn't run as it should, OpenMower comes back by itself. If it runs, the mower drives only by remote control until its setup in the app is done.")}</p>
            </Ask>
          )}
          {askBack && (
            <Ask title={tr('Back to OpenMower?')} yes={tr('Back to OpenMower')} locked={locked} onYes={answer('openmower')} onNo={answer()}>
              {checkFailed && <p className={local.error}>{tr(UNLOCKED)}</p>}
              <p>{tr(IN_DOCK)}</p>
              <p>{tr("MowBite OS hands its map to OpenMower. What OpenMower can't take is lost, the result says so. If that doesn't work, OpenMower gets its map from before the switch.")}</p>
              {!!s.status.os_drop && <p>{tr("OpenMower's version was deleted for the switch, it's downloaded again: that needs the internet and takes a while.")}</p>}
              <p className={local.warn}>{tr(BACK_STARTS)}</p>
              <p>{tr("If MowBite OS doesn't run any more, it still goes back, with OpenMower's map from before the switch.")}</p>
              <p>{tr("MowBite OS's own data stays on the mower for a later switch.")}</p>
            </Ask>
          )}
        </>
      }
    >
      {!switched && result && !told && <LastTime r={result} />}
      {choosing && ask === null && !models?.failed && <OsModelChoice s={s} list={models} locked={locked} onPick={onModel} />}
      {(offer?.state === 'yes' || waits) && !askThere && (
        <>
          <span className={local.dim}>
            {noModel ? tr("Choose the mower first, then MowBite OS can take OpenMower's place.") : tr("MowBite OS can take OpenMower's place on this mower, the way back to OpenMower is the same.")}
          </span>
          <button className={local.control} disabled={locked || !ready} onClick={() => setAsk('os')}>
            {tr('Switch to MowBite OS')}
          </button>
        </>
      )}
      {!left && backButton}
    </Line>
  );
}

// on MowBite OS without the updater's status, where the updater can be next to it: the way back on its own page
const OsBackLink = ({page, checkFailed}: {page: string; checkFailed: boolean}) => (
  <article className={local.part} data-part="os">
    <Head name="MowBite OS" tag={{text: tr('In place of OpenMower'), look: local.badgeNew}} text={PART_TEXT.os} />
    <span className={local.dim}>{tr("The way back to OpenMower is on the MowBite Updater's own page, with the mower idle in the dock.")}</span>
    {checkFailed && <span className={local.error}>{tr(UNLOCKED)}</span>}
    <a className={local.control} href={page} target="_blank" rel="noreferrer">
      {tr('Back to OpenMower')}
    </a>
  </article>
);

// the updater's own page outside the app, wherever the updater is shown
const UpdaterPageLink = ({base, href}: {base: string; href: string}) => (
  <span className={local.dim}>
    {tr('More on its own page, like adding apps, their logs and restoring data:')}{' '}
    <a href={href} target="_blank" rel="noreferrer">
      {base}
    </a>
  </span>
);

// on MowBite OS that took OpenMower's place through the updater: its page next to the OS's own updates
export function UpdaterPageNextToOs() {
  const platform = useOsPlatform();
  const base = useUpdaterPageUrl();
  const theme = useThemeChoice();
  if (platform !== UPDATER_PLATFORM || !base || isDemo()) return null;
  return <UpdaterPageLink base={base} href={`${base}/?theme=${theme}`} />;
}

// the updater itself: the commit it runs, whether there's a newer one and updating it
export function UpdaterCard({
  info,
  s,
  locked,
  off,
  only,
  now,
  anyAuto,
  error,
  page,
  onUpdate,
}: {
  info: SelfInfo;
  s: UpdateState;
  locked: boolean;
  off: boolean;
  only: boolean;
  now: number;
  anyAuto: boolean;
  error: string | null;
  page: {base: string; href: string} | null;
  onUpdate: () => void;
}) {
  const tag = info.available ? tagOf(info.available, freshly(s, 'updater', now)) : null;
  const facts = (
    <About text={off ? undefined : PART_TEXT.host}>
      <Facts running={info.running} channel={tagName(info.tag)} />
    </About>
  );
  const line = {name: PART_NAMES.updater, sub: info.short, tag, start: only, 'data-part': 'updater'};
  const link = page && <UpdaterPageLink {...page} />;
  if (off)
    return (
      <Line {...line} off about={facts}>
        {link}
      </Line>
    );
  return (
    <Line
      {...line}
      about={
        <>
          {facts}
          {info.available === 'local' && <span className={local.dim}>{tr(FROM_REGISTRY)}</span>}
        </>
      }
      notes={
        <>
          {info.result && info.result.level !== 'ok' && <LastTime r={info.result} />}
          <Warn text={error} />
        </>
      }
    >
      {info.result?.level === 'ok' && <LastTime r={info.result} />}
      <UpdateAction available={info.available} inDock={false} locked={locked} onUpdate={onUpdate} />
      {anyAuto && <span className={local.dim}>{tr('It updates itself too, at night with the automatic updates.')}</span>}
      {link}
    </Line>
  );
}

// what the updater can't reach and why, with the line that gives it the folder
function OutOfReachNote({s}: {s: UpdateState}) {
  const away = outOfReach(s);
  if (!away) return null;
  return (
    <div className={local.part}>
      <span className={local.name}>{tr('Out of reach for the updater')}</span>
      {away.self && (
        <>
          <span className={local.dim}>
            {tr('The updater doesn\'t see its own folder {dir}: it forgets its settings and can\'t update itself. Add this line to its "volumes:":', {dir: away.self})}
          </span>
          <pre className={local.code}>{reachLine(away.self)}</pre>
        </>
      )}
      {away.far.map((f) =>
        f.dir === '-' ? (
          <span key={f.name} className={local.dim}>
            {tr('"{name}" runs without a compose file, the updater can\'t update it.', {name: f.name})}
          </span>
        ) : (
          <div key={f.name} className={local.item}>
            <span className={local.dim}>
              {tr(
                '"{name}" is in {dir}. The updater only sees {reach}. Move it there, or add this line to the updater\'s "volumes:":',
                {name: f.name, dir: f.dir, reach: away.reach},
              )}
            </span>
            <pre className={local.code}>{reachLine(f.dir)}</pre>
          </div>
        ),
      )}
    </div>
  );
}

// the tag of an image that has no releases to pick from: the one it pulls again
const imageTag = (s: UpdateState, part: Part) => (s.status[`${part}_available`] ?? '').split(' ')[1]?.split(':').pop() || '–';

const freeText = (s: UpdateState) => {
  const free = freeMb(s);
  return free === null ? null : tr('{gb} GB free', {gb: fmt(free / 1024, 1)});
};

// what can go to make room on the mower, deleted only when asked and confirmed: each image, all of them, the build cache.
// doing: what it does with it right now, its bar where it was tapped: its look (room) or deleting (free:img:<id>,
// free:all, free:cache; the updater only says free:<what>)
function Room({
  s,
  busy,
  doing,
  error,
  onAsk,
}: {
  s: UpdateState;
  busy: boolean;
  doing: {word: string; bar: ReactNode} | null;
  error: string | null;
  onAsk: (word: string, go: () => Promise<void>) => void;
}) {
  const {sure, confirm} = useSure();
  const items = s.room?.items ?? [];
  const cache = s.room?.cache ?? 0;
  const free = freeText(s);
  const barOf = (...words: string[]) => doing && words.includes(doing.word) && doing.bar;
  const button = (word: string, label: string, go: () => Promise<void>) => (
    <button className={[local.control, sure === word ? local.danger : ''].join(' ')} disabled={busy} onClick={() => confirm(word, () => onAsk(word, go))}>
      {sure === word ? tr('Really delete?') : label}
    </button>
  );

  return (
    <div className={local.room}>
      <div className={local.head}>
        <span className={local.name}>{tr('Make room')}</span>
        {free && <span className={local.badge}>{free}</span>}
      </div>
      <span className={local.dim}>
        {tr("What's on the mower that nothing needs: images no container uses and the build cache. Shown is the room each really frees. Nothing is deleted automatically, and versions kept for going back can only be deleted one at a time.")}
      </span>
      {items.map((i) => (
        <div key={i.id} className={local.item}>
          <span className={local.itemName}>{roomLabel(i)}</span>
          <span className={local.dim}>{roomNote(i)}</span>
          <div className={local.row}>
            <span className={local.dim}>{size(i.bytes)}</span>
            {button(`free:img:${i.id}`, tr('Delete'), () => freeRoom({id: i.id}))}
          </div>
          {barOf(`free:img:${i.id}`)}
        </div>
      ))}
      {cache > 0 && (
        <div className={local.item}>
          <span className={local.itemName}>{tr('Build cache')}</span>
          <span className={local.dim}>{tr('The next build of the planner then takes 1–2 minutes longer and needs the internet (shapely is loaded again).')}</span>
          <div className={local.row}>
            <span className={local.dim}>{size(cache)}</span>
            {button('free:cache', tr('Empty it'), () => freeRoom('cache'))}
          </div>
          {barOf('free:cache')}
        </div>
      )}
      {!items.length && !cache && <span className={local.dim}>{tr('Nothing to delete right now.')}</span>}
      {/* (free:img: an image asked for elsewhere, which one the updater doesn't say) */}
      {barOf('room', 'free:all', 'free:img')}
      <Warn text={error} />
      <div className={local.row}>
        <button className={local.control} disabled={busy} onClick={() => onAsk('room', requestRoom)}>
          {tr('Look again')}
        </button>
        {roomLoose(s).length > 1 ? (
          button('free:all', tr('Delete all but the ways back ({size})', {size: size(roomTotal(roomLoose(s)))}), () => freeRoom('all'))
        ) : (
          <span />
        )}
      </div>
    </div>
  );
}

// a request that restarts OpenMower, before it's sent: why null while the updater looks what that ends, then the question,
// up since at (ms)
interface HeldAsk {
  word: string;
  send: () => void;
  why: Held | null;
  at: number;
}

// a request as the updater notes it when it takes it (taken): now:<part>, now:all, back:<part>, nokeep:<part>, self,
// check, room, free:img|all|cache. here free:img:<id>, to show it at its image
type Asked = {word: string; at: number};

// where a request without an answer is said: on the line it was tapped on
function whereOf(word: string): string {
  const [k, v] = word.split(':');
  if (k === 'now' || k === 'back' || k === 'nokeep') return v;
  if (k === 'self') return 'updater';
  if (k === 'switch') return 'os';
  if (k === 'room' || k === 'free') return 'room';
  return 'top';
}

// the updater on the mower (lib/autoUpdate): how many updates there are and all of them at once, a line for each part
// with what runs and whether there's something new, opened up its channel and updating it now and at night, the run going
// on step by step where it was asked for, then when it updates by itself, the count, the free space and the log. what's
// tapped shows at once and locks the buttons until the updater is done with it
// unset: told whether the steps to set the updater up show (MowBite's container and no updater answers), once known
export function AutoUpdate({unset}: {unset?: (yes: boolean) => void} = {}) {
  const goingOff = useGoingOff();
  const om = useOpenMower();
  const mowbiteOs = useMowbiteOs();
  const platform = useOsPlatform();
  const setup = useSetup();
  const setupFailed = safetyFailed(setup);
  const [s, setS] = useState<UpdateState | null | undefined>(undefined);
  const [error, setError] = useState<{text: string; where: string} | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [held, setHeld] = useState<HeldAsk | null>(null);
  // the container doesn't answer for a while (MowBite restarting after its update): what came last stays
  const [lost, setLost] = useState(false);
  // this device's clock, by the second while it's on something
  const [clock, setClock] = useState(() => Date.now() / 1000);
  const page = useUpdaterPageUrl();
  const methods = useRpcMethods();
  const osCounts = !!methods?.has(RPC.countGet);
  // the OS hands the way back to the updater itself (OpenMowerBack, api 97)
  const osBack = !!methods?.has(RPC.openmowerStatus);
  const theme = useThemeChoice();
  const container = useContainer();
  const fast = useRef(false);
  const restartingRef = useRef(false);
  // loads without an answer in a row: a moment without one in a weak wlan isn't one
  const misses = useRef(0);
  // counts taps that change something: an answer asked for before the last one is older than what's shown
  const tapped = useRef(0);
  // an updater answered on this page already
  const seenRef = useRef(false);
  // where the updater's page is: from MowBite's container, else next to MowBite
  const [where, setWhere] = useState<string | null>(null);
  useEffect(() => {
    if (!isDemo()) void updaterWhere().then(setWhere);
  }, []);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    // (its own restart on a new version at once: it says so itself)
    const miss = () => {
      misses.current++;
      if (misses.current >= 2 || restartingRef.current) setLost(true);
    };
    const load = () => {
      const at = tapped.current;
      return loadUpdate()
        .then(
          (x) => {
            if (stop || at !== tapped.current) return;
            // the updater restarting on its new version answers nothing for a moment, one that answered before and
            // doesn't now (10 s and no answer) is out of reach: what came last stays, it isn't one never set up
            if (!x && (restartingRef.current || seenRef.current)) return miss();
            setS(x);
            misses.current = 0;
            setLost(false);
            if (x) seenRef.current = true;
            restartingRef.current = !!x && !!selfInfo(x)?.restarting;
            const on = !!x && working(x);
            fast.current = on;
            // (done with what was asked: an answer from after the request, which shows it asked or taken until then)
            if (!on) setAsked(null);
            // (a run begun elsewhere: what it finds may be another one then)
            if (x?.status.result === 'running') setHeld(null);
          },
          () => {
            if (stop) return;
            miss();
            setS((last) => (last === undefined ? null : last));
          },
        )
        // what it does shows up while the page is open, every 2 seconds while it's on something
        .finally(() => {
          if (!stop) timer = setTimeout(load, fast.current ? 2000 : 5000);
        });
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, []);

  // (dropped with the question, by another request or a run begun elsewhere)
  useEffect(() => {
    if (!held || held.why) return;
    const look = new AbortController();
    void lookHeld(look.signal).then((why) => {
      if (look.signal.aborted) return;
      if (why === 'none') held.send();
      else setHeld({...held, why, at: Date.now()});
    });
    return () => look.abort();
  }, [held]);

  // the time on the bars, by the second while it's on something
  const on = !!s && (working(s) || asked !== null);
  useEffect(() => {
    if (!on) return;
    const tick = setInterval(() => setClock(Date.now() / 1000), 1000);
    return () => clearInterval(tick);
  }, [on]);

  const steps = s === null && platform !== UPDATER_PLATFORM && !isDemo() && !!container;
  useEffect(() => {
    if (s !== undefined) unset?.(steps);
  }, [s, steps, unset]);

  // the updater's page: from MowBite's container, else next to MowBite
  const base = where || page;
  const pageLink = `${base}/?theme=${theme}`;
  const updaterPage = base && !isDemo() ? {base, href: pageLink} : null;
  // (with an updater the number of updates is the heading, on MowBite OS the page has one)
  const heading = !mowbiteOs && <h2>{tr('On the mower')}</h2>;
  if (s === undefined) return heading;
  if (!s) {
    if (platform === UPDATER_PLATFORM) return osBack ? null : <OsBackLink page={pageLink} checkFailed={setupFailed} />;
    if (isDemo()) return heading;
    if (steps)
      return (
        <>
          {heading}
          <AddUpdater />
          {!osCounts && <CountSwitch load={loadAppCount} save={saveAppCount} />}
        </>
      );
    // (an updater the app can't reach through MowBite's container still has its own page)
    return (
      <>
        {heading}
        {om && <span className={local.dim}>{tr('Only when MowBite runs as a container on the mower.')}</span>}
        {base && <UpdaterPageLink base={base} href={pageLink} />}
      </>
    );
  }

  const st = s;
  // the updater's times count by the mower's clock
  const now = clock + (st.skew ?? 0);
  const running = st.status.result === 'running';
  const self = selfInfo(st, now);
  const restarting = !!self?.restarting;
  const tk = taken(st, now);
  // what's asked: tapped here, or taken by the updater. since when, null when it isn't
  const words = [...(asked ? [asked.word] : []), ...(tk?.what ?? [])];
  const sinceOf = (word: string) => (asked?.word === word ? asked.at : tk?.what.includes(word) ? tk.since : null);
  const lookSince = lookingSince(st, now) ?? sinceOf('check');
  const checking = lookSince !== null;
  // a look alone locks only its own button: a request stops it, it looks again afterwards
  const lookingHeld = !!held && !held.why;
  const onIt = lost || st.requested || running || restarting || lookingHeld || words.some((w) => w !== 'check');
  const busy = onIt || goingOff;
  const errorAt = (place: string) => (error?.where === place ? error.text : null);

  const set = (patch: Record<string, string | number>, place: string, then?: () => void) => {
    const conf: UpdateConf = {...st.conf, ...patch};
    tapped.current++;
    setS({...st, conf});
    setError(null);
    saveUpdateConf(patch).then(then, () => setError({text: tr('Not saved, the mower did not answer.'), where: place}));
  };
  const ask = (word: string, go: () => Promise<void>) => {
    setHeld(null);
    setAsked({word, at: mowerNow(s)});
    tapped.current++;
    fast.current = true;
    setError(null);
    // (a look started before the request arrived still saw none, it doesn't free the buttons)
    go().then(
      () => {
        tapped.current++;
      },
      () => {
        setAsked(null);
        setError({text: tr('The mower did not answer.'), where: whereOf(word)});
      },
    );
  };
  // what restarts OpenMower: asked for at once only when that ends nothing it waits for, else a question first
  const askHeld = (word: string, go: () => Promise<void>) => {
    if (!restartsOpenMower(st, word)) return ask(word, go);
    setError(null);
    setHeld({word, send: () => ask(word, go), why: null, at: 0});
  };
  const heldAt = (place: string) =>
    held && !current && whereOf(held.word) === place ? <HeldQuestion held={held} locked={busy} onYes={held.send} onNo={() => setHeld(null)} /> : null;
  // another channel: looked for at once, what's new there shows
  const pick = (part: Part) => (patch: Record<string, string | number>) => set(patch, part, () => ask('check', requestCheck));
  const parts = partsOf(st);
  const autoParts = parts.filter((p) => st.conf[`${p.id}_auto`] === 1);
  const anyAuto = autoParts.length > 0;
  const days = st.conf.days === 'daily' ? [] : st.conf.days.split(',').map(Number);
  const toggleDay = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
    // the last day taken away would be every night: that day stays, off is the switch of each app
    if (!next.length) return;
    set({days: next.length < 7 ? next.join(',') : 'daily'}, 'schedule');
  };
  const log = [...st.log].reverse().join('\n');

  // the run to show: its step now, the updater's restart on its new version, or one asked for that it hasn't begun yet
  // (from the tap on). its getting ready counted from the tap
  const queue = runParts(st);
  const tapAt = (part: Part) => sinceOf(part === 'updater' ? 'self' : `now:${part}`) ?? sinceOf('now:all');
  const asRun = (part: Part, step: Progress['step'], since: number): Progress => ({part, step, pct: null, since});
  let current: Progress | null = progressOf(st) ?? (self?.restarting ? asRun('updater', 'restart', self.restarting) : null);
  if (!current && running && queue.length) current = asRun(queue[0], words.includes(`back:${queue[0]}`) ? 'back' : 'prepare', tapAt(queue[0]) ?? 0);
  for (const w of words) {
    if (current) break;
    const [k, v] = w.split(':');
    const t = sinceOf(w) ?? 0;
    if (k === 'self') current = asRun('updater', 'prepare', t);
    else if (k === 'now' && v === 'all') current = asRun('', 'prepare', t);
    else if ((k === 'now' || k === 'nokeep') && v) current = asRun(v, 'prepare', t);
    else if (k === 'back' && v) current = asRun(v, 'back', t);
    else if (k === 'switch') current = asRun('os', v === 'openmower' ? 'export' : 'prepare', t);
  }
  if (current?.step === 'prepare' && current.part) {
    const t = tapAt(current.part);
    if (t && (!current.since || t < current.since)) current = {...current, since: t};
  }
  // all of them asked for: the run where that button was, else in place of the part's line
  const all = !!current && (words.includes('now:all') || queue.length > 1 || !current.part);
  // (taken back as asked: the updater says so only until its run begins, this page until it's done)
  const askedBack = !!current && words.includes(`back:${current.part}`);
  const back = askedBack || current?.step === 'back';
  const nameOf = (part: Part) => (part ? partName(st, part) : tr('Everything'));
  // (a switch to MowBite OS or back)
  const way = current?.part === 'os' ? osWayOf(st, current, words.find((w) => w.startsWith('switch:'))) : undefined;
  const doing = current
    ? (running && runResult(st)) ||
      (way ? osHead(way) : runTitle(nameOf(current.part), back))
    : null;
  const run = current && (
    <Running
      s={st}
      p={current}
      name={nameOf(current.part)}
      now={now}
      asked={askedBack}
      follow={asked !== null}
      way={way}
      away={!!way && (lost || osOnItsPage(st, current, way))}
      page={pageLink}
    >
      {current.part === 'updater' && self?.restarting && (
        <Note look={os.info} title={tr('Restarting the updater, this comes back by itself')}>
          {tr("For a few seconds nothing arrives here. That's not an error, the mower drives and mows on as usual.")}
        </Note>
      )}
      {lost && current.part === 'mowbite' && <span className={local.dim}>{tr("MowBite isn't answering right now, it's probably restarting.")}</span>}
    </Running>
  );
  const roomWord = words.find((w) => w === 'room' || w.startsWith('free:'));
  const roomDoing = roomWord
    ? {word: roomWord, bar: <Busy label={roomWord === 'room' ? tr('Checking what can go…') : tr('Deleting…')} detail={elapsed(sinceOf(roomWord) ?? 0, now)} />}
    : null;

  const noFw = noFirmware(st);
  const newParts = partsWithNews(st);
  const count = newParts.length + (self?.available === 'yes' ? 1 : 0);
  const firmware = parts.some((p) => partInfo(st, p.id).available === 'firmware');
  // (not while one runs: the last of all of them would open by itself then)
  const only = !current && count === 1 ? (newParts[0]?.id ?? 'updater') : null;
  const free = freeText(st);
  // MowBite on the mower is another version than this page: after its update, the page needs loading again
  const onMower = (st.status.mowbite_running ?? '').split(' ')[0];
  // (only the mower this page comes from: another one picked can run another version for good)
  const reload = pageFromMower() && !isDemo() && !running && /^\d/.test(onMower) && onMower !== APP_VERSION;
  const since = silentSince(st);
  const waited = !current && !running && runResult(st);

  return (
    <div className={local.panel}>
      {/* (one part's update says so on its line, like MowBite OS's view) */}
      {(!current || all) && (
        <div className={local.top}>
          <h2 className={local.heading}>{doing || (noFw ? tr('Firmware missing') : !count && firmware ? tr(TAG.firmware) : countText(count))}</h2>
          <span className={local.dim}>
            {lastChecked(st) && `${tr('Checked: {t}', {t: lastChecked(st)!})} · `}
            <button className={local.look} data-flat="tall" disabled={busy || checking} onClick={() => ask('check', requestCheck)}>
              {checking ? tr('Checking…') : tr('Check for updates')}
            </button>
          </span>
        </div>
      )}
      {all && run}
      {!current && count > 1 && (
        <>
          {heldAt('all') ?? (
            <button className={local.control} data-primary disabled={busy || !!held} onClick={() => askHeld('now:all', () => requestUpdate())}>
              {tr('Update all')}
            </button>
          )}
          <span className={local.dim}>{tr(newParts.some((p) => p.gate !== 'none') ? IN_DOCK : RIGHT_AWAY)}</span>
        </>
      )}
      <Warn text={errorAt('all')} />
      {lookSince !== null && !current && <Busy label={tr('Looking for updates')} detail={elapsed(lookSince, now)} />}
      {onIt && !current && !roomDoing && !lost && !lookingHeld && <span className={local.dim}>{tr('asked, within a minute…')}</span>}
      {waited && <Note look={local.warn}>{waited}</Note>}
      {lost && !restarting && current?.part !== 'mowbite' && !way && (
        <span className={local.warn}>{tr('No connection to the updater. Showing its last status.')}</span>
      )}
      {!lost && !updaterAlive(st) && !isDemo() && (
        <span className={local.warn}>
          {since
            ? tr("The updater hasn't given a sign of life since {t}, it may be stuck or restarting. Showing its last status.", {t: since})
            : tr("The updater doesn't give a sign of life, it may be stuck or restarting.")}
        </span>
      )}
      <Warn text={errorAt('top')} />

      <OutOfReachNote s={st} />

      <div className={local.lines}>
        {parts.map((p) =>
          p.id === current?.part && !all ? (
            <div key={p.id} className={local.going}>
              {run}
            </div>
          ) : (
            <PartCard
              key={p.id}
              p={p}
              s={st}
              locked={busy}
              off={!!current}
              only={only === p.id}
              queued={!!current && queue.indexOf(p.id) > queue.indexOf(current.part)}
              now={now}
              error={errorAt(p.id)}
              page={updaterPage?.href ?? null}
              onConf={(patch) => set(patch, p.id)}
              onChannel={pick(p.id)}
              onUpdate={() => askHeld(`now:${p.id}`, () => requestUpdate(p.id))}
              onBack={() => askHeld(`back:${p.id}`, () => requestBack(p.id))}
              onNoKeep={() => askHeld(`nokeep:${p.id}`, () => requestNoKeep(p.id))}
              held={heldAt(p.id)}
            >
              {p.id === 'mowbite' && reload && <ReloadNote v={onMower} page={APP_VERSION} />}
            </PartCard>
          ),
        )}
        {way ? (
          <div className={local.going}>{run}</div>
        ) : (
          <OsSwitchCard
            s={st}
            locked={busy}
            off={!!current}
            now={now}
            error={errorAt('os')}
            checkFailed={setupFailed || st.status.os_safety === 'check_failed'}
            released={!!setup?.safety.open}
            page={pageLink}
            onSwitch={(to) => ask(`switch:${to}`, () => requestSwitch(to))}
            onModel={(key) => set({os_model: key}, 'os', () => ask('check', requestCheck))}
          />
        )}
        {self &&
          (current?.part === 'updater' && !all ? (
            <div className={local.going}>{run}</div>
          ) : (
            <UpdaterCard
              info={self}
              s={st}
              locked={busy}
              off={!!current}
              only={only === 'updater'}
              now={now}
              anyAuto={anyAuto}
              error={errorAt('updater')}
              page={updaterPage}
              onUpdate={() => ask('self', requestSelf)}
            />
          ))}
      </div>
      {current && <span className={local.dim}>{tr('The other parts can only be changed after it: always one update after the other.')}</span>}

      <div className={local.lines}>
        {anyAuto && !current && (
          <Line
            data-row="night"
            name={tr('Automatically at night')}
            sub={[
              ...autoParts.map((p) => tr(p.name)),
              `${tr('at')} ${st.conf.at}`,
              ...(st.conf.days === 'daily' ? [tr('every night')] : days.map((d) => tr(WEEKDAYS[d - 1]))),
            ].join(', ')}
            notes={<Warn text={errorAt('schedule')} />}
          >
            <div className={os.window}>
              <span className={local.dim}>{tr('at')}</span>
              <input
                className={local.control}
                type="time"
                aria-label={tr('At')}
                value={st.conf.at}
                onChange={(e) => e.target.value && set({at: e.target.value}, 'schedule')}
              />
              <label className={local.check}>
                <input type="checkbox" checked={st.conf.days === 'daily'} onChange={(e) => set({days: e.target.checked ? 'daily' : '7'}, 'schedule')} />
                {tr('every night')}
              </label>
            </div>
            {st.conf.days !== 'daily' && (
              <div className={local.days} role="group" aria-label={tr('Days')}>
                {WEEKDAYS.map((d, i) => (
                  <button
                    key={d}
                    aria-pressed={days.includes(i + 1)}
                    className={local.control}
                    onClick={() => toggleDay(i + 1)}
                  >
                    {tr(d)}
                  </button>
                ))}
              </div>
            )}
            <span className={local.dim}>
              {tr(
                "Only when the mower is idle in the dock. If it isn't, the updater tries again every 10 minutes for 3 hours. If a new version doesn't start, the previous one comes back by itself.",
              )}
            </span>
          </Line>
        )}
        {/* (MowBite OS counts the mower itself (OsCount), the updater doesn't then) */}
        {'count' in st.conf && !osCounts && (
          <div className={local.count} data-count>
            <SwitchLine
              className={local.toggle}
              checked={st.conf.count === 1}
              disabled={!!current}
              // MowBite's container too: it counts the mower once the updater is gone. it takes an off over from the
              // updater by itself when this doesn't reach it (count.sh)
              onChange={(on) => {
                set({count: on ? 1 : 0}, 'count');
                saveAppCount(on).catch(() => {});
              }}
            >
              <span className={local.name}>{tr('Count this mower')}</span>
            </SwitchLine>
            <span className={local.dim}>{tr(COUNT_TEXT)}</span>
            <Warn text={errorAt('count')} />
          </div>
        )}
        <Line
          data-row="advanced"
          name={tr('Advanced')}
          sub={[free ? `${tr('Make room')} (${free})` : tr('Make room'), ...(log ? [tr('Log')] : [])].join(', ')}
          folded={
            <>
              {roomDoing?.bar}
              <Warn text={errorAt('room')} />
            </>
          }
        >
          <Room s={st} busy={busy} doing={roomDoing} error={errorAt('room')} onAsk={ask} />
          {log && (
            <details className={local.item}>
              <summary className={local.dim}>{tr('Log')}</summary>
              <div className={local.row}>
                <span className={local.dim}>{tr('newest at the top')}</span>
                <CopyButton text={log} className={local.control} />
              </div>
              <pre className={local.log}>{log}</pre>
            </details>
          )}
        </Line>
      </div>
      {(!self || (current?.part === 'updater' && !all)) && updaterPage && <UpdaterPageLink {...updaterPage} />}
    </div>
  );
}
