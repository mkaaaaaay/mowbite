import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {sensorId} from '@/hooks/useMowerSensors';
import de from './i18n/de';
import {MANUAL} from './manualMowing';
import {onOs, PARAM_FIELDS, paramField} from './mowerParams';
import {defaultNotify, NOTIFY_EVENTS, toOs} from './notify';
import {COMMAND, DOCK_TEST_RUNS, RPC, TOPIC} from './openmower';
import {DOCK_CAUSES, DOCK_DETAILS, DOCK_TEST_CAUSES, EMERGENCY_BITS, GUIDED, EMERGENCY_HIDE, EMERGENCY_TEXT, EVENTS, HOTSPOT_HELD, LEFT_OUT, NOT_DRIVEN, REASONS, REMOTE_HELD, SETTING_CHANGES, UNATTENDED, pick} from './reasonTexts';
import {READY_TEXT, scheduleLogText} from './schedule';
import {ORIGIN_TEXT} from './osUpdate';
import {MAX_NOTE, PIECE_BYTES} from './incidentLimits';
import {KIND_NAMES, PHOTO_PIECE} from './obstacles';
import {SITUATION_NAMES} from './sound';
import {SHAPE_KINDS, SHAPE_LIMITS} from './robotShape';
import {IMAGE_BYTES, KEEP_LIMIT_MS, KEEP_MS, OPEN_SCREENS, ROLE_NAMES, SAFETY_WHY, SKIP_TEXT} from './setup';
import {PARTS} from './stats';
import {ACTIVITIES} from './stops';
import {waitingText} from './waiting';

// MowBite OS's interface (system.api) as its owner has it, copied from the commit below. a newer one: copy it from
// there over os-api.schema.json and put its commit and checksum here, the tests then say which words are missing
const PINNED = {
  repo: 'mkaaaaaay/mowbite-os',
  path: 'src/mowbite_api/schema/api-132.schema.json',
  commit: '767405e61e19e56f9cc1ad943d67b62f930c989d',
  sha256: 'ceb1f61144a60c3bfbd8a87d29abba09f952fb64fe58478dd5dd6ec15f8018a7',
};
const raw = readFileSync(join(__dirname, 'os-api.schema.json'));
// a reason's rating, when: another one for these values of the event's fields
type Rating = {severity: string; resume: string; when?: Record<string, string | number | boolean>[]};
const api = JSON.parse(raw.toString()) as {
  'x-api': number;
  'x-api-break': number;
  'x-reasons': Record<string, Record<string, Rating>>;
  'x-emergency-bits': {bit: number; name: string}[];
  'x-methods': Record<string, unknown>;
  'x-sensors': Record<string, {name: string; key: string}>;
  'x-settings': Record<string, {default: number; min: number; max: number; unit: string}>;
  'x-schedule-log': Record<string, unknown>;
  'x-topics': string[];
  'x-setup': {limits: Record<string, number>; open: string[]; shape_kinds: string[]; roles: Record<string, {texts: Record<string, {name: string}>}>};
  $defs: Record<string, unknown>;
};

// the OS's methods the app doesn't offer (yet), each with why. a new method in the contract stays red until the app
// calls it or it is put here
const NOT_OFFERED: Record<string, string> = {
  'rpc.ping': 'rpc.methods already tells whether it answers',
  'system.api': "the app has its copy of the contract here and reads the api's number from system.info",
  'system.hold': "the updater's, it holds restarts while it works",
  'schedule.leftovers': 'to come: MowBite OS turns leftovers down until its planner prepares them',
  'host.hardware': "the setup program's step hardware asks the host to switch the drivers on; off isn't offered",
  'vision.obstacles.label': 'to come: saying what an entry really is, for checking the model by hand',
  'sound.login_tone': "mowbite-host's, it plays the login's tones on the OS's speaker",
  'host.remote_get': 'mowbite/host/remote keeps the same',
  'host.kernel_probe': "the installer's, it starts the kernel it wrote for a test once",
};
// what the app calls on a mower; planner.* is the MowBite Planner's, not the OS's
const appMethods = new Set(
  [...Object.values(RPC), ...Object.values(MANUAL), ...Object.values(COMMAND).map((c) => c.method)].filter((m) => !m.startsWith('planner.')),
);
const osMethods = Object.keys(api['x-methods']);

