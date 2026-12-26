import {strFromU8, strToU8, unzip, zip, type AsyncZipOptions, type AsyncZippable, type Unzipped} from 'fflate';
import type {MowerMap} from '@/hooks/useMowerMap';
import type {MowerState} from '@/hooks/useMowerState';
import {buildDiagnosis, gpsFields, GPS_COLUMNS, readSensors, stamp, type SensorBucket} from '../diagnosis';
import type {MowerEvent, Run} from '../events';
import {gardenExport} from '../gardenExport';
import {inEnglish} from '../i18n';
import {isObj} from '../mergeChanges';
import {MOWER_MODELS, settingValues, type MowerSizes} from '../mowerBody';
import {openRings} from '../rings';
import type {OtherMower} from '../settings';
import {parseSystem} from '../system';
import {finalCheck, type Hit} from './check';
import type {Collected, Why} from './collect';
import {FIELDS, LINES, OS, pick, pickLines, pickParams, type OsMethod, type Picked} from './fields';
import {knownFrom, Redactor, type Kind, type KnownValues} from './redact';

// A support package: the parts as text, a manifest, one zip. The parts go through the filters (lib/support/redact,
// fields) with one redactor, so a value gets the same placeholder everywhere; the finished zip is read back and goes
// through the final check, a hit means no package.

export const FORMAT = 1;
export const MAX_ZIP = 8 * 1024 * 1024;

export interface Part {
  name: string;
  text: string;
  // on by default but can be left out (the garden's shape, the track)
  optional: boolean;
  // older lines left out to stay under the part's limit
  cut: boolean;
}

// the most each part may have before it's packed (bytes of text): the newest lines are kept
const LIMIT: Record<string, number> = {
  'summary.txt': 1 << 20,
  'events.json': 2 << 20,
  'log.txt': 4 << 20,
  'planner-log.txt': 2 << 20,
  'machine.tsv': 2 << 20,
  'garden.json': 3 << 20,
  'track.tsv': 6 << 20,
  'setup.json': 1 << 20,
  'obstacles.json': 1 << 20,
};
const LIMIT_OTHER = 512 << 10;

export interface PackInput {
  c: Collected;
  from: number;
  to: number;
  // a run's package, else the time span from to
  run?: Run;
  created: number;
  appVersion: string;
  os: boolean;
  params: Record<string, unknown>;
  map: MowerMap | null;
  state: MowerState | null;
  sizes?: MowerSizes;
  gpsLimit: number;
  known: KnownValues;
}

export interface Built {
  parts: Part[];
  replaced: Partial<Record<Kind, number>>;
  // fields and lines left out because nothing allows them
  dropped: number;
  // parts that didn't fit their limit at all
  tooLarge: string[];
  manifest: Omit<Manifest, 'parts' | 'left_out' | 'replaced' | 'fields_left_out'>;
  missing: Record<string, Why>;
  known: KnownValues;
  // the filter the parts went through, for a note written after
  redactor: Redactor;
}

export interface Manifest {
  format: number;
  app_version: string;
  mower: 'openmower' | 'mowbite-os';
  model: string | null;
  created: string;
  window: {from: string; to: string; run: boolean};
  parts: {name: string; bytes: number; cut?: true}[];
  left_out: {name: string; why: Why | 'not chosen' | 'too large'}[];
  replaced: Partial<Record<Kind, number>>;
  fields_left_out: number;
}

const iso = (t: number) => new Date(t * 1000).toISOString();
const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
const bytes = (s: string) => strToU8(s).length;
const json = (v: unknown) => JSON.stringify(v, null, 1) + '\n';
// a long list one item a line
const jsonLines = (list: unknown[]) => (list.length ? `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]\n` : '[]\n');
// "key value ..." lines as an object
const keyed = (lines: string[] | null) => lines && Object.fromEntries(lines.map((l) => [l.split(' ')[0], l.slice(l.indexOf(' ') + 1)]));

