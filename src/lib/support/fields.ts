import type {MowerState} from '@/hooks/useMowerState';
import type {MowerEvent} from '../events';
import type {UpdateState} from '../autoUpdate';
import type {KeptPlan} from '../diagnosis';
import {exportParams} from '../gardenExport';
import {isObj} from '../mergeChanges';
import type {PlannerSetting, PlannerSettings} from '../mowerBody';
import type {Redactor} from './redact';

// What of a structured answer may go into a support package: only fields named here, every string through the
// redactor. A field that isn't named is left out and counted, so one the mower adds later never comes in unnoticed.
//   true     a plain value (string, number, boolean, null)
//   false    known and left out on purpose, not counted
//   'area'   an area's name, replaced by its placeholder
//   'm'      local metres, to the millimetre so none reads as degrees near the datum
//   [spec]   a list of spec
//   {...}    an object with these fields; '*' for any other key (the key through the redactor too)
export type Spec = boolean | 'area' | 'm' | [Spec] | {[field: string]: Spec};

// every field of the app's type decided, more allowed: a field added to the type and not here doesn't compile
type All<T> = {[K in keyof T]-?: Spec} & {[field: string]: Spec};

export interface Picked {
  // fields and values that didn't fit their spec, left out
  dropped: number;
}

const drop = (p: Picked) => void p.dropped++;

export function pick(value: unknown, spec: Spec, r: Redactor, p: Picked): unknown {
  if (spec === false) return undefined;
  // an object or a list the answer doesn't have (blade_height: null) says nothing
  if (value === null && typeof spec === 'object') return null;
  if (spec === 'm') return typeof value === 'number' && Number.isFinite(value) ? r.number(Math.round(value * 1000) / 1000) : drop(p);
  if (spec === true || spec === 'area') {
    if (typeof value === 'string') return spec === 'area' ? r.area(value) : r.text(value);
    if (typeof value === 'number' && Number.isFinite(value)) return r.number(value);
    if (value === null || typeof value === 'boolean') return value;
    return drop(p);
  }
  if (Array.isArray(spec)) {
    if (!Array.isArray(value)) return drop(p);
    return value.map((v) => pick(v, spec[0], r, p)).filter((v) => v !== undefined);
  }
  if (!isObj(value)) return drop(p);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const named = Object.hasOwn(spec, k);
    const s = named ? spec[k] : Object.hasOwn(spec, '*') ? spec['*'] : undefined;
    if (s === undefined) {
      drop(p);
      continue;
    }
    const kept = pick(v, s, r, p);
    if (kept !== undefined) out[named ? k : r.text(k)] = kept;
  }
  return out;
}

// key and values per line ("key value ..."), as the container's text answers have them: the lines allowed
export function pickLines(text: string, spec: Record<string, boolean>, r: Redactor, p: Picked): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    const key = t.split(/\s+/)[0];
    if (!key) continue;
    if (!Object.hasOwn(spec, key)) drop(p);
    else if (spec[key]) out.push(r.text(t));
  }
  return out;
}

// planner.settings: the settings by name, and how the planner turns its angles
const plannerSettings = {
  settings: {
    '*': {value: true, default: true, stored: true, type: true, unit: true, min: true, max: true, choices: [true], settable: true, confirmed: true, from: true,
    nullable: true, auto_value: true, ignored: true, covers: [true], refused: {'*': true}, reach: true} satisfies All<PlannerSetting>,
  },
  own_angle: true,
  file: false,
  angle_steps: true,
  angle_mows: true,
  angle_turned: true,
  finished_mows: true,
  job_open: true,
  drawn_edge_default: true,
  version: true,
} satisfies All<PlannerSettings>;

// map/json: names replaced, the datum never (it's not in map/json, a backup's map has it)
const map = {
  areas: [
    {
      id: true,
      properties: {name: 'area', '*': true},
      outline: [{x: 'm', y: 'm'}],
    },
  ],
  docking_stations: [{id: true, position: {x: 'm', y: 'm'}, heading: true}],
  datum: false,
} satisfies Spec;

// a plan the container kept (lib/diagnosis KeptPlan)
const plan = {
  t: true,
  areaId: true,
  paths: [{points: [['m']], poseIndex: [true], poses: true, segments: [{start: true, end: true, type: true, maneuver: true}], outline: true}],
  kept: true,
  fingerprint: true,
  angles: {'*': true},
  warnings: [true],
} satisfies All<KeptPlan>;

