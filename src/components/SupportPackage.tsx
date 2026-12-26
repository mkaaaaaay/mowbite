'use client';

import {useMowerMap, type MowerMap} from '@/hooks/useMowerMap';
import {numParam, useMowerParams} from '@/hooks/useMowerParams';
import {stateNow} from '@/hooks/useMowerState';
import {size} from '@/lib/autoUpdate';
import {clock, fileStamp} from '@/lib/dates';
import type {Run} from '@/lib/events';
import {useHost} from '@/lib/hostOs';
import {tr} from '@/lib/i18n';
import {loadIncidents} from '@/lib/incidents';
import {useMowbiteOs} from '@/lib/mowerOs';
import {mowerList} from '@/lib/mowers';
import {isApp} from '@/lib/native';
import {answerError} from '@/lib/rpcText';
import {saveFile} from '@/lib/saveFile';
import {settingsStore} from '@/lib/settings';
import {collect, type Why} from '@/lib/support/collect';
import type {Hit} from '@/lib/support/check';
import {buildParts, gardenFile, knownOf, MAX_ZIP, pack, withNote, type Built, type Packed} from '@/lib/support/pack';
import {gardenExport} from '@/lib/gardenExport';
import {PARAM, RPC} from '@/lib/openmower';
import {rpcMethods} from '@/lib/rpc';
import {loadPlannerSettings} from '@/lib/mowerBody';
import type {Kind} from '@/lib/support/redact';
import {APP_VERSION} from '@/lib/updates';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Sheet} from './setup/Sheet';
import sheet from './setup/Sheet.module.css';
import styles from './SupportPackage.module.css';

// The support package (lib/support): collected from the mower looked at, filtered and packed on the phone, every part
// shown as it is in the zip before the owner saves or shares it. Nothing is uploaded.

const DAY = 86400;
const SPANS: [number, string][] = [
  [1, 'The last 24 hours'],
  [3, 'The last 3 days'],
  [7, 'The last 7 days'],
];
// the most of a part the preview shows, more freezes a phone
const PREVIEW = 32 << 10;
// a note is packed again this long after the last key
const NOTE_MS = 800;

const SOURCES: Record<string, string> = {
  'gps log': 'GPS log',
  track: 'Track',
  plans: 'Plans',
  'mower log': 'Mower log',
  'planner log': 'Planner log',
  events: 'Events',
  version: 'Versions',
  updater: 'Updater',
  'planner settings': 'Planner settings',
  'kept parameters': 'Settings kept after a restart',
  schedule: 'Schedule',
  system: "Mower's computer",
  stats: 'Statistics',
  battery: 'Battery',
  sensors: 'Sensors',
  'map at the start': 'Map at the start',
  'parameters at the start': 'Settings at the start',
  'planner at the start': 'Planner at the start',
  geometry: 'Mower dimensions',
  'stop book': 'Stop book',
  incidents: 'Blackbox',
  obstacles: 'Obstacles',
  setup: 'Setup',
  'firmware measurement': 'Firmware measurement',
  cameras: 'Cameras',
};

const PARTS: Record<string, string> = {
  'manifest.json': 'List of contents',
  'summary.txt': 'Summary: versions, state, problems, timeline',
  'versions.json': 'Versions',
  'state.json': 'State and what the mower can do',
  'settings.json': 'Settings of the mower and the planner, schedule',
  'events.json': 'Events',
  'log.txt': 'Mower log',
  'planner-log.txt': 'Planner log',
  'machine.tsv': 'Sensors and computer values',
  'stats.json': 'Statistics and battery',
  'stops.json': 'Stop book',
  'setup.json': 'Setup and firmware measurement',
  'note.txt': 'Your note',
  'garden.json': 'Shape of the garden, without its location and without names',
  'track.tsv': 'The driven track',
  'obstacles.json': 'Obstacles seen, without photos',
};

type Reason = Why | 'not chosen' | 'too large';
const WHY: Record<Reason, string> = {
  'no answer': 'left out: the mower did not answer',
  'not on this mower': 'left out: not on this mower',
  'not chosen': 'not chosen',
  'too large': 'too large',
};