// the app's calls and its connection, a line each: only what they were called, when and how they ended
const callLine = (x: Collected['calls'][number]) => {
  const at = `${stamp(x.at / 1000, true)}${x.away ? ' away' : ''}`;
  if ('up' in x) return `${at} connection ${x.up ? 'there' : 'lost'}`;
  const end = x.took === null ? 'no answer yet' : `${x.end} after ${(x.took / 1000).toFixed(1)} s`;
  return `${at} ${x.method}: ${end}${x.sent === 1 ? '' : `, sent ${x.sent} times`}`;
};

// the newest lines of a list up to about limit characters, the rest left out before it goes through the filters
function newest<T>(list: readonly T[], line: (x: T) => string, limit: number): {lines: string[]; cut: boolean} {
  const lines: string[] = [];
  let size = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    const l = line(list[i]);
    if (size + l.length + 1 > limit) break;
    size += l.length + 1;
    lines.push(l);
  }
  return {lines: lines.reverse(), cut: lines.length < list.length};
}

// the lines that fit: the newest of a log, the first of the summary
function fit(text: string, limit: number, newest: boolean): {text: string; cut: boolean} {
  if (bytes(text) <= limit) return {text, cut: false};
  const lines = newest ? text.split('\n').reverse() : text.split('\n');
  let size = 0;
  let n = 0;
  while (n < lines.length && size + bytes(lines[n]) + 1 <= limit) size += bytes(lines[n++]) + 1;
  const kept = lines.slice(0, n);
  return {text: (newest ? kept.reverse() : kept).join('\n'), cut: true};
}

// the known values of this mower: the app's list of mowers and where this page came from, the areas' names, the
// parameters (ntrip, datum), the mower's address in its network and where it sends its pushes
// a model as the list names it, or its last word (Tron, NX80), says nothing about anyone, also as a mower's name
const MODEL_NAMES = new Set(MOWER_MODELS.flatMap((m) => m.label.split(' / ')).flatMap((name) => [name, name.split(' ').at(-1)!].map((n) => n.toLowerCase())));

export function knownOf(c: Partial<Collected>, k: {params: Record<string, unknown>; map: MowerMap | null; mowers: Partial<OtherMower>[]; here?: string; ssid?: string[]}): KnownValues {
  const net = c.system ? parseSystem(c.system).netIp : null;
  const osNet = (c.os?.['system.stats'] as {net_ip?: unknown} | undefined)?.net_ip;
  // the hash of the device's serial number: as the firmware measurement has it, and the end of each firmware written
  const hash = (c.os?.['setup.firmware.export'] as {device_hash?: unknown} | undefined)?.device_hash;
  const hashes = [hash, ...writtenOf(c.os?.['setup.get']), ...writtenOf(c.os?.['setup.firmware.export'])]
    .map((h) => (typeof h === 'string' ? h.split('/').pop() : undefined))
    // a hash, not the end of a firmware written without one ("1.2/3.4/")
    .filter((h): h is string => !!h && h.length >= 8);
  const n = c.notify;
  // the datum in OpenMower's .env as the updater shows it: "<lat> <lon> ..."
  const [lat, lon] = (c.updater?.status.os_env ?? '').split(' ').map(Number);
  const now = knownFrom({
    mowers: [...k.mowers, ...(k.here ? [{host: k.here}] : [])],
    // also names only the events still have (an area renamed or gone since)
    areas: [...[...(k.map?.areas ?? []), ...(c.startMap?.areas ?? [])].map((a) => a.properties?.name), ...(c.events ?? []).map((e) => e.area_name)],
    datum: Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) ? {lat, lon} : null,
    params: k.params,
    ip: [net, osNet].filter((ip): ip is string => typeof ip === 'string' && !!ip),
    ssid: k.ssid,
    // the casters MowBite OS switched between
    ntrip: ((c.events ?? []) as unknown as Record<string, unknown>[]).flatMap((e) =>
      ['', 'previous_'].map((was) => ({host: text(e[`${was}host`]), mountpoint: text(e[`${was}mountpoint`])})),
    ),
    secrets: hashes,
    push: n ? {server: n.server, topic: n.topic, token: n.token, name: n.name, url: n.url, pushes: n.pushes} : undefined,
  });
  // the parameters as the run left the dock too: a caster or datum changed since is still known
  const then = knownFrom({params: c.startParams ?? {}});
  return {values: [...now.values, ...then.values].filter((v) => !MODEL_NAMES.has(v.value.trim().toLowerCase())), datum: [...now.datum, ...then.datum]};
}