export const FIELDS = {
  // version.cgi
  version: {version: true, level: true, art: true},
  // robot_state/json
  state: {
    battery_percentage: true,
    gps_percentage: true,
    current_action_progress: true,
    current_state: true,
    current_sub_state: true,
    current_area: true,
    current_path: true,
    current_path_index: true,
    left_out: [{path: true, first: true, last: true, retry: true}],
    retry: {path: true, first: true, last: true, index: true},
    emergency: true,
    is_charging: true,
    rain_detected: true,
    pose: {x: 'm', y: 'm', heading: true, pos_accuracy: true, heading_accuracy: true, heading_valid: true},
    // MowBite OS's robot_state has these too
    emergency_reason: true,
    blade_running: true,
    hardware: true,
    pause_kind: true,
    pause_reason: true,
    task_count: true,
    task_index: true,
    waiting: {for: true, since: true, from: true, until: true},
    announced: {by: true, command: true, seconds_left: true},
    emergency_home_only: true,
    rear_watch: true,
  } satisfies All<MowerState>,
  // events.history
  events: [
    {
      id: true,
      type: true,
      t: true,
      job_id: true,
      session_id: true,
      x: 'm',
      y: 'm',
      state: true,
      available: true,
      camera_id: true,
      obstacle_id: true,
      protocols: [true],
      width: true,
      height: true,
      enabled: true,
      area_id: true,
      area_name: 'area',
      called_home: true,
      left_out: true,
      // pieces of the plan left out and mowed later (api 105): poses of the path and counts
      first: true,
      last: true,
      retry: true,
      pieces: true,
      left_out_pieces: true,
      reason: true,
      attempts: true,
      emergency: true,
      alarm: true,
      battery_voltage: true,
      action: true,
      area_type: true,
      obstacles: true,
      driven: true,
      driven_reason: true,
      points: true,
      area_m2: true,
      dock_id: true,
      heading: true,
      message: true,
      severity: true,
      resume: true,
      limit: true,
      accuracy: true,
      distance: true,
      area: true,
      path: true,
      code: true,
      datum_state: true,
      phase: true,
      index: true,
      rounds: true,
      expected_s: true,
      arrived: true,
      changed: [true],
      below_default: [true],
      until: true,
      at: true,
      angle: true,
      seconds: true,
      // going on or home by itself (api 119)
      after: true,
      minutes: true,
      paused_reason: true,
      // the way from away (api 120), and the ids of the parts of the map not settled yet (api 121)
      command: true,
      days: true,
      open: [true],
      bits: [true],
      source: true,
      client: true,
      current: true,
      temperature: true,
      sun_elevation: true,
      battery_percentage: true,
      cause: true,
      direct_blocked: true,
      guide: true,
      run: true,
      of: true,
      ok: true,
      hold: true,
      state_before: true,
      stalled: {node: true, seconds: true, limit: true},
      detail: true,
      incident: true,
      safety: true,
      clock_reason: true,
      what: true,
      setting: true,
      before: true,
      backup_of: true,
      confirm: true,
      since: true,
      // docking by the position (api 96)
      correction: true,
      along: 'm',
      across: 'm',
      confirm_time: true,
      losses: true,
      nudges: true,
      // CELLULAR: left out whole, it names the operator, the APN and the eSIM profile
      cellular: false,
      // CELLULAR_LIMIT: how much of the month's data went over the modem
      percent: true,
      month: true,
      used_mb: true,
      limit_mb: true,
      // MowBite OS: the caster and its mountpoint are known values (knownOf), the port says nothing
      host: false,
      mountpoint: false,
      previous_host: false,
      previous_mountpoint: false,
      port: true,
      previous_port: true,
      // SMS: what became of it. which one only the mower's own log needs
      result: true,
      sms_id: false,
      // the firmware measured with the device's hash
      entry: false,
      obstacles_driven: true,
      status: true,
      summary: true,
      file: true,
      kind: true,
      backup: true,
      // FIRMWARE_UPDATED, FIRMWARE_FAILED: which of its boards (rtk, chassis, cutter)
      board: true,
      from: true,
      to: true,
      goal_x: 'm',
      goal_y: 'm',
      outside_shape: [{part: true, by: true}],
      version: true,
      added: [true],
      removed: [true],
      keep_out_r: true,
      keep_out_x: 'm',
      keep_out_y: 'm',
      class: true,
      confidence: true,
      age_s: true,
      // OBSTACLE_SEEN's flag and EMERGENCY_PHOTO's photo (api 103): a photo of the mower never goes in, nor what names one
      image: false,
      emergency_id: true,
      r: true,
      at_start: true,
      areas: true,
      date: true,
      platform: true,
      stage: true,
      step: true,
      answer: true,
      attempt: true,
      key: true,
      lines: [true],
      mower_state: true,
      // SETUP_NOTE: the firmware the boards report and the one measured, the steps that passed with it
      firmware: true,
      measured: true,
      steps: [true],
      // SETUP_STEP: what the owner typed when skipping a step, skip has the reason
      note: false,
      part: true,
      passed: true,
      rpm: true,
      seen: true,
      skip: true,
      speed: true,
      unit: true,
      value: true,
      value_id: true,
      sub_state: true,
      // the kernel or the base system that didn't stay
      release: true,
      revision: true,
      times: true,
      crashed_at: true,
      job_id_before: true,
      // why a calibration or a docking couldn't start
      blocked_by: true,
      free_length: true,
      gravity: true,
      length: true,
      rate: true,
      slope: true,
      station_clearance: true,
      strip_length: true,
      strip_width: true,
      tilt: true,
      align: true,
      needed: true,
      room: true,
      // STUCK and the pause after it: tries at one place, how backing out ended
      try: true,
      tries: true,
      back: true,
      backed_out: true,
      // no room at the start of a way: how far and which way it got free, the try and how it ended
      escape: 'm',
      escape_result: true,
      escape_try: true,
      escape_way: true,
      // the login: the account that signed in or out and the name its owner gave it stay on the mower
      device_id: false,
      name: false,
      // worked out by the app (events markSentHome), the summary tells it apart by it
      sentHome: true,
    } satisfies All<MowerEvent>,
  ],
  plannerSettings,
  map,
  // the updater's answer (lib/autoUpdate): its status and conf by key, without the room it could free
  updater: {
    conf: {'*': true},
    parts: [{id: true, name: true, kind: true, container: true, gate: true}],
    requested: true,
    // os_env: OpenMower's .env, the datum among it
    status: {'*': true, os_env: false},
    room: false,
    log: [true],
    skew: true,
  } satisfies All<UpdateState>,
  // lib/gardenExport, with the plans of the run
  garden: {
    format: true,
    version: true,
    created: true,
    app_version: true,
    rpc_methods: [true],
    mower_model: true,
    mower_sizes: {'*': true},
    map,
    planner_settings: plannerSettings,
    params: {'*': true},
    run: {map, planner_settings: plannerSettings, params: {'*': true}, plans: [plan]},
  },
} satisfies Record<string, Spec>;

