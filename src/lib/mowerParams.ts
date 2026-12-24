import {dec, tr} from './i18n';
import {isMowbiteOs, knownSystemInfo, type BladeHeight} from './mowerOs';
import {mowerFetch, apiBase} from './mowers';
import {AUTO_CONTINUE_API, HEIGHT_AT_ONCE_API, OWN_LOGIC, OWN_NAMES_API, PARAM, RPC} from './openmower';
import {FIRST_PASS} from './plannerFields';
import {callRpc} from './rpc';
import {forgetImages} from './rpcImage';
import {containerFetch} from './updates';

// mower_logic's settings an app can change while the mower runs (params.set, newer OpenMower only). Which ones,
// their ranges and defaults are from MowerLogic.cfg, OpenMower doesn't tell. The ones that could hurt (the
// emergency inputs, ignoring gps errors, the mow motor switch) are left out on purpose.

// obstacles: shown in a group of its own, only where the mower has an obstacle sensor
export type ParamGroup = 'mowing' | 'auto' | 'gps' | 'docking' | 'motor' | 'journal' | 'obstacles';

export interface ParamField {
  key: string; // under /mower_logic/
  group: ParamGroup;
  label: string;
  help?: string;
  // the label and help on MowBite OS where they differ
  osLabel?: string;
  osHelp?: string;
  // what differs on MowBite OS from that api on
  osFrom?: {api: number; words: Pick<ParamField, 'help' | 'choices' | 'same'>};
  type: 'int' | 'double' | 'bool' | 'choice';
  // in the mower's unit
  min?: number;
  max?: number;
  def: number | boolean;
  // the range and default on MowBite OS where they differ
  osMin?: number;
  osMax?: number;
  osDef?: number;
  // no effect on MowBite OS, left out there
  osHidden?: boolean;
  // no effect on MowBite OS before that api, left out there
  osSince?: number;
  // a choice's values that do the same as another one on MowBite OS: not offered there, one it has reads like the other
  osSame?: Record<number, number>;
  same?: Record<number, number>;
  // shown in: the mower's value times scale, e.g. meters as cm
  unit?: string;
  scale?: number;
  step?: number;
  // for a choice, by value 0, 1, 2 ...
  choices?: string[];
  // only when the mower lists it in its params, not every mower has it
  reported?: boolean;
  // switched off only after this question
  confirmOff?: string;
  // a choice changed only after a question, the first whose when(from, to) says so
  confirmChoice?: {text: string; when: (from: number, to: number) => boolean}[];
  // only where system.info has blade_height, in its range (ParamRow)
  bladeHeight?: boolean;
  // a switch it belongs to: drawn under that one, locked with its value kept while that one is off
  under?: string;
  // a choice's values this mower offers where it says so itself (ParamGroupRows)
  offered?: number[];
  // only where rpc.methods lists this method (ParamGroupRows)
  method?: string;
  // what the app forgets once the mower took it switched off
  off?: () => void;
}

// a value of a choice to offer: up to max, among those offered, and the one it has
export const choiceShown = (f: ParamField, i: number, value: number) =>
  i === choiceNow(f, value) || (!(i in (f.same ?? {})) && i <= (f.max ?? Infinity) && (f.offered?.includes(i) ?? true));
// the choice a value stands for, and its words: undefined for a value it doesn't know
export const choiceNow = (f: ParamField, value: number) => f.same?.[value] ?? value;
export const choiceText = (f: ParamField, value: number): string | undefined => f.choices?.[choiceNow(f, value)];
// the question a choice asks before it changes from one value to another, null when it changes right away
export const choiceQuestion = (f: ParamField, from: number, to: number) => f.confirmChoice?.find((c) => c.when(from, to))?.text ?? null;