// the garden file of the settings: the same field list and final check as garden.json in a package
export function gardenFile(garden: ReturnType<typeof gardenExport>, known: KnownValues): {text: string; hits: Hit[]} {
  const text = JSON.stringify(pick(garden, FIELDS.garden, new Redactor(known), {dropped: 0}), null, 1);
  return {text, hits: finalCheck([{name: 'garden.json', text}], known)};
}

// the firmware written as MowBite OS's setup tells it, "<board>/<board>/<device_hash>": as the value written of the step
// firmware (setup.get, a run of the measurement) and as written of its state
const isWritten = (v: unknown) => isObj(v) && v.id === 'written';
function writtenOf(answer: unknown): unknown[] {
  if (Array.isArray(answer)) return answer.flatMap(writtenOf);
  if (!isObj(answer)) return [];
  const own = [...(isWritten(answer) ? [answer.value] : []), ...('written' in answer ? [answer.written] : [])];
  return [...own, ...Object.values(answer).flatMap(writtenOf)];
}

// the setup's answer without the values written, the device's hash is in them
function withoutWritten(answer: unknown): unknown {
  if (Array.isArray(answer)) return answer.filter((v) => !isWritten(v)).map(withoutWritten);
  return isObj(answer) ? Object.fromEntries(Object.entries(answer).map(([k, v]) => [k, withoutWritten(v)])) : answer;
}

// sensors.history as the container's buckets: [t, min, avg, max] per step
function osSensors(history: unknown): SensorBucket[] | null {
  const list = isObj(history) ? history.sensors : null;
  if (!Array.isArray(list)) return null;
  return list.flatMap((s) =>
    (Array.isArray(s?.points) ? (s.points as unknown[]) : []).flatMap((point) => {
      const [t, lo, , hi] = Array.isArray(point) ? point : [];
      return typeof s.sensor_id === 'string' && [t, lo, hi].every(Number.isFinite) ? [{id: s.sensor_id, t, lo, hi}] : [];
    }),
  );
}

// a job's track (position.history, through its field list) a point a line: job, session, blade, x, y
function trackLines(job: string, track: unknown): string[] {
  if (!isObj(track)) return [];
  const xy = (list: unknown) => (Array.isArray(list) ? list.filter((pt) => Array.isArray(pt) && pt.length === 2) : []) as unknown[][];
  const segments = Array.isArray(track.segments) ? track.segments.filter(isObj) : [];
  return [
    ...segments.flatMap((seg) => {
      const a = isObj(seg.attributes) ? seg.attributes : {};
      return xy(seg.points).map(([x, y]) => `${a.job_id ?? job}\t${a.session_id ?? ''}\t${a.blades ? 1 : 0}\t${x}\t${y}`);
    }),
    ...xy(track.buffer).map(([x, y]) => `${job}\t\t\t${x}\t${y}`),
  ];
}