// key per line: system.cgi without the network, schedule.cgi without where the garden is (pos, for the weather)
export const LINES = {
  system: {
    remote: true,
    mem_total: true,
    mem_available: true,
    disk_total: true,
    disk_free: true,
    data_total: true,
    data_free: true,
    load: true,
    cpu_percent: true,
    uptime: true,
    cpus: true,
    cpu_temp: true,
    wifi_signal: true,
    wifi_iface: false,
    net_iface: false,
    net_ip: false,
  },
  schedule: {
    enabled: true,
    skiprain: true,
    skipforecast: true,
    forecasthours: true,
    skipcold: true,
    mintemp: true,
    minbattery: true,
    tz: true,
    plan: true,
    pause: true,
    handstop: true,
    pos: false,
  },
  stats: {since: true, total: true, hour: true, maint: true},
  battery: {run: true, charge: true, dis: true},
} satisfies Record<string, Record<string, boolean>>;

// OpenMower's parameters: the nodes the garden export keeps, without anything private (lib/gardenExport)
export function pickParams(params: Record<string, unknown>, r: Redactor, p: Picked): Record<string, unknown> {
  const kept = exportParams(params);
  p.dropped += Object.keys(params).length - Object.keys(kept).length;
  return pick(kept, {'*': true}, r, p) as Record<string, unknown>;
}

// a value of a setup step or of a run of the firmware measurement, without its texts
const setupValue = {id: true, value: true, unit: true, min: true, max: true, ok: true, texts: false};
const version = {date: true, revision: true, version: true};
// a part of update.status, the rows of the kernel and the base system have them too
const updatePart = {
  auto: true,
  available: {api: true, api_break: true, blocked: {reason: true, result: true, t: true}, from: true, min_app: true, news: true, ...version},
  before_previous: version,
  crashes_since_install: true,
  id: true,
  installed_at: true,
  name: true,
  previous: version,
  running: version,
};
// how long an update takes that restarts the mower
const restartTimes = {battery_after_s: true, check_s: true, expected_s: true, guide_after_s: true};
// a key of robot.geometry.get: a number, or points in metres from the drive axle
const geometryKey = (value: Spec) => ({
  value,
  default: value,
  stored: true,
  type: true,
  unit: true,
  min: true,
  max: true,
  settable: true,
  confirmed: true,
});
const points: Spec = [['m']];