export const PARAM_GROUPS: {key: ParamGroup; title: string}[] = [
  {key: 'mowing', title: 'Lanes and outline passes'},
  {key: 'auto', title: 'Rain and automatic mode'},
  {key: 'gps', title: 'GPS'},
  {key: 'docking', title: 'Docking'},
  {key: 'motor', title: 'Mow motor'},
  {key: 'journal', title: 'Journal'},
];

export const PARAM_FIELDS: ParamField[] = [
  {key: 'outline_count', group: 'mowing', label: 'Outline passes', help: 'Outline passes along the edge of an area and around its obstacles before the lanes. An area can have its own number.', type: 'int', min: 0, max: 20, def: 3},
  {key: 'outline_overlap_count', group: 'mowing', label: 'Overlapping passes', help: 'How many outline passes the lanes overlap, so nothing is left standing between the lanes and the outline passes.', type: 'int', min: 0, max: 20, def: 0},
  {key: 'outline_offset', group: 'mowing', label: FIRST_PASS, help: 'How far the middle of the mower stays inside the line on the first outline pass. 0: the middle on the line, negative mows beyond it.', type: 'double', min: -1, max: 1, def: 0, unit: 'cm', scale: 100, step: 1},
  {key: 'tool_width', group: 'mowing', label: 'Lane spacing', help: "OpenMower's tool_width: how far the lanes are apart. Narrower than the blade, so they overlap.", type: 'double', min: 0.1, max: 2, def: 0.14, unit: 'cm', scale: 100, step: 1},
  {key: 'mow_angle_offset', group: 'mowing', label: 'Mowing direction turned by', help: "Added to every area's direction. The schedule can set it for each start time.", type: 'double', min: -180, max: 180, def: 0, unit: '°', step: 5},
  {key: 'mow_angle_offset_is_absolute', group: 'mowing', label: 'That is the direction itself, for every area', help: "Off: it's added to the direction each area has or the mower picks for it. On: all areas are mowed in that direction, counted from east.", type: 'bool', def: false},
  {key: 'mow_angle_increment', group: 'mowing', label: 'Turn further after every complete mow', help: 'Added each time all areas are done, so the lanes run another way next time. 0 keeps the direction.', type: 'double', min: 0, max: 180, def: 0, unit: '°', step: 5},

  {key: 'rain_mode', group: 'auto', label: 'When the rain sensor is wet', type: 'choice', def: 0, osDef: 1, osSame: {2: 1, 3: 1}, choices: ['Keep mowing', 'Go home', 'Go home and wait until dry', 'Pause automatic mode'], osFrom: {api: AUTO_CONTINUE_API, words: {same: {2: 1}, choices: ['Keep mowing', 'Go home, continue once dry', 'Go home, continue once dry', 'Go home and stay there']}}},
  {key: 'rain_delay_minutes', group: 'auto', label: 'Wait after the rain', help: 'With "wait until dry": how long it has to be dry before it mows on.', osHelp: 'How long the rain sensor has to stay dry before the mower continues on its own.', type: 'int', min: 30, max: 1440, def: 30, unit: 'min', step: 10, osSince: AUTO_CONTINUE_API},
  {key: 'rain_check_seconds', group: 'auto', label: 'Rain counts after', help: 'The sensor has to be wet for this long without a break.', type: 'int', min: 20, max: 300, def: 20, unit: 's', step: 10},
  // after going home for the battery, rain or heat; only while its schedule may start the mower (ParamRow)
  {
    key: 'auto_continue',
    group: 'auto',
    label: 'Continue mowing on its own',
    help: 'After charging, rain, or cooling down, the mower continues the unfinished job. It gives a 10-second warning before starting. After sunset, it only sets off if the schedule allows it. After an emergency stop, a restart, or if you sent it home, it waits for you.',
    type: 'bool',
    def: true,
    reported: true,
  },
  // off: it mows on after sunset, DOCKING DARK never comes (masterplan 3.1a, O11)
  {
    key: 'dock_at_sunset',
    group: 'auto',
    label: 'Go home at sunset',
    help: "When the sun sets while it's mowing, it goes home. If it was started or continued in the dark on purpose, or at a start time allowed in the dark, it mows on. A change applies from the next mow.",
    type: 'bool',
    def: true,
    reported: true,
    confirmOff: 'Turn it off? It then mows on into the night, when hedgehogs and other animals are out.',
  },
  {key: 'automatic_mode', group: 'auto', label: 'Automatic mode', help: 'This lets OpenMower start the mower on its own, separate from MowBite\'s schedule. If you use the schedule, leave it on "Manual". Otherwise, both will start the mower.', osHidden: true, type: 'choice', def: 0, choices: ['Manual: only when started', 'Semi-automatic: after a start it mows the whole map, charging in between', 'Automatic: mows whenever it can'], confirmChoice: [{text: 'Change it? The mower then sets off again by itself, even when nobody is around.', when: (from, to) => to > 0 && to !== from}]},

  {key: 'gps_timeout', group: 'gps', label: 'Mows on without a fix for 10 s plus', help: "After the fix is lost, OpenMower still takes it as good for 10 s, then the mower drives on for this long on wheel odometry, the blade still on: with 10 s for about 20 s. Then it stops with the blade off and waits for the fix.", osLabel: 'Docking waits for a good position for', osHelp: 'Mowing pauses as soon as the position is bad. Docking waits this long for a good position, then it gives up.', type: 'double', min: 0, max: 60, def: 10, osMin: 1, unit: 's', step: 1},
  {key: 'max_position_accuracy', group: 'gps', label: 'Required GPS accuracy', help: "OpenMower's max_position_accuracy: a position less accurate than this counts as no fix. An RTK fix is within a few cm.", osHelp: 'A position less accurate than this counts as no fix. An RTK fix is within a few cm.', type: 'double', min: 0.01, max: 1, def: 0.2, osMax: 0.3, osDef: 0.1, unit: 'cm', scale: 100, step: 1},
  {key: 'gps_wait_time', group: 'gps', label: 'Wait after the fix is back', type: 'double', min: 0, max: 60, def: 10, unit: 's', step: 1},

  {key: 'docking_approach_distance', group: 'docking', label: 'Approach in a straight line from', help: 'How far in front of the dock the mower lines up before it drives in.', type: 'double', min: 0, max: 5, def: 1.5, osMin: 0.5, osMax: 2, unit: 'm', step: 0.1},
  {key: 'docking_distance', group: 'docking', label: 'Drives in at most this far', help: 'How far it drives forward looking for the charging contacts.', type: 'double', min: 0, max: 100, def: 2, unit: 'm', step: 0.1, osHidden: true},
  {key: 'docking_retry_count', group: 'docking', label: 'Retries when docking', help: 'How often it backs out and tries again before it gives up.', type: 'int', min: 0, max: 50, def: 4, osMax: 5},
  // MowBite OS only (api 96), what it learned is under it (DockLearned)
  {
    key: 'docking_learning',
    group: 'docking',
    label: 'Learn from dockings',
    help: 'When docking by position, the mower notes after each docking with RTK fix where it really stands in the dock and where the contacts begin. From that it shifts its line into the dock, only within fixed limits. The recorded dock on the map stays as it is. Off: it docks along the recorded line again, what it learned is kept, and the list of docking attempts goes on.',
    type: 'bool',
    def: true,
    reported: true,
  },
  {key: 'undock_distance', group: 'docking', label: 'Backs out of the dock by', type: 'double', min: 0, max: 100, def: 2, osMin: 0.5, osMax: 2, unit: 'm', step: 0.1},

  {key: 'motor_hot_temperature', group: 'motor', label: 'Too hot to mow from', help: 'The mow motor pauses and the mower goes home.', type: 'double', min: 20, max: 150, def: 70, unit: '°C', step: 1},
  {key: 'motor_cold_temperature', group: 'motor', label: 'Cool enough again at', type: 'double', min: 20, max: 150, def: 40, unit: '°C', step: 1},
  {key: 'mow_height_mm', group: 'motor', label: 'Cutting height', help: "Applies from the next start of the blade. 0 is the mower's own height.", osFrom: {api: HEIGHT_AT_ONCE_API, words: {help: "Applies at once, also while the blade runs. 0 is the mower's own height."}}, type: 'int', min: 0, max: 150, def: 0, unit: 'mm', step: 1, bladeHeight: true},
  // MowBite OS only, for its incidents
  {
    key: 'journal_enabled',
    group: 'journal',
    label: 'Keep a journal',
    help: 'MowBite OS keeps a journal of its processes on the mower, so an incident (an emergency stop, a failed docking, a crash) can be looked into later. A change applies from the next start.',
    type: 'bool',
    def: true,
    reported: true,
  },
  // MowBite OS only, where the platform has an obstacle sensor; a choice offers the values up to the OS's max
  {
    key: 'obstacle_mode',
    group: 'obstacles',
    label: 'Obstacles the sensors see',
    help: 'Show: they appear on the map with what the mower did, and it mows on as before. Stop: it stands with the blade off while one is in the way and goes on once the place is free. Drive around: like Stop, but an object that stands still is driven around with the blade on, the circle around it stays unmowed. For people and animals it always stops. Only what this mower can do is offered.',
    type: 'choice',
    def: 3,
    choices: ['Off', 'Show on the map', 'Stop for them', 'Drive around them'],
    // what stops it for people and animals taken away, and driving around with the blade on instead of standing
    confirmChoice: [
      {text: 'Change it? The mower then no longer stops for what the camera sees, it mows on.', when: (from, to) => from >= 2 && to < 2},
      {
        text: 'Change it? The mower then drives around objects that stand still with the blade on, instead of waiting with it off.',
        when: (from, to) => from === 2 && to === 3,
      },
    ],
    reported: true,
  },
  // how readily the sensors report an object (api 91), only the levels vision.obstacles.list offers
  {
    key: 'obstacle_sensitivity',
    group: 'obstacles',
    label: 'Sensitivity',
    help: 'How early and how often the mower reports an obstacle, and so how often it stops, drives around or shows one on the map. Careful reports more and often earlier, and so also stops more often for nothing. Relaxed reports fewer: it can then miss something in its way. People and animals are always reported as with Normal. Only what this mower can do is offered.',
    type: 'choice',
    def: 1,
    choices: ['Careful', 'Normal', 'Relaxed'],
    confirmChoice: [
      {text: 'Change it? The mower then reports fewer obstacles and can miss something in its way. People and animals stay as with Normal.', when: (from, to) => from !== 2 && to === 2},
    ],
    reported: true,
  },
  {
    key: 'obstacle_photos',
    group: 'obstacles',
    label: 'Keep a photo of each',
    help: 'With each new entry a photo of the whole camera picture, kept on the mower only. It can show people.',
    type: 'bool',
    def: true,
    reported: true,
  },
  // off: no picture kept in which the sensor saw a person (api 85)
  {
    key: 'obstacle_photos_people',
    group: 'obstacles',
    label: 'Keep photos of people',
    help: "Off: photos in which the camera detected a person aren't kept, nor those from a second before and after. The entry stays, without a photo. People it didn't detect can still be in photos. Photos kept before stay.",
    type: 'bool',
    def: false,
    reported: true,
    under: 'obstacle_photos',
  },
  // a photo from just before each emergency (api 103), only where emergency.image is offered; off deletes them all
  {
    key: 'emergency_photos',
    group: 'obstacles',
    label: 'Photo at each emergency stop',
    help: 'A photo from the camera facing the way the mower was driving, taken just before each emergency stop. It stays on the mower only and shows in the activity at the emergency stop. "Keep photos of people" applies to it too.',
    type: 'bool',
    def: true,
    reported: true,
    confirmOff: 'Turn it off? All emergency stop photos on the mower are deleted right away.',
    method: RPC.emergencyImage,
    off: () => forgetImages(RPC.emergencyImage),
  },
];