// what was replaced or found, by what it is to the owner
const REPLACED: {one: string; many: string; a: string; kinds: Kind[]}[] = [
  {one: '1 address', many: '{n} addresses', a: 'an address', kinds: ['ip', 'mac', 'host', 'email', 'push']},
  {one: '1 name', many: '{n} names', a: 'a name', kinds: ['ssid', 'user', 'area', 'mower']},
  {one: '1 login', many: '{n} logins', a: 'a login', kinds: ['ntrip', 'secret']},
  {one: '1 location', many: '{n} locations', a: 'a location', kinds: ['place']},
];

const partName = (name: string) => (PARTS[name] ? tr(PARTS[name]) : name);
const sourceName = (name: string) => (SOURCES[name] ? tr(SOURCES[name]) : name);

function replacedText(r: Built['replaced']): string | null {
  const list = REPLACED.map(({one, many, kinds}) => {
    const n = kinds.reduce((sum, k) => sum + (r[k] ?? 0), 0);
    return n === 0 ? null : n === 1 ? tr(one) : tr(many, {n});
  }).filter(Boolean);
  return list.length ? tr('Replaced: {list}', {list: list.join(', ')}) : null;
}

// what the final check found, a sentence per part; the list of contents can't be left out, a hit there is the app's.
// the check can be wrong (a number that only looks like a place): the owner looks and decides
function hitsText(hits: Hit[]): string {
  const byPart = new Map<string, Set<Kind>>();
  for (const h of hits) byPart.set(h.part, (byPart.get(h.part) ?? new Set()).add(h.kind));
  return [...byPart]
    .map(([part, kinds]) => {
      const what = REPLACED.filter((g) => g.kinds.some((k) => kinds.has(k)))
        .map((g) => tr(g.a))
        .join(', ');
      return part === 'manifest.json'
        ? tr('Something that must not leave is still in the list of contents ({what}). That is a bug in the app, let us know.', {what})
        : tr('There may still be something private in “{part}” ({what}). Look at it above, then leave it out or save anyway.', {part: partName(part), what});
    })
    .join(' ');
}

// the known values of the mower looked at: also the app's mowers, where the page came from (not in the app, not
// localhost) and the wifi MowBite OS joined; never in a file
const knownHere = (c: Parameters<typeof knownOf>[0], params: Record<string, unknown>, map: MowerMap | null, ssid: string | null | undefined) =>
  knownOf(c, {params, map, mowers: mowerList(), here: !isApp() && location.hostname !== 'localhost' ? location.hostname : undefined, ssid: ssid ? [ssid] : []});

type Phase = {kind: 'collecting'; done: [string, 'done' | Why][]} | {kind: 'ready'; built: Built} | {kind: 'failed'; reason: string};