// MowBite OS's methods never read for a package: logins, pushes, the wifi around, photos and recordings, what tells where the
// garden is (the stations near it, its earlier maps with their datum), and the sensors as the expert page has them
export const NEVER_READ = [
  /^ntrip\.(get|mountpoints)$/,
  /^map\.backup\./,
  /^sensors\.list$/,
  /^notify\./,
  /^host\.(wifi_scan$|remote_)/,
  /^vision\.obstacles\.image$/,
  /^emergency\.image$/,
  /^alarm\.photos\./,
  /^incidents\.(download|get)$/,
  /^setup\.image$/,
  /^camera\.stream$/,
];

// MowBite OS's answers a package takes, by method of the pinned contract (os-api.schema.json): its fields are decided
// here, a test turns red for one that isn't
export const OS = {
  'system.info': {
    api: true,
    api_break: true,
    blade_height: {default_mm: true, max_mm: true, min_mm: true},
    board: {type: true, variant: true},
    data_rollback: {backup: true, backup_of: true, confirm: true, from: true, t: true, to: true},
    map_frame: true,
    map_frame_open: true,
    mqtt: true,
    name: true,
    names: true,
    platform: true,
    schema: true,
    setting_notices: [{before: true, reason: true, setting: true, t: true, value: true}],
    setup_wifi_gesture: {button: true, open_s: true, presses: true, within_s: true},
    stop_release: {free_s: true, hold_s: true, max_hold_s: true},
    update_path: true,
    version: true,
  },
  // the keys of system.cgi, without the network
  'system.stats': LINES.system,
  'update.status': {
    at: true,
    auto: {enabled: true, from: true, to: true},
    bytes: true,
    component: true,
    components: [{...updatePart, own_skipped: {reason: true, revision: true}, source: true}],
    battery_percentage: true,
    base: {
      ...updatePart,
      fallback: {reason: true, revision: true, t: true},
      restart: {at: true, system: true},
      times: restartTimes,
    },
    base_trial_hold: true,
    kernel: {
      ...updatePart,
      fallback: {reason: true, release: true, t: true},
      kind: true,
      previous_features_off: {'*': true},
      restart: {at: true, slot: true},
      slot: true,
      times: restartTimes,
      vendor_exit: true,
    },
    kernel_trial_hold: true,
    chain: {running: true, t: true, reason: true, parts: [{id: true, revision: true, state: true, reason: true}]},
    last: {battery_percentage: true, component: true, limit: true, message: true, name: true, reason: true, result: true, revision: true, t: true},
    limit: true,
    origin: {
      channel: true,
      checked_at: true,
      downloading: true,
      download: {component: true, version: true, revision: true, bytes: true, percent: true, resumed: true, size: true},
      index_date: true,
      index_serial: true,
      message: true,
      result: true,
      url: true,
    },
    percent: true,
    phase: true,
    reason: true,
    revision: true,
  },
  'robot.geometry.get': {
    blade_sizes: [{id: true, value: true}],
    wheel_set: true,
    wheel_sets: [{id: true}],
    calibration_fixed: {default: [true], stored: true, value: [true]},
    platform: true,
    // by key of x-geometry: the numbers, the outlines and the parts of the shape
    settings: {
      '*': geometryKey(true),
      robot_outline: geometryKey(points),
      dock_footprint: geometryKey(points),
      robot_shape: geometryKey([{id: true, kind: true, points, closed: true}]),
    },
    version: true,
  },
  // read by lib/roslog (readRpcLog), the text through the filter
  'logs.recent': [{level: true, msg: true, node: true, t: true}],
  'events.history': FIELDS.events,
  'incidents.list': [{bytes: true, created: true, id: true, reason: true, replay: true, safety: true, state: true, triggers: [true]}],
  'stats.get': {
    from: true,
    hours: [{blade_s: true, driven_m: true, mowed_m: true, runs: true, t: true}],
    parts: [{base_blade_s: true, done_at: true, due_h: true, key: true}],
    schema: true,
    since: true,
    total: {blade_s: true, driven_m: true, mowed_m: true, runs: true},
  },
  'stats.stops': {
    last: [{activity: true, class: true, explained: true, incident: true, kind: true, reason: true, t: true}],
    schema: true,
    weeks: [
      {
        blade_h: true,
        reasons: [{class: true, count: true, reason: true}],
        standstills: true,
        start: true,
        stops: true,
        unexplained: true,
        week: true,
      },
    ],
  },
  'sensors.history': {
    from: true,
    sensors: [{key: true, name: true, points: [[true]], sensor_id: true, unit: true}],
    step: true,
    to: true,
    truncated: true,
  },
  // local metres, no times: the track of a job
  'position.history': {
    buffer: points,
    error: true,
    segments: [{attributes: {blades: true, job_id: true, session_id: true}, points}],
    thinned: true,
  },
  'vision.obstacles.list': {
    limit: {bytes: true, days: true, entries: true},
    mode: true,
    mode_max: true,
    obstacles: [
      {
        action: true,
        camera_id: true,
        class: true,
        confidence: true,
        count: true,
        id: true,
        image: false,
        job_id: true,
        keep_out_r: true,
        kind: true,
        // what the owner said it is, without the words of their own
        label: {class: true, other: false, t: true, verdict: true},
        last_t: true,
        left_out: true,
        r: true,
        t: true,
        x: 'm',
        y: 'm',
      },
    ],
    photos: true,
    sensitivities: [true],
    sensitivity: true,
    sight: {ok: true, reason: true},
  },
  // the state of the setup without its texts and pictures; what was typed into a step stays out, the value written of
  // the step firmware too (pack withoutWritten)
  'setup.get': {
    catalog: true,
    complete: true,
    current: true,
    // written: the firmware with the device's hash
    firmware: {device: true, failed: true, force: true, needed: true, offered: true, passed: true, runs: true, written: false},
    platform: true,
    restart_pending: true,
    safety: {
      closed: [{part: true, reason: true, step: true, t: true}],
      date: true,
      firmware: true,
      firmware_source: true,
      open: true,
      other_firmware: [true],
      source: true,
      why: true,
    },
    stage: true,
    stages: [{id: true, state: true, texts: false}],
    steps: [
      {
        ask: {active_high: true, line: true, part: true},
        attempt: true,
        auto: true,
        blocked: [{message: true, reason: true}],
        check: true,
        confirm: false,
        ends_at: true,
        firmware: true,
        id: true,
        image: false,
        inputs: [
          {advanced: true, ask: true, by_hand: true, max: true, min: true, name: true, platform: true, texts: false, type: true, unit: true, value: false, values: false},
        ],
        kind: true,
        lines: [{active: true, assigned: true, delay_ms: true, held: true, name: true, reason: true, role: true}],
        mark: [true],
        motion: {blade: true, max_distance: true, max_speed: true, max_time: true, raised: true, wheels: true},
        needs: [true],
        open: true,
        operator_errors_left: true,
        parts: [{id: true, state: true, texts: false}],
        progress: {n: true, of: true},
        restart: true,
        // note: what the owner typed when skipping it
        result: {attempt: true, firmware: true, message: true, note: false, ok: true, part: true, reason: true, skip: true, t: true},
        safety: true,
        skip_reasons: false,
        skippable: true,
        stage: true,
        start: true,
        state: true,
        symbol: true,
        texts: false,
        values: [setupValue],
      },
    ],
    version: true,
  },
  // the device's hash out: as device_hash, in each run's entry and in what was written
  'setup.firmware.export': {
    api: true,
    catalog: true,
    device_hash: false,
    failed: true,
    firmware_source: true,
    needed: true,
    passed: true,
    platform: true,
    runs: [
      {
        n: true,
        t0: true,
        t1: true,
        firmware: true,
        entry: false,
        result: true,
        reason: true,
        steps: {
          '*': {
            state: true,
            reason: true,
            message: true,
            part: true,
            attempt: true,
            t: true,
            values: [setupValue],
            rounds: [{round: true, values: [setupValue]}],
          },
        },
        operator_errors: [{step: true, part: true, reason: true, t: true}],
        link: {checksum_errors: true, length_errors: true, unknown_frames: true, seconds: true, frames: {'*': true}, unknown: {'*': true}},
      },
    ],
    written: false,
  },
  'camera.list': [
    {
      available: true,
      detail: true,
      detections: true,
      height: true,
      id: true,
      kind: true,
      name: true,
      position: true,
      protocols: [true],
      reason: true,
      width: true,
    },
  ],
} satisfies Record<string, Spec>;

export type OsMethod = keyof typeof OS;