// decided for a later api and in the app already, not in the pinned copy yet: TOO_SHORT (a sound under 0.2 s, the
// phone says it), the quiet times of the lights and the sounds (api 82, shown only where the lists have them), the
// warning before it drives on (api 139). one the copy has is red until it's taken out here. The hotspot's methods are
// the OS's decided interface (lib/hotspot)
const AHEAD: Record<'reasons' | 'events' | 'methods' | 'variants' | 'words', string[]> = {
  reasons: ['TOO_SHORT'],
  events: ['DRIVE_ON_START'],
  methods: [],
  // a reason's variant for one event, as 'EVENT REASON'
  variants: [],
  // as 'TYPE REASON', worded anew here first
  words: ['REMOTE_ACCESS FAILED', 'REMOTE_ACCESS NO_BROKER', 'REMOTE_ACCESS NO_FIREWALL', 'REMOTE_ACCESS NO_TUN', 'DOCKING UNATTENDED'],
};

// what the contract says of keeping the log, and the app of its support package. [theirs, ours]
const LOG_WORDS = [
  ['If it stays so, keep the log for a report.', 'If this continues, create a support package.'],
  ['Keep the log for a report.', 'Create a support package.'],
  ['Bleibt es dabei, sichere das Protokoll für eine Meldung.', 'Bleibt es dabei, erstelle ein Support-Paket.'],
  ['Sichere das Protokoll für eine Meldung.', 'Erstelle ein Support-Paket.'],
] as const;
const ours = (text: string) => LOG_WORDS.reduce((t, [theirs, mine]) => t.replace(theirs, mine), text);

// events only OpenMower or the planner send
const NOT_OS = ['GPS', 'FULLY_CHARGED', 'NAVIGATION_ERROR', 'LEFTOVERS_ARMED'];
// reasons only the planner gives, under OpenMower
const NOT_OS_REASONS = ['PLAN_TIMEOUT'];

const groups = api['x-reasons'];
const eventTypes = [
  ...new Set([
    ...Object.keys(api.$defs)
      .filter((k) => k.startsWith('event.') && k !== 'event.other')
      .map((k) => k.slice('event.'.length)),
    ...Object.keys(groups),
  ]),
];
const reasonNames = new Set(Object.values(groups).flatMap((r) => Object.keys(r)));