// a run's package (its time ±60 s), else the last days
export function SupportSheet({run, onClose}: {run?: Run; onClose: () => void}) {
  const [days, setDays] = useState(1);
  const [typed, setTyped] = useState('');
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());

  return (
    <Sheet title={tr('Support package')} sub={run ? tr('Run {start} – {end}', {start: clock(run.start), end: clock(run.end)}) : undefined} onClose={onClose}>
      <div className={sheet.list} data-support>
        <p className={sheet.limit}>
          {tr(
            'One file with what the mower did, its settings and its log, to look into a problem. The app uploads nothing: you save the file and give it to whoever asked for it.',
          )}
        </p>
        <p className={sheet.limit}>{tr('Not in it: where your garden is, logins and passwords, the name of your Wi-Fi, addresses, photos.')}</p>
        {!run && (
          <fieldset className={sheet.list}>
            {SPANS.map(([d, label]) => (
              <label key={d} className={sheet.choice}>
                <input type="radio" name="support-span" checked={days === d} onChange={() => setDays(d)} />
                {tr(label)}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      {/* collected again from the start for another span */}
      <Contents key={days} run={run} days={days} typed={typed} setTyped={setTyped} off={off} setOff={setOff} onClose={onClose} />
    </Sheet>
  );
}

// what the sheet shows of one span: the sources as they come in, then the parts, what's left out and why, the note
// and the buttons
function Contents({
  run,
  days,
  typed,
  setTyped,
  off,
  setOff,
  onClose,
}: {
  run?: Run;
  days: number;
  typed: string;
  setTyped: (s: string) => void;
  off: ReadonlySet<string>;
  setOff: (f: (off: ReadonlySet<string>) => ReadonlySet<string>) => void;
  onClose: () => void;
}) {
  const params = useMowerParams();
  const map = useMowerMap();
  const os = useMowbiteOs();
  const ssid = useHost()?.wifi?.ssid;
  const [phase, setPhase] = useState<Phase>({kind: 'collecting', done: []});
  const [note, setNote] = useState(typed);
  const [result, setResult] = useState<{built: Built; off: ReadonlySet<string>; packed: Packed} | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [recordings, setRecordings] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // what the build takes as it is when the sources are in, not a reason to collect again
  const now = useRef({params, map, os, ssid, run});
  useEffect(() => {
    now.current = {params, map, os, ssid, run};
  });

  useEffect(() => {
    let live = true;
    const {os, run} = now.current;
    const to = run ? run.end + 60 : Date.now() / 1000;
    const from = run ? run.start - 60 : to - days * DAY;
    collect({
      from,
      to,
      events: run?.events,
      start: run?.start,
      os,
      progress: (source, result) => live && setPhase((p) => (p.kind === 'collecting' ? {kind: 'collecting', done: [...p.done, [source, result]]} : p)),
    })
      .then((c) => {
        if (!live) return;
        const n = now.current;
        const built = buildParts({
          c,
          from,
          to,
          run,
          created: Date.now() / 1000,
          appVersion: APP_VERSION,
          os: n.os,
          params: n.params,
          map: n.map,
          state: stateNow(),
          sizes: settingsStore.snapshot().mower,
          gpsLimit: numParam(n.params, PARAM.maxPositionAccuracy, n.os) ?? 0.2,
          known: knownHere(c, n.params, n.map, n.ssid),
        });
        setPhase({kind: 'ready', built});
      })
      .catch((e) => live && setPhase({kind: 'failed', reason: answerError(e)}));
    // the blackbox is apart: only said when it has a recording in the window
    if (os)
      loadIncidents()
        .then((list) => live && setRecordings(list.some((i) => i.created >= from && i.created <= to)))
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [days]);

  // the note goes in after a pause in typing, each key would pack again
  useEffect(() => {
    const t = setTimeout(() => setNote(typed), NOTE_MS);
    return () => clearTimeout(t);
  }, [typed]);

  const ready = phase.kind === 'ready' ? phase.built : null;
  const built = useMemo(() => ready && withNote(ready, note), [ready, note]);
  // the package of what's chosen now, null while it's packed
  const packed = result && result.built === built && result.off === off ? result.packed : null;
  useEffect(() => {
    if (!built) return;
    let live = true;
    pack(built, (name) => !off.has(name)).then(
      (p) => live && setResult({built, off, packed: p}),
      (e) => live && setPhase({kind: 'failed', reason: answerError(e)}),
    );
    return () => {
      live = false;
    };
  }, [built, off]);

  // the parts with a hit that can be left out (not the list of contents)
  const found = packed && 'hits' in packed ? [...new Set(packed.hits.map((h) => h.part))].filter((p) => p !== 'manifest.json') : [];
  const save = () => {
    if (!packed || !('zip' in packed)) return;
    setSaid(null);
    saveFile(`mowbite-support-${fileStamp(new Date((run?.start ?? Date.now() / 1000) * 1000))}.zip`, packed.zip, 'application/zip').catch((e) =>
      setSaid(tr('Could not save the file: {reason}', {reason: answerError(e)})),
    );
  };

  return (
    <>
      <div className={sheet.list}>
        {phase.kind === 'collecting' && (
          <div aria-live="polite" data-progress>
            <p className={sheet.limit}>{tr('Collecting…')}</p>
            <ul className={`${sheet.list} ${styles.bare}`}>
              {phase.done.map(([source, result]) => (
                <li key={source} className={sheet.limit} data-source={source} data-result={result}>
                  {result === 'done' ? tr('{source}: done', {source: sourceName(source)}) : `${sourceName(source)}: ${tr(WHY[result])}`}
                </li>
              ))}
            </ul>
          </div>
        )}
        {phase.kind === 'failed' && (
          <p className={sheet.warn} role="alert">
            {tr('Could not make the package: {reason}', {reason: phase.reason})}
          </p>
        )}
        {built && <Parts built={built} packed={packed} off={off} setOff={setOff} shown={shown} setShown={setShown} />}
        {built && recordings && <p className={sheet.limit}>{tr('There is a blackbox recording for this time. Download it separately under Blackbox.')}</p>}
        {built && !packed && <p className={sheet.limit}>{tr('Packing…')}</p>}
        {packed && !packed.ok && (
          <p className={sheet.warn} role="alert" data-error>
            {'hits' in packed
              ? hitsText(packed.hits)
              : tr('The package is {size}, at most {max} are allowed. Leave out a part and try again.', {size: size(packed.size), max: size(MAX_ZIP)})}
          </p>
        )}
        {packed && 'hits' in packed && (
          <div className={sheet.buttons} data-hits>
            {found.length > 0 && (
              <button type="button" className={sheet.button} onClick={() => setOff((o) => new Set([...o, ...found]))} data-leave-out>
                {found.length === 1 ? tr('Without this part') : tr('Without these parts')}
              </button>
            )}
            <button type="button" className={sheet.button} onClick={save} data-save-anyway>
              {tr('Save anyway')}
            </button>
          </div>
        )}
        <label className={sheet.field}>
          {tr('What happened? (optional)')}
          <textarea value={typed} maxLength={4000} onChange={(e) => setTyped(e.target.value)} data-note />
        </label>
        {said && (
          <p className={sheet.warn} role="alert">
            {said}
          </p>
        )}
      </div>
      <div className={sheet.buttons}>
        <button type="button" className={sheet.button} onClick={onClose}>
          {tr('Close')}
        </button>
        <button type="button" className={sheet.button} data-primary disabled={!packed?.ok} data-save onClick={save}>
          {tr('Save the file')}
        </button>
      </div>
    </>
  );
}

// the parts with their boxes and sizes, a tapped one shown as it is in the zip; what isn't in it and why, what was replaced
function Parts({
  built,
  packed,
  off,
  setOff,
  shown,
  setShown,
}: {
  built: Built;
  packed: Packed | null;
  off: ReadonlySet<string>;
  setOff: (f: (off: ReadonlySet<string>) => ReadonlySet<string>) => void;
  shown: string | null;
  setShown: (name: string | null) => void;
}) {
  const files = packed && 'files' in packed ? packed.files : null;
  const fileOf = (name: string) => files?.find((f) => f.name === name);
  // the preview reads the zip read back; without a package the parts as they would go in
  const preview = shown === null ? null : (fileOf(shown) ?? built.parts.find((x) => x.name === shown && !off.has(x.name)));
  const toggle = (name: string) => setOff((o) => (o.has(name) ? new Set([...o].filter((x) => x !== name)) : new Set([...o, name])));
  const row = (name: string, part?: Built['parts'][number]) => {
    const file = fileOf(name);
    return (
      <li key={name} className={sheet.check} data-part={name}>
        {part ? <input type="checkbox" checked={!off.has(name)} onChange={() => toggle(name)} aria-label={partName(name)} /> : <span className={styles.box} />}
        <button type="button" className={styles.part} data-flat="line" onClick={() => setShown(shown === name ? null : name)} aria-expanded={shown === name} disabled={!file && !part}>
          <span>{partName(name)}</span>
          <small>
            {name}
            {file && ` · ${size(file.size)}`}
            {part?.cut && ` · ${tr('shortened: older lines left out')}`}
          </small>
        </button>
      </li>
    );
  };
  const left: [string, Reason][] = [
    ...(Object.entries(built.missing) as [string, Why][]).map(([n, why]): [string, Reason] => [sourceName(n), why]),
    ...built.tooLarge.map((n): [string, Reason] => [partName(n), 'too large']),
    ...[...off].map((n): [string, Reason] => [partName(n), 'not chosen']),
    // a part the zip had no room for
    ...(packed && 'left' in packed ? packed.left : []).filter((l) => l.why === 'too large' && !built.tooLarge.includes(l.name)).map((l): [string, Reason] => [partName(l.name), 'too large']),
  ];
  const replaced = replacedText(built.replaced);
  return (
    <>
      <ul className={`${sheet.list} ${styles.bare}`}>
        {row('manifest.json')}
        {built.parts.map((p) => row(p.name, p))}
      </ul>
      {preview && (
        <div className={styles.preview} data-preview={preview.name}>
          {preview.text.length > PREVIEW && 'size' in preview && (
            <p className={sheet.limit}>{tr('Showing the first {shown} of {size}.', {shown: size(PREVIEW), size: size(preview.size)})}</p>
          )}
          <pre>{preview.text.slice(0, PREVIEW)}</pre>
        </div>
      )}
      {left.length > 0 && (
        <div data-left-out>
          <p className={sheet.limit}>{tr('Not in the package')}</p>
          <ul className={`${sheet.list} ${styles.bare}`}>
            {left.map(([name, why]) => (
              <li key={name + why} className={sheet.limit}>
                {name}: {tr(WHY[why])}
              </li>
            ))}
          </ul>
        </div>
      )}
      {replaced && <p className={sheet.limit}>{replaced}</p>}
    </>
  );
}

// the button that opens it, at a run or in the settings
export function SupportButton({run, className, label}: {run?: Run; className?: string; label: string}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} data-flat={!className || undefined} onClick={() => setOpen(true)} data-support-open>
        {label}
      </button>
      {open && <SupportSheet run={run} onClose={() => setOpen(false)} />}
    </>
  );
}

// the garden on its own (lib/gardenExport), without a run: from the settings
export function GardenDownload({className}: {className?: string}) {
  const params = useMowerParams();
  const map = useMowerMap();
  const ssid = useHost()?.wifi?.ssid;
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // a file the final check found something in, saved only when the owner says so
  const [held, setHeld] = useState<{name: string; text: string} | null>(null);

  const make = async () => {
    const methods = await rpcMethods();
    const planner = methods?.has(RPC.plannerSettings) ? await loadPlannerSettings(true).catch(() => null) : null;
    const now = Date.now() / 1000;
    const garden = gardenExport({
      created: now,
      appVersion: APP_VERSION,
      methods: methods ? [...methods].sort() : null,
      map,
      planner,
      params,
      sizes: settingsStore.snapshot().mower,
    });
    const file = gardenFile(garden, knownHere({}, params, map, ssid));
    const name = `mowbite-garden-${fileStamp(new Date(now * 1000))}.json`;
    if (file.hits.length) {
      setHeld({name, text: file.text});
      return setSaid(tr('There may still be something private in the garden file. Nothing was saved yet.'));
    }
    await saveFile(name, file.text, 'application/json');
  };

  return (
    <>
      <button
        className={className}
        disabled={busy || !map}
        onClick={() => {
          setBusy(true);
          setSaid(null);
          setHeld(null);
          make()
            .catch((e) => setSaid(tr('Could not save the file: {reason}', {reason: answerError(e)})))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? tr('loading…') : tr('Save the garden as a file')}
      </button>
      {said && (
        <p className={sheet.warn} role="alert">
          {said}
        </p>
      )}
      {held && (
        <button
          type="button"
          className={className}
          onClick={() => {
            const f = held;
            setHeld(null);
            setSaid(null);
            saveFile(f.name, f.text, 'application/json').catch((e) => setSaid(tr('Could not save the file: {reason}', {reason: answerError(e)})));
          }}
          data-save-anyway
        >
          {tr('Save anyway')}
        </button>
      )}
    </>
  );
}