export function buildParts(p: PackInput): Built {
  const {c, from, to} = p;
  const r = new Redactor(p.known);
  const picked: Picked = {dropped: 0};
  const parts: Part[] = [];
  const tooLarge: string[] = [];
  // the known values once more where fields kept a text as it was; text that came through r.text() has had that
  const add = (name: string, whole: string, o: {optional?: boolean; cut?: boolean; filtered?: boolean} = {}) => {
    const json = name.endsWith('.json');
    const text = o.filtered ? whole : json ? r.knownInJson(whole) : r.knownIn(whole);
    const limit = LIMIT[name] ?? LIMIT_OTHER;
    if (json) {
      if (bytes(text) > limit) tooLarge.push(name);
      else parts.push({name, text, optional: !!o.optional, cut: false});
      return;
    }
    const t = fit(text.replace(/\n*$/, ''), limit, name !== 'summary.txt');
    parts.push({name, text: t.text + '\n', optional: !!o.optional, cut: t.cut || !!o.cut});
  };
  // a log's newest lines through the filter, cut roughly before it (the filter may lengthen a line a little)
  const log = <T,>(name: string, list: readonly T[], line: (x: T) => string) => {
    const n = newest(list, line, (LIMIT[name] ?? LIMIT_OTHER) * 1.2);
    add(name, r.text(n.lines.join('\n')), {cut: n.cut, filtered: true});
  };

  // the areas' names and the coordinates once through the field lists, the same for every part
  const mapOf = (m: MowerMap | null) => m && (pick(m, FIELDS.map, r, picked) as MowerMap);
  const map = mapOf(p.map);
  const startMap = mapOf(c.startMap && openRings(c.startMap));
  const events = pick(c.events ?? p.run?.events ?? [], FIELDS.events, r, picked) as MowerEvent[];
  const lines = (s: string | null, spec: Record<string, boolean>) => (s === null ? null : pickLines(s, spec, r, picked));
  // a MowBite OS answer through its field list, undefined where none came
  const osOf = (m: OsMethod, value: unknown) => (value === undefined ? undefined : pick(value, OS[m], r, picked));
  const os = (m: OsMethod) => osOf(m, c.os[m]);
  const answer = (m: OsMethod) => (isObj(c.os[m]) ? c.os[m] : null);
  // the items of a list with their time in the window
  const inWindow = (list: unknown, key: string, slack = 0) =>
    Array.isArray(list) ? list.filter((x) => isObj(x) && typeof x[key] === 'number' && x[key] + slack >= from && x[key] <= to) : list;
  const sensors =
    (c.sensors === null ? osSensors(os('sensors.history')) : readSensors(c.sensors))?.filter((b) => b.t + 300 >= from && b.t <= to) ?? null;

  const summary = inEnglish(() =>
    buildDiagnosis({
      span: {from, to},
      run: p.run && {...p.run, events, areas: p.run.areas.map((a) => r.area(a))},
      events,
      appVersion: p.appVersion,
      created: p.created,
      methods: c.methods,
      params: p.params,
      kept: c.kept,
      map,
      planner: settingValues(c.planner),
      gps: c.gps,
      gpsLimit: p.gpsLimit,
      ros: c.ros ?? [],
      plannerLines: c.plannerLines,
      sensors: sensors ?? [],
      startMap,
      plans: c.plans ?? [],
      snapshot: p.run && (c.startParams || c.startPlanner) ? {t: p.run.start, params: c.startParams, planner: settingValues(c.startPlanner)} : null,
      os: p.os,
    }),
  );
  add('summary.txt', r.text(summary), {filtered: true});
  add(
    'versions.json',
    json({
      app: p.appVersion,
      container: c.version === null ? null : pick(c.version, FIELDS.version, r, picked),
      os: os('system.info'),
      os_update: os('update.status'),
      planner: c.planner && pick(c.planner, {version: true, '*': false}, r, picked),
      updater: c.updater && pick(c.updater, FIELDS.updater, r, picked),
    }),
  );
  add(
    'state.json',
    json({
      state: p.state && pick(p.state, FIELDS.state, r, picked),
      methods: c.methods && pick(c.methods, [true], r, picked),
      system: keyed(lines(c.system, LINES.system)) ?? os('system.stats'),
      cameras: os('camera.list'),
      calls: c.calls.map(callLine),
    }),
  );
  add(
    'settings.json',
    json({
      params: pickParams(p.params, r, picked),
      set_after_restart: c.kept && pick(c.kept, {'*': true}, r, picked),
      planner: c.planner && pick(c.planner, FIELDS.plannerSettings, r, picked),
      schedule: keyed(lines(c.schedule, LINES.schedule)),
      sizes: p.sizes ? pick(p.sizes, {'*': true}, r, picked) : null,
      geometry: os('robot.geometry.get'),
    }),
  );
  if (c.events) add('events.json', jsonLines(events));
  if (c.ros) log('log.txt', c.ros, (l) => `${stamp(l.t, true)} ${l.level} ${l.text}`);
  if (c.plannerLines) log('planner-log.txt', c.plannerLines, (l) => `${stamp(l.t, true)} ${l.level} ${l.msg}`);
  if (sensors) {
    const ids = new Map<string, string>();
    const id = (s: string) => ids.get(s) ?? ids.set(s, r.text(s)).get(s)!;
    add('machine.tsv', ['sensor\tt\tmin\tmax', ...sensors.map((b) => `${id(b.id)}\t${b.t}\t${b.lo}\t${b.hi}`)].join('\n'));
  }
  if (c.stats !== null || c.battery !== null) add('stats.json', json({stats: lines(c.stats, LINES.stats), battery: lines(c.battery, LINES.battery)}));
  const statsGet = answer('stats.get');
  if (statsGet) add('stats.json', json({stats: osOf('stats.get', {...statsGet, hours: inWindow(statsGet.hours, 't', 3600)})}));
  // the stops in the window and the incidents of the blackbox they name
  const stops = answer('stats.stops');
  const incidents = inWindow(c.os['incidents.list'], 'created');
  if (stops || incidents) {
    const book = stops && osOf('stats.stops', {...stops, last: inWindow(stops.last, 't')});
    add('stops.json', json({stops: book, incidents: osOf('incidents.list', incidents)}));
  }
  const setup = {
    setup: osOf('setup.get', withoutWritten(c.os['setup.get'])),
    firmware_measurement: osOf('setup.firmware.export', withoutWritten(c.os['setup.firmware.export'])),
  };
  if (setup.setup !== undefined || setup.firmware_measurement !== undefined) add('setup.json', json(setup));

  const garden = gardenExport({
    created: p.created,
    appVersion: p.appVersion,
    methods: c.methods,
    map,
    planner: c.planner,
    params: p.params,
    sizes: p.sizes,
    startMap,
    startPlanner: c.startPlanner,
    startParams: c.startParams,
    plans: c.plans ?? [],
  });
  add('garden.json', JSON.stringify(pick(garden, FIELDS.garden, r, picked)) + '\n', {optional: true});
  if (c.gps?.length) {
    // ascii, a character a byte; room for the line of names
    const track = newest(c.gps, (s) => `${s.t}\t${gpsFields(s).join('\t')}`, LIMIT['track.tsv'] - 1024);
    add('track.tsv', ['t\t' + GPS_COLUMNS.join('\t'), ...track.lines].join('\n'), {optional: true, cut: track.cut});
  } else if (c.tracks?.length) {
    const lines = c.tracks.flatMap((t) => trackLines(r.text(t.job_id), osOf('position.history', t.track)));
    const track = newest(lines, (l) => l, LIMIT['track.tsv'] - 1024);
    add('track.tsv', ['job\tsession\tblade\tx\ty', ...track.lines].join('\n'), {optional: true, cut: track.cut});
  }
  // seen in the window: first seen before its end, last seen after its start
  const seen = answer('vision.obstacles.list');
  if (seen) {
    const obstacles = Array.isArray(seen.obstacles)
      ? seen.obstacles.filter((o) => isObj(o) && Number(o.t) <= to && Number(o.last_t) >= from)
      : seen.obstacles;
    add('obstacles.json', json(osOf('vision.obstacles.list', {...seen, obstacles})), {optional: true});
  }

  return {
    parts,
    replaced: {...r.counts},
    dropped: picked.dropped,
    tooLarge,
    missing: c.missing,
    known: p.known,
    redactor: r,
    manifest: {
      format: FORMAT,
      app_version: p.appVersion,
      mower: p.os ? 'mowbite-os' : 'openmower',
      model: garden.mower_model,
      created: garden.created,
      window: {from: iso(from), to: iso(to), run: !!p.run},
    },
  };
}