export const paramField = (key: string) => PARAM_FIELDS.find((f) => f.key === key);
// the field with MowBite OS's range, default and words (of its api) on it
export const onOs = (f: ParamField, os: boolean, api = 0): ParamField =>
  os
    ? {...f, label: f.osLabel ?? f.label, help: f.osHelp ?? f.help, min: f.osMin ?? f.min, max: f.osMax ?? f.max, def: f.osDef ?? f.def, same: f.osSame, ...(f.osFrom && api >= f.osFrom.api && f.osFrom.words)}
    : f;
// the ones this mower has, none of the reported ones before its params came
export const paramShown = (f: ParamField, params: Record<string, unknown>) => !f.reported || paramName(f.key) in params;
// the fields of a group this mower has
export const groupFields = (group: ParamGroup, params: Record<string, unknown>, os: boolean, api: number) =>
  PARAM_FIELDS.filter((f) => f.group === group && paramShown(f, params) && !(os && (f.osHidden || api < (f.osSince ?? 0))));
// a cutting height inside what the mower sets, 0 stays its own
export const fitHeight = (mm: number, b: BladeHeight) => (mm === 0 ? 0 : Math.min(b.max_mm, Math.max(b.min_mm, mm)));
export const paramName = (key: string) => PARAM.mowerLogic(key);
// going home at sunset: whether the mower has the setting, whether it's switched off on purpose there
export const hasSunsetSwitch = (params: Record<string, unknown>) => paramShown(paramField('dock_at_sunset')!, params);
export const mowsIntoNight = (params: Record<string, unknown>) => paramValue(params, paramField('dock_at_sunset')!) === false;