describe(`MowBite OS's interface (${PINNED.repo} ${PINNED.commit.slice(0, 7)}, api ${api['x-api']})`, () => {
  it('is the pinned copy', () => {
    expect(createHash('sha256').update(raw).digest('hex')).toBe(PINNED.sha256);
  });

  it('fits the api public/app.json gives (osApi in package.json)', () => {
    const {min, max, break: brk} = JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).osApi;
    expect(brk).toBe(api['x-api-break']);
    expect(min).toBeLessThanOrEqual(api['x-api']);
    // an OS that doesn't give its break yet still goes by max
    expect(max).toBeGreaterThanOrEqual(api['x-api']);
  });

  // (the german for all of them: reasons.test.ts)
  it('has words for every event', () => {
    for (const type of eventTypes) expect(EVENTS[type], type).toBeDefined();
  });

  it('has words for every reason of every event', () => {
    for (const [type, reasons] of Object.entries(groups))
      for (const reason of Object.keys(reasons)) {
        // (a sentence of its own in the event, without the reason after it, is words too)
        const own = EVENTS[type]?.variants.some((v) => v.with_reason === false && v.when?.reason === reason);
        if (!own) expect(pick(REASONS[reason], {type, reason}), `${type} ${reason}`).toBeDefined();
      }
  });

  // (a reason of the same name can mean something else in another event)
  it("has the Wi-Fi extender's and the kernel's words for a reason only there", () => {
    const ofKernel = new Set(Object.entries(groups).flatMap(([type, reasons]) => (type.startsWith('KERNEL_') ? Object.keys(reasons) : [])));
    for (const [type, reasons] of Object.entries(groups))
      for (const reason of Object.keys(reasons)) {
        const words = pick(REASONS[reason], {type, reason});
        if (type !== 'HOTSPOT') expect(HOTSPOT_HELD[reason] ?? [], `${type} ${reason}`).not.toContain(words);
        if (ofKernel.has(reason) && !type.startsWith('KERNEL_')) expect(words?.en, `${type} ${reason}`).not.toMatch(/kernel/);
      }
  });

  it("has the catalog's words for each cause and detail of the dock camera and the docking test, in german too", () => {
    type Texts = Record<string, Record<'en' | 'de', {name: string; help: string; fix: string}>>;
    for (const type of ['DOCKING_RETRY', 'DOCKING_FAILED']) {
      const props = (api.$defs[`event.${type}`] as {properties: Record<string, {enum: string[]; 'x-texts'?: Texts}>}).properties;
      const causes = props.cause['x-texts']!;
      // the planner's causes are reasons of their own
      expect(props.cause.enum.filter((c) => !causes[c] && !reasonNames.has(c)), type).toEqual([]);
      for (const [c, t] of Object.entries(causes)) {
        expect(DOCK_CAUSES[c] ?? DOCK_TEST_CAUSES[c], c).toEqual({help: t.en.help, fix: t.en.fix});
        expect([de[t.en.help], de[t.en.fix]], c).toEqual([t.de.help, t.de.fix]);
        const name = pick(REASONS.dock_failed, {type, reason: 'dock_failed', cause: c})!.en;
        expect(de[name]?.toLowerCase(), c).toBe(t.de.name.toLowerCase());
      }
      const details = props.detail['x-texts']!;
      expect(Object.keys(DOCK_DETAILS).sort(), type).toEqual(Object.keys(details).sort());
      for (const [d, t] of Object.entries(details)) {
        const want = Object.fromEntries((['name', 'help', 'fix'] as const).flatMap((f) => (t.en[f] ? [[f, ours(t.en[f])]] : [])));
        expect(DOCK_DETAILS[d], d).toEqual(want);
        for (const f of ['name', 'help', 'fix'] as const) if (t.en[f]) expect(de[ours(t.en[f])], `${d} ${f}`).toBe(ours(t.de[f]));
      }
    }
  });

  it("says the catalog's help and fix for the refusals of the modem and the eSIM and for the kernel, in german too", () => {
    type Texts = Record<'en' | 'de', {help: string; fix: string}>;
    const said = (t: {help: string; fix: string}) => ours(`${t.help.charAt(0).toLowerCase()}${t.help.slice(1)} ${t.fix}`);
    const told = [
      ...['MODEM_FAILED', 'ESIM_FAILED', 'NOT_FOUND', 'PROTECTED', 'KERNEL_CONFIRM_NEEDED'].map((r) => ['UPDATE_REFUSED', r]),
      ['UPDATE', 'KERNEL_WRITE_FAILED'],
      ...['KERNEL_FALLBACK', 'KERNEL_FELL_BACK'].flatMap((type) => Object.keys(groups[type]).map((r) => [type, r])),
    ];
    for (const [type, reason] of told) {
      const {texts} = groups[type][reason] as Rating & {texts: Texts};
      const en = pick(REASONS[reason], {type, reason})!.en;
      expect([en, de[en]], `${type} ${reason}`).toEqual([said(texts.en), said(texts.de)]);
    }
  });

  it('still says to keep the log, else LOG_WORDS can go', () => {
    const said = JSON.stringify(groups);
    for (const [theirs] of LOG_WORDS) expect(said, theirs).toContain(theirs);
  });

  const sameWords = (type: string, reason: string, words: Record<string, string>) => {
    const {texts} = groups[type][reason] as Rating & {texts: Record<'en' | 'de', Record<string, string>>};
    const here = Object.fromEntries(Object.entries(words).map(([f, en]) => [f, [en, de[en]]]));
    const there = Object.fromEntries(Object.keys(words).map((f) => [f, [texts.en[f], texts.de[f]]]));
    if (!AHEAD.words.includes(`${type} ${reason}`)) return expect(here, `${type} ${reason}`).toEqual(there);
    expect(Object.values(here).filter(([, german]) => !german), `${type} ${reason}`).toEqual([]);
    expect(here, 'take it out of AHEAD').not.toEqual(there);
  };
  it("has the catalog's words for each setting an update changed and each piece left out, in german too", () => {
    for (const [type, said] of Object.entries({SETTING_CHANGED: SETTING_CHANGES, PIECE_LEFT_OUT: LEFT_OUT})) {
      // (left out by hand needs no more words)
      expect(Object.keys(said).sort(), type).toEqual(Object.keys(groups[type]).filter((r) => r !== 'MANUAL').sort());
      for (const [reason, words] of Object.entries(said)) sameWords(type, reason, words);
    }
  });

  it("has the catalog's words for each reason the way from away is held or isn't there, in german too", () => {
    expect(Object.keys(REMOTE_HELD).sort()).toEqual(Object.keys(groups.REMOTE_ACCESS).sort());
    for (const [reason, words] of Object.entries(REMOTE_HELD)) sameWords('REMOTE_ACCESS', reason, words);
  });

  it("has the catalog's words for going home with nobody at it, in german too", () => {
    sameWords('DOCKING', 'UNATTENDED', UNATTENDED);
  });

  it('says why a start or the way home by itself was called off, for each cause, and what it waits for', () => {
    type Enums = {properties: Record<string, {enum: string[]}>};
    for (const type of ['SCHEDULE_START_CANCELED', 'CONTINUE_CANCELED', 'HOME_CANCELED'])
      for (const source of (api.$defs[`event.${type}`] as Enums).properties.source.enum)
        expect(pick(EVENTS[type].variants, {source})?.when, `${type} ${source}`).toEqual({source});
    const waits = (api.$defs.robot_state as {properties: {waiting: Enums}}).properties.waiting.properties.for.enum;
    for (const what of waits) expect(waitingText({for: what, since: 0, from: 1, until: 2}, true, 0), what).toBeTruthy();
  });

  it('says what led the mower in, for each guide', () => {
    const guides = (api.$defs['event.DOCKED'] as {properties: {guide: {enum: string[]}}}).properties.guide.enum;
    for (const guide of guides) {
      expect(pick(EVENTS.DOCKED.variants, {guide})?.when, guide).toEqual({guide});
      expect(de[GUIDED[guide]], guide).toBeTruthy();
    }
  });

  it('says why an area was recorded without the exact edge, for each reason the OS gives', () => {
    const {driven_reason} = (api.$defs['event.AREA_RECORDED'] as {properties: {driven_reason: {enum: string[]}}}).properties;
    expect(driven_reason.enum.filter((r) => !NOT_DRIVEN[r])).toEqual([]);
    expect(Object.keys(NOT_DRIVEN).filter((r) => !driven_reason.enum.includes(r)), 'gone, take them out of NOT_DRIVEN').toEqual([]);
  });

  it('names the emergency bits as the OS does, each with its words', () => {
    const bits = api['x-emergency-bits'];
    expect(new Map(EMERGENCY_BITS.flatMap((name, bit) => (name ? [[bit, name]] : [])))).toEqual(new Map(bits.map((b) => [b.bit, b.name])));
    for (const {name} of bits) if (!EMERGENCY_HIDE.includes(name)) expect(EMERGENCY_TEXT[name], name).toBeDefined();
  });

  it('reads only topics a device that is logged in may read', () => {
    // answers come under the client's own id and the login's state goes to everyone
    const own: string[] = [TOPIC.rpcResponse, TOPIC.authStatus, TOPIC.authResponse, TOPIC.stopResponse];
    const written: string[] = [TOPIC.action, TOPIC.teleop, TOPIC.rpcRequest, TOPIC.stop, TOPIC.authRequest, TOPIC.authSession];
    // the planner's recording for a calibration and the watch over the blade of mowing by hand, under OpenMower
    const notOs: string[] = [TOPIC.plannerCalib, TOPIC.bladeKeep, TOPIC.bladeOff];
    const readable = (t: string) => api['x-topics'].some((f) => f === t || (f.endsWith('/#') && t.startsWith(f.slice(0, -1))));
    expect(Object.values(TOPIC).filter((t) => ![...own, ...written, ...notOs].includes(t) && !readable(t))).toEqual([]);
  });

  it('has its own words where the OS rates field values apart', () => {
    for (const [type, reasons] of Object.entries(groups))
      for (const [reason, rating] of Object.entries(reasons))
        for (const w of rating.when ?? []) {
          // (the extender's status, no event: one sentence for held and off, lib/hotspotText)
          if (type === 'HOTSPOT') continue;
          // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the rest are the fields
          const {severity, resume, ...fields} = w;
          // (only whether it goes on by itself: said by the explanation, events.ts)
          if (!Object.keys(fields).length) continue;
          const props = (api.$defs[`event.${type}`] as {properties?: Record<string, unknown>} | undefined)?.properties ?? {};
          const e = {type, reason, ...fields};
          for (const k of Object.keys(fields)) expect(props[k], `${type} ${reason} ${k}`).toBeDefined();
          // the event's head or the reason is picked by those fields
          const named = [pick(EVENTS[type]?.variants, e), pick(REASONS[reason], e)].some((v) => v?.when && Object.keys(fields).every((k) => k in v.when!));
          expect(named, `${type} ${reason} ${JSON.stringify(fields)}`).toBe(true);
        }
  });

  it('has every method the app calls', () => {
    expect([...appMethods].filter((m) => !osMethods.includes(m) && !AHEAD.methods.includes(m))).toEqual([]);
  });

  it('either calls each of its methods or says why not', () => {
    expect(osMethods.filter((m) => !appMethods.has(m) && !(m in NOT_OFFERED)), 'call them or add them to NOT_OFFERED').toEqual([]);
    expect(Object.keys(NOT_OFFERED).filter((m) => appMethods.has(m) || !osMethods.includes(m)), 'used or gone, take them out of NOT_OFFERED').toEqual([]);
  });

  it("has every setting the app shows on it without asking the mower's list, and a field for each", () => {
    const settings = api['x-settings'];
    // the mowing group isn't shown on MowBite OS, its planner has the lanes
    const shown = PARAM_FIELDS.filter((f) => f.group !== 'mowing' && !f.reported).map((f) => f.key);
    expect(shown.filter((k) => !(k in settings))).toEqual([]);
    expect(Object.keys(settings).filter((k) => !paramField(k))).toEqual([]);
  });

  it('has the range and default of each setting as the app has them on it', () => {
    // the app's unit is what it shows, the mower's value times scale
    const osUnit = (unit = '', scale = 1) => (unit === 'cm' && scale === 100 ? 'm' : unit === '°C' ? 'deg.C' : unit);
    for (const [key, s] of Object.entries(api['x-settings'])) {
      const f = onOs(paramField(key)!, true, api['x-api']);
      const range = f.type === 'choice' ? {min: 0, max: f.choices!.length - 1} : f.type === 'bool' ? {min: 0, max: 1} : {min: f.min, max: f.max};
      expect({...range, def: Number(f.def), unit: osUnit(f.unit, f.scale)}, key).toEqual({min: s.min, max: s.max, def: s.default, unit: s.unit});
    }
  });

  it("goes by OpenMower's id for each own key of a sensor", () => {
    for (const [id, s] of Object.entries(api['x-sensors'])) expect(sensorId(s.key), id).toBe(sensorId(id));
  });

  it('has every sensor name in german, a name without small letters (NTRIP) stays as it is', () => {
    const names = Object.values(api['x-sensors']).map((s) => s.name);
    expect(names.filter((n) => /[a-z]/.test(n) && !de[n])).toEqual([]);
  });

  it("has words in english and german for every word of the schedule's log and of its readiness", () => {
    const words = Object.keys(api['x-schedule-log']);
    expect(words.filter((w) => scheduleLogText({t: 0, what: w}) === w)).toEqual([]);
    expect(words.map((w) => scheduleLogText({t: 0, what: w})).filter((en) => !de[en])).toEqual([]);
    const ready = (api.$defs.schedule_ready as {properties: {reason: {enum: (string | null)[]}}}).properties.reason.enum;
    expect(ready.filter((r) => r && !words.includes(r)), 'a word the log has').toEqual([]);
    expect(ready.filter((r) => r && !(READY_TEXT[r] && de[READY_TEXT[r]]))).toEqual([]);
  });

  it('picks from the same push messages as the OS, and sends notify.set only what it takes', () => {
    type Props = {properties: Record<string, {description: string; enum?: string[]}>};
    const set = (api.$defs['notify.set.params'] as Props).properties;
    const keys = set.events.description.split(': ')[1].split(', ');
    expect(NOTIFY_EVENTS.map((e) => e.key).sort()).toEqual([...keys].sort());
    for (const e of NOTIFY_EVENTS) expect(de[e.label], e.label).toBeDefined();
    const sent = Object.keys(toOs({...defaultNotify('de', ''), token: 'x'}, api['x-api']));
    // what the pinned OS has is offered whole
    expect(toOs(defaultNotify('de', ''), api['x-api']).offered).toEqual(keys);
    expect(sent.filter((k) => !(k in set))).toEqual([]);
  });

  it('has words for every way asking the release index on the net ends', () => {
    const origin = (api.$defs['update.status.result'] as {properties: {origin: {properties: {result: {enum: string[]}}}}}).properties.origin;
    expect([...origin.properties.result.enum].sort()).toEqual(Object.keys(ORIGIN_TEXT).sort());
  });

  it('names every part the OS counts for', () => {
    const parts = (api.$defs['stats.part_done.params'] as {properties: {part: {enum: string[]}}}).properties.part.enum;
    expect(parts.filter((p) => !PARTS[p] || !de[PARTS[p].label])).toEqual([]);
  });

  it('names every activity of the stop book, in german too', () => {
    type Last = {properties: {last: {items: {properties: {activity: {enum: string[]}}}}}};
    const activities = (api.$defs['stats.stops.result'] as Last).properties.last.items.properties.activity.enum;
    expect(activities.filter((a) => !ACTIVITIES[a] || !de[ACTIVITIES[a]])).toEqual([]);
  });

  it('names every sound situation, in german too', () => {
    const situations = (api.$defs['sound.play.params'] as {properties: {situation: {enum: string[]}}}).properties.situation.enum;
    expect(situations.filter((n) => !SITUATION_NAMES[n] || !de[SITUATION_NAMES[n]])).toEqual([]);
  });

  it('downloads incidents in pieces as large as the OS gives, and keeps a note as short as it takes', () => {
    const defs = api.$defs as Record<string, {properties: Record<string, {maximum?: number; description: string}>}>;
    expect(defs['incidents.download.params'].properties.size.maximum).toBe(PIECE_BYTES);
    expect(defs['incidents.mark.params'].properties.note.description).toContain(`at most ${MAX_NOTE} characters`);
  });

  it("takes an obstacle's photo in pieces as large as the OS gives, and has a sign and words for each kind", () => {
    const defs = api.$defs as Record<string, {properties: Record<string, {maximum?: number; enum?: string[]; items?: {properties: Record<string, {enum: string[]}>}}>}>;
    expect(defs['vision.obstacles.image.params'].properties.size.maximum).toBe(PHOTO_PIECE);
    const kinds = defs['vision.obstacles.list.result'].properties.obstacles.items!.properties.kind.enum;
    expect([...kinds].sort()).toEqual(Object.keys(KIND_NAMES).sort());
    for (const k of kinds) expect(de[KIND_NAMES[k as keyof typeof KIND_NAMES]], k).toBeTruthy();
  });

  it('offers as many dockings in a row for the docking test as the OS takes', () => {
    const {runs} = (api.$defs['docking.test.params'] as {properties: {runs: {description: string}}}).properties;
    expect(runs.description.startsWith(`1 to ${DOCK_TEST_RUNS} `)).toBe(true);
  });

  it("takes the setup program's images, notes, screens and shapes within the OS's limits", () => {
    const {limits, open, shape_kinds} = api['x-setup'];
    expect([IMAGE_BYTES, SKIP_TEXT]).toEqual([limits.image_bytes, limits.skip_text]);
    // the lock of the safety: a text for each why but no measurement (the program's own) and each cause without a step
    const safety = (api.$defs.setup as {properties: {safety: {properties: {why: {enum: (string | null)[]}}}}}).properties.safety.properties;
    const whys = safety.why.enum.filter((w): w is string => !!w && w !== 'NO_SAFETY_MEASUREMENT');
    for (const w of [...whys, 'UNREADABLE']) expect([SAFETY_WHY[w], de[SAFETY_WHY[w]]], w).not.toContain(undefined);
    // setup.keep well within the second the OS waits
    expect(KEEP_LIMIT_MS).toBe(limits.keep * 1000);
    expect(KEEP_MS).toBeLessThanOrEqual(KEEP_LIMIT_MS / 2);
    expect(SHAPE_LIMITS).toEqual({parts: limits.shape_parts, partPoints: limits.shape_part_points, points: limits.shape_points});
    expect([...SHAPE_KINDS].sort()).toEqual([...shape_kinds].sort());
    expect(Object.keys(OPEN_SCREENS).sort()).toEqual([...open].sort());
    for (const {label} of Object.values(OPEN_SCREENS)) expect(de[label], label).toBeTruthy();
  });

  it('names every role of an input as the OS does', () => {
    const {roles} = api['x-setup'];
    expect(Object.keys(ROLE_NAMES).sort()).toEqual(Object.keys(roles).sort());
    for (const [k, name] of Object.entries(ROLE_NAMES)) expect([name, de[name]], k).toEqual([roles[k].texts.en.name, roles[k].texts.de.name]);
  });

  it("has no words for events, reasons or bits the OS doesn't know", () => {
    expect(Object.keys(EVENTS).filter((t) => !eventTypes.includes(t) && !NOT_OS.includes(t) && !AHEAD.events.includes(t))).toEqual([]);
    expect(Object.keys(REASONS).filter((r) => !reasonNames.has(r) && !NOT_OS_REASONS.includes(r) && !AHEAD.reasons.includes(r))).toEqual([]);
    // a variant for one event only names one that has this reason
    for (const [reason, list] of Object.entries(REASONS))
      for (const v of list)
        if (typeof v.when?.type === 'string' && !AHEAD.variants.includes(`${v.when.type} ${reason}`))
          expect(groups[v.when.type]?.[reason], `${v.when.type} ${reason}`).toBeDefined();
  });

  it('has nothing ahead the pinned copy has by now', () => {
    expect(AHEAD.reasons.filter((r) => reasonNames.has(r)), 'take them out of AHEAD').toEqual([]);
    expect(AHEAD.events.filter((t) => eventTypes.includes(t)), 'take them out of AHEAD').toEqual([]);
    expect(AHEAD.methods.filter((m) => osMethods.includes(m)), 'take them out of AHEAD').toEqual([]);
    expect(AHEAD.variants.filter((v) => groups[v.split(' ')[0]]?.[v.split(' ')[1]]), 'take them out of AHEAD').toEqual([]);
  });
});