// the parts with the note as it is now: through the same filter as the rest, so a value gets the same placeholder
export function withNote(b: Built, note: string): Built {
  const r = b.redactor;
  const parts = b.parts.filter((x) => x.name !== 'note.txt');
  const replaced = {...r.counts};
  if (!note.trim()) return {...b, parts, replaced};
  const n = r.counted(note.trim());
  for (const [k, c] of Object.entries(n.counts) as [Kind, number][]) replaced[k] = (replaced[k] ?? 0) + c;
  return {...b, parts: [...parts, {name: 'note.txt', text: n.text + '\n', optional: false, cut: false}], replaced};
}

// a part's text as utf-8, once per text: choosing parts packs again
const encoded = new WeakMap<Part, {text: string; data: Uint8Array}>();
function bytesOf(x: Part): Uint8Array {
  let e = encoded.get(x);
  if (e?.text !== x.text) encoded.set(x, (e = {text: x.text, data: strToU8(x.text)}));
  return e.data;
}

// what the final check found in a part's text, kept while the text is the same: choosing parts packs again, the
// parts read back are the same and need no new look
const checked = new WeakMap<Part, {text: string; hits: Hit[]}>();

// with hits the zip is there too: the owner looks at the parts and may save it anyway
type Zipped = {zip: Uint8Array; files: {name: string; text: string; size: number}[]; left: Manifest['left_out']};
export type Packed = ({ok: true} & Zipped) | ({ok: false; hits: Hit[]} & Zipped) | {ok: false; size: number};