// the value the mower has, or its default while the list hasn't got it (see PARAM_DEFAULTS in lib/openmower). a switch
// is 0|1 on MowBite OS
export function paramValue(params: Record<string, unknown>, f: ParamField): number | boolean {
  const v = params[paramName(f.key)];
  if (f.type === 'bool') return typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : (f.def as boolean);
  return typeof v === 'number' ? v : (f.def as number);
}
// what the mower does when it rains, undefined for a value this app doesn't know
export const rainText = (params: Record<string, unknown>, os: boolean, api: number): string | undefined => {
  const f = onOs(paramField('rain_mode')!, os, api);
  return choiceText(f, paramValue(params, f) as number);
};

// a value that doesn't go with the others the mower has: the mow motor's "too hot" has to be above "cool again", or it
// pauses and goes on in turns (MowBite OS turns that down itself, OpenMower takes it)
export function paramConflict(params: Record<string, unknown>, key: string, value: number | boolean): string | null {
  if (key !== 'motor_hot_temperature' && key !== 'motor_cold_temperature') return null;
  const temp = (k: string) => (k === key ? (value as number) : (paramValue(params, paramField(k)!) as number));
  if (temp('motor_hot_temperature') > temp('motor_cold_temperature')) return null;
  return key === 'motor_hot_temperature' ? 'It has to be above "Cool enough again at".' : 'It has to be below "Too hot to mow from".';
}

// what's typed in a field (in the unit shown, a comma for the point allowed) as the mower's value, null when
// that's no number
export function parseParam(f: ParamField, text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  if (text.trim() === '' || !Number.isFinite(n)) return null;
  const v = n / (f.scale ?? 1);
  const fit = Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, v));
  return f.type === 'int' ? Math.round(fit) : Math.round(fit * 1e6) / 1e6;
}

// why a value typed in is turned down, null when it's taken: not a number, or outside what the field allows
export function paramError(f: ParamField, text: string): string | null {
  const n = Number(text.trim().replace(',', '.'));
  if (text.trim() === '' || !Number.isFinite(n)) return tr('Not a number, it stays as it was.');
  const v = n / (f.scale ?? 1);
  if ((f.min === undefined || v >= f.min) && (f.max === undefined || v <= f.max)) return null;
  const unit = f.unit ? ` ${f.unit}` : '';
  return f.min !== undefined && f.max !== undefined
    ? tr('Only {min} to {max}{unit}, the old value stays.', {min: showParam(f, f.min), max: showParam(f, f.max), unit})
    : f.min !== undefined
      ? tr('At least {min}{unit}, the old value stays.', {min: showParam(f, f.min), unit})
      : tr('At most {max}{unit}, the old value stays.', {max: showParam(f, f.max!), unit});
}