// fflate packs and reads back in workers of its own, the page doesn't freeze meanwhile
const zipped = (files: AsyncZippable, o: AsyncZipOptions) => new Promise<Uint8Array>((ok, fail) => zip(files, o, (e, d) => (e ? fail(e) : ok(d))));
const unzipped = (data: Uint8Array) => new Promise<Unzipped>((ok, fail) => unzip(data, (e, f) => (e ? fail(e) : ok(f))));

// the zip of the parts chosen, read back for the preview and the final check: what's shown is what's in it
export async function pack(b: Built, chosen: (name: string) => boolean = () => true): Promise<Packed> {
  const all = b.parts.map((x) => ({...x, data: bytesOf(x)}));
  const left: Manifest['left_out'] = [
    ...Object.entries(b.missing).map(([name, why]) => ({name, why})),
    ...b.tooLarge.map((name) => ({name, why: 'too large' as const})),
    ...all.filter((x) => !chosen(x.name)).map((x) => ({name: x.name, why: 'not chosen' as const})),
  ];
  let parts = all.filter((x) => chosen(x.name));
  // what goes when the zip is too big: the largest part that may go first
  const droppable = parts.filter((x) => x.optional).sort((x, y) => y.data.length - x.data.length);
  const zipOf = () => {
    const manifest: Manifest = {
      ...b.manifest,
      parts: parts.map((x) => ({name: x.name, bytes: x.data.length, ...(x.cut && {cut: true as const})})),
      left_out: left,
      replaced: b.replaced,
      fields_left_out: b.dropped,
    };
    // it can't be left out: the known values replaced in it too, counted where they were in the parts
    return zipped({'manifest.json': strToU8(b.redactor.knownInJson(json(manifest), false)), ...Object.fromEntries(parts.map((x) => [x.name, x.data]))}, {level: 6, mtime: new Date(b.manifest.created)});
  };
  let out = await zipOf();
  while (out.length > MAX_ZIP) {
    const big = droppable.shift();
    if (!big) return {ok: false, size: out.length};
    parts = parts.filter((x) => x !== big);
    left.push({name: big.name, why: 'too large'});
    out = await zipOf();
  }
  // all that's in it, in the order packed (the workers may finish in another)
  const files = await unzipped(out);
  const order = ['manifest.json', ...parts.map((x) => x.name)];
  const at = (n: string) => (order.includes(n) ? order.indexOf(n) : order.length);
  const back = Object.keys(files)
    .sort((x, y) => at(x) - at(y))
    .map((name) => ({name, text: strFromU8(files[name]), size: files[name].length}));
  const hits: Hit[] = [];
  for (const f of back) {
    const part = b.parts.find((x) => x.name === f.name);
    let c = part && checked.get(part);
    if (c?.text !== f.text) {
      // a part at a time, the page gets a turn in between
      await new Promise((go) => setTimeout(go));
      c = {text: f.text, hits: finalCheck([f], b.known)};
      // kept with the part's own text, not a second copy of it
      if (part?.text === f.text) checked.set(part, {...c, text: part.text});
    }
    hits.push(...c.hits);
  }
  return hits.length ? {ok: false, hits, zip: out, files: back, left} : {ok: true, zip: out, files: back, left};
}