export function showParam(f: ParamField, value: number): string {
  const shown = value * (f.scale ?? 1);
  return dec(Math.round(shown * 1000) / 1000);
}

// the mower answers with what its node took, a value out of range comes back clamped. os: MowBite OS takes only numbers,
// a switch as 0|1, and its own names from that api on
export async function setParams(values: Record<string, number | boolean>, os = false): Promise<Record<string, number | boolean>> {
  const i = os ? knownSystemInfo() : null;
  const own = isMowbiteOs(i) && (i!.api ?? 0) >= OWN_NAMES_API;
  const params = Object.fromEntries(Object.entries(values).map(([key, v]) => [own ? OWN_LOGIC + key : paramName(key), os ? Number(v) : v]));
  const applied = await callRpc<Record<string, number | boolean>>(RPC.setParams, {params}, 15000);
  return Object.fromEntries(Object.entries(applied ?? {}).map(([name, v]) => [name.slice(name.lastIndexOf('/') + 1), v]));
}

// OpenMower doesn't store what's set this way. The container keeps the values set in the app and sets them again
// whenever the mower has other ones, so after its restart (docker/params.sh, /data/params.txt): "enabled 0|1" and a
// line "<full name> <value>" each
export interface KeptParams {
  enabled: boolean;
  values: Record<string, number | boolean>; // by key
}

export function parseKept(text: string): KeptParams {
  const kept: KeptParams = {enabled: true, values: {}};
  for (const line of text.split('\n')) {
    const [name, value] = line.trim().split(' ');
    if (name === 'enabled') kept.enabled = value !== '0';
    else if (name?.startsWith('/mower_logic/') && value !== undefined) {
      const v = value === 'true' ? true : value === 'false' ? false : Number(value);
      if (typeof v === 'boolean' || Number.isFinite(v)) kept.values[name.slice('/mower_logic/'.length)] = v;
    }
  }
  return kept;
}

// a number with at most 6 decimals, the container takes no more (and no exponent)
export const keptValue = (v: number | boolean) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

export const serializeKept = (k: KeptParams) =>
  [`enabled ${k.enabled ? 1 : 0}`, ...Object.entries(k.values).map(([key, v]) => `${paramName(key)} ${keptValue(v)}`), ''].join('\n');

const endpoint = () => apiBase() + '/cgi-bin/params';

// null: not served, an older container or MowBite not running as one, nothing is kept then
export async function loadKept(signal?: AbortSignal): Promise<KeptParams | null> {
  try {
    const res = await containerFetch(endpoint(), {cache: 'no-store', signal});
    if (!res?.ok || !res.headers.get('content-type')?.includes('text/plain')) return null;
    return parseKept(await res.text());
  } catch {
    return null;
  }
}

// what the container keeps then, it answers with its file (a line it doesn't take is left out). one that answers
// otherwise: what was sent
export async function saveKept(k: KeptParams): Promise<KeptParams> {
  const res = await mowerFetch(endpoint(), {method: 'POST', body: serializeKept(k)});
  if (!res.ok) throw new Error(`params ${res.status}`);
  return res.headers.get('content-type')?.includes('text/plain') ? parseKept(await res.text()) : k;
}
