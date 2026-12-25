import type {MowerMap} from '@/hooks/useMowerMap';
import {tr} from '../i18n';
import {isPin} from '../mowerBody';
import {PARAM} from '../openmower';
import {CONTAINER_LEVEL} from '../updates';
import {closedRings} from '../rings';
import {CALIB_LIST, demoYaml} from './calib';
import {demoFlags} from './flags';
import {demoMap, DEMO_PARAMS, DEMO_SENSORS} from './garden';
import {demoSoundAsk, demoSoundStatus} from './openMowerSounds';
import {osSensorInfos} from './osSensors';
import {DEMO_PLAN, demoMows} from './world';

// What the MowBite container on a mower answers (docker/*.cgi), for the demo mower: the schedule, the map backups,
// the settings and the histories its recorders keep. Changes stay in memory until the app is closed.

const text = (body: string) => new Response(body, {headers: {'content-type': 'text/plain'}});
const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {headers: {'content-type': 'application/json', ...headers}});
const missing = () => new Response('', {status: 404});

const planTime = `${String(DEMO_PLAN.hour).padStart(2, '0')}:${String(DEMO_PLAN.minute).padStart(2, '0')}`;
let schedule = ['enabled 1', 'minbattery 80', 'skiprain 1', 'skipforecast 0', 'forecasthours 1', `plan ${DEMO_PLAN.days.join(',')} ${planTime}`, ''].join('\n');
let notify = '';
let notifySnooze = 0;
let params = 'enabled 1\n';
let settings: unknown = {};
let settingsVersion = 1;
let backups: {id: string; t: number; name: string; areas: number; auto: boolean; size: number; map: MowerMap}[] | null = null;

// a save of the push messages like notify.cgi: a token is only told as there and only kept for its server, the phones
// signed up stay
function savedNotify(body: string): string {
  const lines = body.split('\n').filter(Boolean);
  const before = notify.split('\n');
  const at = (key: string, from: string[]) => from.find((l) => l.startsWith(`${key} `));
  const token = at('token', lines);
  const kept = token ? token !== 'token -' : !!at('token', before) && at('server', lines) === at('server', before);
  return [...lines.filter((l) => !/^(token|push) /.test(l)), ...before.filter((l) => l.startsWith('push ')), ...(kept ? ['token set'] : []), ''].join('\n');
}

function backupList() {
  if (!backups) {
    // with the garden's datum, like a backup the container makes
    const map: MowerMap = Object.assign(closedRings(demoMap()), {
      datum: {lat: DEMO_PARAMS['/ll/services/gps/datum_lat'] as number, lon: DEMO_PARAMS['/ll/services/gps/datum_long'] as number},
    });
    const size = JSON.stringify(map).length;
    const now = Date.now() / 1000;
    // pins not counted, like lib/backups
    const areas = map.areas.filter((a) => !isPin(a)).length;
    backups = [
      {id: 'demo-2', t: now - 3 * 86400, name: tr('before the flower bed'), areas, auto: false, size, map},
      {id: 'demo-1', t: now - 12 * 86400, name: '', areas, auto: true, size, map},
    ];
  }
  return backups;
}

// the mow going on at a moment, the latest first: one taken up again is mowing while the one before would still be charging
const mowAt = (t: number) => [...demoMows()].reverse().find((m) => t >= m.start && t < m.end);

// what the mower did at a moment (unix seconds): mowing, charging for an hour after it, or full in the dock
function phase(t: number): {mowing: boolean; charging: boolean; battery: number} {
  const now = mowAt(t);
  if (now) return {mowing: true, charging: false, battery: Math.max(0.05, 1 - (t - now.start) / 6000)};
  for (const m of [...demoMows()].reverse()) {
    const low = Math.max(0.05, 1 - (m.end - m.start) / 6000);
    const charged = (t - m.end) / 3600;
    if (t >= m.end && low + charged < 1) return {mowing: false, charging: true, battery: low + charged};
  }
  return {mowing: false, charging: false, battery: 1};
}

function sensorValue(id: string, t: number): number | null {
  const p = phase(t);
  const docked = !p.mowing;
  const w = Math.sin(t / 700 + id.length);
  switch (id) {
    case 'om_v_battery':
      return 24.7 + 3.5 * p.battery + (p.charging ? 0.5 : 0);
    case 'om_v_charge':
      return docked ? 32.1 : 0;
    case 'om_charge_current':
      return p.charging ? 1.25 : 0;
    case 'om_gps_accuracy':
      return 0.019 + 0.004 * w;
    case 'om_mow_motor_rpm':
      return p.mowing ? 3050 + 30 * w : 0;
    case 'om_mow_motor_current':
      return p.mowing ? 1.1 + 0.2 * w : 0;
    case 'om_mow_motor_temp':
      return (p.mowing ? 46 : 24) + w;
    case 'om_left_esc_temp':
    case 'om_right_esc_temp':
      return (p.mowing ? 41 : 31) + w;
    case 'om_mow_esc_temp':
      return (p.mowing ? 43 : 33) + w;
    // the live picture of the front camera watched now and then, the corrections late once
    case 'stereo_fps':
      return t % 40000 < 1200 ? 24 : 0;
    case 'vision_rate':
    case 'vision_right_rate':
      return 2 + 0.05 * w;
    case 'os_correction_age':
      return t % 70000 < 600 ? 14 : 0.5 + 0.2 * w;
    default:
      return null;
  }
}

// the machine's own values as the recorder keeps them (system.sh): memory in use %, the cpu's temperature and load, the
// wifi and the free disk in GB, warmer and the wifi weaker while it's out mowing
function systemValue(id: string, t: number): number | null {
  const p = phase(t);
  const w = Math.sin(t / 900 + id.length);
  switch (id) {
    case 'sys_mem':
      return 39 + 2 * w + (p.mowing ? 3 : 0);
    case 'sys_cpu_temp':
      return (p.mowing ? 54 : 47) + 2 * w;
    case 'sys_load':
      return (p.mowing ? 0.9 : 0.35) + 0.15 * w;
    case 'sys_wifi':
      return Math.round((p.mowing ? -66 : -58) + 3 * w);
    case 'sys_disk_free':
      return 5.26 - 0.002 * ((t / 3600) % 24);
    default:
      return null;
  }
}
const SYSTEM_IDS = ['sys_mem', 'sys_cpu_temp', 'sys_load', 'sys_wifi', 'sys_disk_free'];

// the last 24 h in the recorder's 5 minute buckets: "id t lo hi value", tabs between
function sensorHistory(): string {
  const now = Math.floor(Date.now() / 1000 / 300) * 300;
  const lines: string[] = [];
  for (const id of SYSTEM_IDS) {
    for (let t = now - 86400; t < now; t += 300) {
      const around = [systemValue(id, t)!, systemValue(id, t + 150)!, systemValue(id, t + 299)!];
      lines.push([id, t, Math.min(...around).toFixed(3), Math.max(...around).toFixed(3), around[1].toFixed(3)].join('\t'));
    }
  }
  for (const {sensor_id: id} of [...DEMO_SENSORS, ...osSensorInfos()]) {
    for (let t = now - 86400; t < now; t += 300) {
      const v = sensorValue(id, t + 150);
      if (v === null) continue;
      const around = [sensorValue(id, t)!, v, sensorValue(id, t + 299)!];
      lines.push([id, t, Math.min(...around).toFixed(3), Math.max(...around).toFixed(3), v.toFixed(3)].join('\t'));
    }
  }
  return lines.join('\n');
}

// ten weeks of mowing every other day, the charges a little longer lately: "charge|run start end minutes from to"
function batteryHistory(): string {
  const now = Date.now() / 1000;
  const lines: string[] = [];
  for (let day = 70; day >= 1; day -= 2) {
    const start = now - day * 86400;
    const age = (70 - day) / 70;
    const minutes = 27 + Math.round(3 * Math.sin(day));
    const low = 27.2 - 0.25 * age - 0.1 * Math.sin(day * 1.3);
    lines.push(`run ${Math.round(start)} ${Math.round(start + minutes * 70)} ${minutes} 28.2 ${low.toFixed(2)}`);
    const charge = Math.round(34 + 4 * age + 2 * Math.sin(day * 0.7));
    lines.push(`charge ${Math.round(start + minutes * 70)} ${Math.round(start + minutes * 70 + charge * 60)} ${charge} ${low.toFixed(2)} 28.2`);
  }
  return lines.join('\n');
}

// what the container keeps of the last week: the gps every 5 s (lib/gpslog), the ros warnings and the planner's lines
const KEPT_DAYS = 7;
const oldestKept = () => Math.round(Date.now() / 1000 - KEPT_DAYS * 86400);
// "<unix time> ..." lines in [from, to]
const within = (lines: string[], from: number, to: number) =>
  lines
    .filter((l) => {
      const t = Number(l.split(' ')[0]);
      return t >= from && t <= to;
    })
    .join('\n');

function gpsHistory(from: number, to: number): string {
  const dock = demoMap().docking_stations[0].position;
  const lines: string[] = [];
  for (let t = Math.ceil(Math.max(from, oldestKept()) / 5) * 5; t <= to; t += 5) {
    const m = mowAt(t);
    const a = m ? (t - m.start) / 60 : 0;
    const [x, y] = m ? [dock.x + 3 + 2.5 * Math.sin(a), dock.y - 4 + 2 * Math.sin(a * 1.7)] : [dock.x, dock.y];
    const charge = m ? '0.0 0.00' : '28.6 0.12';
    const motor = m ? '1.42 3150 41.5 40.8' : '0.00 0 30.1 30.4';
    lines.push(`${t} ${m ? 'MOWING' : 'IDLE'} ${x.toFixed(3)} ${y.toFixed(3)} 0.018 -61 ${charge} ${(a % 6.28).toFixed(3)} ${m ? 0 : '-'} - - 27.4 ${motor}`);
  }
  return lines.join('\n');
}

const rosHistory = (from: number, to: number) =>
  within(
    demoMows().flatMap((m) => [
      `${(m.start + 2.4).toFixed(3)} WARN /mower_logic: Starting mowing, battery at 98%`,
      `${(m.end - 30.2).toFixed(3)} WARN /mower_logic: Docking: GPS accuracy 0.04 m, approaching the dock`,
    ]),
    from,
    to,
  );

const plannerHistory = (from: number, to: number) =>
  within(
    demoMows().flatMap((m) => [`${(m.start + 1.1).toFixed(3)} INFO planning area 1: 42 passes, 18.5 m2`, `${(m.start + 1.9).toFixed(3)} INFO plan kept`]),
    from,
    to,
  );

// what stats.sh counts, from the demo mows: blade time and 0.3 m/s with the blade by the hour, 40 m without a run.
// the blades two thirds through their hours

let parts: string[] | null = null;
function demoStats(): {text: string; blade: number} {
  const now = Date.now() / 1000;
  const hours = new Map<number, number[]>();
  let since = now;
  for (const m of demoMows()) {
    since = Math.min(since, m.start);
    for (let t = m.start; t < Math.min(m.end, now); ) {
      const h = t - (t % 3600);
      const until = Math.min(m.end, now, h + 3600);
      const v = hours.get(h) ?? [0, 0, 0, 0];
      v[0] += until - t;
      v[1] += (until - t) * 0.3;
      if (t === m.start) {
        v[2] += 40;
        v[3] += 1;
      }
      hours.set(h, v);
      t = until;
    }
  }
  const total = [...hours.values()].reduce((a, v) => a.map((x, i) => x + v[i]), [0, 0, 0, 0]);
  parts ??= [`blade 80 ${Math.max(0, total[0] - 0.65 * 80 * 3600).toFixed(1)} ${Math.round(now - 9 * 86400)}`, 'clean 200 0 0'];
  const line = (v: number[]) => `${v[0].toFixed(1)} ${v[1].toFixed(1)} ${v[2].toFixed(1)} ${v[3]}`;
  const text = [
    `since ${Math.round(since)}`,
    `total ${line(total)}`,
    ...[...hours].sort((a, b) => a[0] - b[0]).map(([h, v]) => `hour ${Math.round(h)} ${line(v)}`),
    ...parts.map((p) => `maint ${p}`),
  ].join('\n');
  return {text, blade: total[0]};
}

const SYSTEM = [
  'remote 0',
  'mem_total 3976200192',
  'mem_available 2415919104',
  'disk_total 15384707072',
  'disk_free 5261334528',
  'data_total 15384707072',
  'data_free 5261334528',
  'load 0.42',
  'cpus 4',
  'cpu_temp 48.7',
  `uptime ${6 * 86400 + 4 * 3600}`,
  'wifi_iface wlan0',
  'wifi_signal -58',
  'net_iface wlan0',
  'net_ip 192.168.178.42',
].join('\n');

// the updater next to MowBite (lib/autoUpdate), made up: MowBite has something new, OpenMower is up to date, the planner
// from github in an unknown state
let room = [
  {id: '5d97bb5f3d94', bytes: 1_116_000, refs: 'mowbite_planner:before-0888dd0', kind: 'planner'},
  {id: '274873b1639d', bytes: 10_630_000, refs: 'ghcr.io/mkaaaaaay/mowbite:rb-1792840000-274873b1', kind: 'rollback'},
  {id: 'a1b2c3d4e5f6', bytes: 2_336_000_000, refs: '-', kind: 'dangling'},
];
let cache = 1_262_000_000;
let updateConf = 'mowbite beta\nmowbite_auto 1\nopenmower edge\nopenmower_auto 0\nplanner_auto 0\ncount 1\nat 03:00\ndays daily\n';
// an update asked for: each part goes through its steps within seconds, the way the bar shows a real one. a step:
// its name, its seconds and of unpacking or building how many
type DemoStep = [step: string, secs: number, of?: number];
const OS_THERE: DemoStep[] = [['prepare', 2], ['download', 4], ['extract', 2, 3], ['stop', 2], ['start', 2], ['wait', 3]];
const DEMO_STEPS: Record<string, DemoStep[]> = {
  openmower: [['prepare', 2]],
  planner: [['prepare', 2], ['build', 12, 9], ['restart', 3], ['wait', 5]],
  mowbite: [['prepare', 2], ['download', 8], ['extract', 3, 4], ['restart', 3], ['wait', 4]],
  back: [['back', 3], ['restart', 3], ['wait', 4]],
  // the updater itself: its download, then it restarts on the new version (a few seconds without an answer)
  updater: [['prepare', 2], ['download', 5]],
  // MowBite OS in OpenMower's place, the same not running as it should, and back to OpenMower
  osThere: OS_THERE,
  osFails: [...OS_THERE, ['back', 3]],
  osBack: [['export', 2], ['stop', 2], ['back', 3]],
};
let demoRun: {t: number; parts: string[]} | null = null;
// a look for updates asked for: the demo mower looks for 8 seconds and finds nothing new
let demoLook = 0;
// a request as the updater takes it: noted (taken) for 2 seconds before its run, look or deletion shows, like the
// updater's first look at the mower; deleting and a look for room show nothing else until they're done
const TAKE = 2;
let demoTaken: {t: number; word: string; done?: () => void} | null = null;
const take = (word: string, done?: () => void) => (demoTaken = {t: Date.now() / 1000, word, done});
const demoDone: Record<string, number> = {};
function demoProgress(status: Record<string, string>, now: number) {
  if (demoTaken) {
    if (now - demoTaken.t < TAKE) status.taken = `${Math.round(demoTaken.t)} ${demoTaken.word}`;
    else {
      demoTaken.done?.();
      demoTaken = null;
    }
  }
  if (!demoRun || now < demoRun.t) return;
  const part = (p: string) => (p === 'back' ? 'mowbite' : p.startsWith('os') ? 'os' : p);
  let t = now - demoRun.t;
  for (const p of demoRun.parts) {
    for (const [step, secs, of] of DEMO_STEPS[p]) {
      if (t < secs) {
        const pct = step === 'download' || of ? Math.floor((100 * t) / secs) : '-';
        status.progress = [part(p), step, pct, Math.round(now - t), ...(of ? [Math.floor((of * t) / secs), of] : [])].join(' ');
        // (the updater updates itself after the others, on a bar of its own)
        status.run_parts = p === 'updater' ? p : demoRun.parts.filter((x) => x !== 'updater').map(part).join(' ');
        status.result = 'running';
        // (where a switch is, as the updater notes it once it's under way)
        if (p.startsWith('os') && step !== 'prepare')
          status.switch_os =
            p === 'osBack'
              ? `openmower ${step}`
              : step === 'back'
                ? `os back rolled_back ${demoFlags().mowbiteDemoOsFails}`
                : `os ${step === 'download' || step === 'extract' ? 'pull' : step}`;
        return;
      }
      t -= secs;
    }
  }
  for (const p of demoRun.parts) demoDone[p] = Math.round(now);
  demoRun = null;
}

// an entry's words in english and german: name, what it is, its board and a warning if it has one
const one = ([name, text, board, warning]: string[]) => ({name, text, board, ...(warning && {warning})});
const words = (en: string[], de: string[]) => ({en: one(en), de: one(de)});
// the models of MowBite OS that fit the demo mower, as the updater has them from the release (GET ?models): one is
// chosen before the switch is offered. none fits with window.mowbiteDemoOsNoModels
const DEMO_MODELS: Record<string, {entry: Record<string, unknown>; svg: string}> = {
  nx60i: {
    entry: {
      texts: words(
        ['YardForce NX60i', 'The NX60i with the OpenMower board.', 'xCore on Ethernet: MowBite OS looks for it on the network and talks to it only once it answers.'],
        ['YardForce NX60i', 'Der NX60i mit der OpenMower-Platine.', 'xCore über Ethernet: MowBite OS sucht sie im Netz und spricht sie erst an, wenn sie sich meldet.'],
      ),
      image: {name: 'nx60i.svg', type: 'image/svg+xml'},
    },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="12" y="6" width="40" height="52" rx="14" fill="#5d7f34"/><rect x="20" y="14" width="24" height="20" rx="6" fill="#2b361f"/><circle cx="32" cy="45" r="6" fill="#dfe8cf"/></svg>',
  },
  'openmower-v2': {
    entry: {
      texts: words(
        [
          'OpenMower v2',
          'Another mower with the OpenMower v2 board.',
          'xCore on Ethernet: MowBite OS looks for it on the network and talks to it only once it answers.',
          'Only the xCore board is supported. On another board of OpenMower v2 MowBite OS may not drive the mower as it should.',
        ],
        [
          'OpenMower v2',
          'Ein anderer Mäher mit der Platine von OpenMower v2.',
          'xCore über Ethernet: MowBite OS sucht sie im Netz und spricht sie erst an, wenn sie sich meldet.',
          'Nur die xCore-Platine wird unterstützt. Auf einer anderen Platine von OpenMower v2 fährt MowBite OS den Mäher womöglich nicht, wie es soll.',
        ],
      ),
      image: {name: 'openmower-v2.svg', type: 'image/svg+xml'},
    },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="6" y="14" width="52" height="36" rx="4" fill="#1d5c3c"/><rect x="24" y="23" width="16" height="16" rx="2" fill="#202020"/><g fill="#d6b04a"><rect x="10" y="18" width="5" height="5"/><rect x="49" y="18" width="5" height="5"/><rect x="10" y="41" width="5" height="5"/><rect x="49" y="41" width="5" height="5"/></g></svg>',
  },
};
const demoModels = () => (demoFlags().mowbiteDemoOsNoModels ? [] : Object.keys(DEMO_MODELS));

// MowBite OS in OpenMower's place, offered with window.mowbiteDemoOsSwitch ('on': it runs already, since an hour); the
// way there doesn't run as it should with window.mowbiteDemoOsFails (a reason of the updater's rolled_back). with
// window.mowbiteDemoNoUpdater there's none, as on MowBite OS
let demoOs: {on: number | null; result: string | null; at: number} | null = null;
function demoOsSwitch(status: Record<string, string>, now: number, model: string | undefined) {
  const flag = demoFlags().mowbiteDemoOsSwitch;
  if (!flag) return;
  demoOs ??= flag === 'on' ? {on: now - 3600, result: `switched ${now - 3600} import`, at: now - 3600} : {on: null, result: null, at: 0};
  const t = demoDone.osThere ?? demoDone.osFails ?? demoDone.osBack;
  if (demoDone.osThere) demoOs = {on: t, result: `switched ${t} import`, at: t};
  if (demoDone.osFails) demoOs = {on: null, result: `rolled_back ${demoFlags().mowbiteDemoOsFails}`, at: t};
  if (demoDone.osBack) demoOs = {on: null, result: `back ${t} map`, at: t};
  for (const p of ['osThere', 'osFails', 'osBack']) delete demoDone[p];
  const fit = demoModels();
  status.os_models = fit.join(',') || '-';
  status.os_switch = demoOs.on ? `on ${demoOs.on}` : model && fit.includes(model) ? 'yes 230 keep import' : 'no model';
  if (demoOs.result) Object.assign(status, {os: demoOs.result, os_at: String(demoOs.at)});
}

// a calibration's values asked to be written (?calib, or back to the copy before): done 4 s later like the updater does
// it in the dock, the copy kept, what was written told
let calibAsk: {t: number; pairs: [string, number][] | 'back'} | null = null;
let calibCopy: {at: number; values: Record<string, number>} | null = null;
const calibStatus: Record<string, string> = {};
function demoCalib(status: Record<string, string>, now: number) {
  if (calibAsk && now - calibAsk.t >= 4) {
    if (calibAsk.pairs === 'back') {
      if (calibCopy) Object.assign(demoYaml, calibCopy.values);
      calibCopy = null;
      calibStatus.calib = `back ${now}`;
    } else {
      calibCopy = {at: now, values: {...demoYaml}};
      const wrote: string[] = [];
      for (const [path, v] of calibAsk.pairs) {
        const name = CALIB_LIST.find((c) => c[1] === path)![0];
        wrote.push(`${path} ${demoYaml[name]} ${v}`);
        demoYaml[name] = v;
      }
      calibStatus.calib_last = `${now} ${wrote.join(' ')}`;
      calibStatus.calib = `written ${now}`;
    }
    calibAsk = null;
  }
  Object.assign(status, calibStatus, {
    calib_paths: CALIB_LIST.map(([name, path, unit, lo, hi]) => `${name}:${path}:${unit}:${lo}:${hi}:${demoYaml[name]}`).join(' '),
    ...(calibCopy ? {calib_backup: String(calibCopy.at)} : {}),
  });
}

// OpenMower's mode in its mower_params.yaml (?mode), written 4 s after it's asked. Click tests set
// window.mowbiteDemoModeFile (what the file has, '' for an updater that doesn't say) and mowbiteDemoModeRefused (why
// it's turned down)
let modeAsk: {t: number; mode: string} | null = null;
let modeFile: string | null = null;
let modeSaid = '';
function demoMode(status: Record<string, string>, now: number) {
  modeFile ??= String(demoFlags().mowbiteDemoModeFile ?? DEMO_PARAMS[PARAM.automaticMode]);
  if (modeAsk && now - modeAsk.t >= 4) {
    const why = demoFlags().mowbiteDemoModeRefused;
    if (!why) modeFile = modeAsk.mode;
    modeSaid = why ? `refused ${now} ${why}` : `written ${now}`;
    modeAsk = null;
  }
  if (modeFile) status.mode_value = modeFile;
  if (modeSaid) status.mode = modeSaid;
}

function demoUpdate(): Record<string, unknown> {
  const c = Object.fromEntries(updateConf.trim().split('\n').map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]));
  const now = Math.round(Date.now() / 1000);
  const day = (d: number) => new Date(Date.now() - d * 86400_000).toISOString().slice(0, 10);
  const version = process.env.APP_VERSION ?? '0.0.0';
  const status: Record<string, string> = {
    alive: String(now),
    checked: String(now - 1800),
    mowbite_running: `${version} ${day(3)}`,
    mowbite_available: 'yes ghcr.io/mkaaaaaay/mowbite:latest',
    mowbite_stable: 'yes',
    mowbite: `updated ${now - 3 * 86400} ${version}`,
    mowbite_back: 'yes',
    openmower_running: `edge ${day(11)}`,
    openmower_env: 'edge',
    openmower_available: 'no ghcr.io/clemenselflein/open_mower_ros:edge',
    planner_running: `? ${day(1)}`,
    planner_source: 'github',
    planner_available: 'unknown main',
    updater_running: `7cce417 ${day(2)}`,
    updater_available: 'yes ghcr.io/mkaaaaaay/mowbite-updater:latest',
    disk_free: '2380',
    result: 'done',
  };
  // (a run that ends now: what came of it in the same answer)
  demoProgress(status, Date.now() / 1000);
  if (demoDone.mowbite) Object.assign(status, {mowbite: `updated ${demoDone.mowbite} ${version}`, mowbite_available: 'no ghcr.io/mkaaaaaay/mowbite:latest'});
  if (demoDone.back) status.mowbite = `back ${demoDone.back} ${version}`;
  if (demoDone.openmower) status.openmower = 'current';
  if (demoDone.updater) {
    const back = demoDone.updater + 6;
    if (now < back) status.updater = `restarting ${demoDone.updater}`;
    else Object.assign(status, {updater: `updated ${back} 70cb346`, updater_running: `70cb346 ${day(0)}`, updater_available: 'no ghcr.io/mkaaaaaay/mowbite-updater:latest'});
  }
  if (demoDone.planner)
    Object.assign(status, {planner: `updated ${demoDone.planner} 3f2a9c1`, planner_running: `3f2a9c1e5b7d ${day(0)}`, planner_available: 'no main'});
  if (now >= demoLook && now - demoLook < 8) status.looking = String(demoLook);
  else if (demoLook && now >= demoLook) status.checked = String(demoLook + 8);
  demoCalib(status, now);
  demoSoundStatus(status, now);
  demoMode(status, now);
  demoOsSwitch(status, now, c.os_model);
  return {
    conf: {...c, mowbite_auto: Number(c.mowbite_auto), openmower_auto: Number(c.openmower_auto), planner_auto: Number(c.planner_auto), count: Number(c.count)},
    parts: [
      {id: 'mowbite', name: 'MowBite', kind: 'image', container: 'mowbite', gate: 'mower'},
      {id: 'openmower', name: 'OpenMower', kind: 'openmower', container: 'open_mower_ros', gate: 'mower'},
      {id: 'planner', name: 'MowBite Planner', kind: 'build', container: 'mowbite_planner', gate: 'mower'},
    ],
    requested: false,
    status,
    room: {items: room, cache},
    log: [
      `${day(3)} 03:00:12 mowbite: kept the version before as ghcr.io/mkaaaaaay/mowbite:prev-1a2b3c4d`,
      `${day(3)} 03:00:13 mowbite: ghcr.io/mkaaaaaay/mowbite:latest -> ghcr.io/mkaaaaaay/mowbite:latest`,
      `${day(3)} 03:00:41 mowbite: updated to ${process.env.APP_VERSION ?? '0.0.0'}`,
      `${day(3)} 03:00:44 tidied up: images 23.4MB, build cache 0B, 2380 MB free`,
    ],
  };
}

export async function demoFetch(url: string, init?: RequestInit): Promise<Response> {
  const {pathname, searchParams: q} = new URL(url, 'http://demo.invalid');
  const post = init?.method === 'POST';
  const body = typeof init?.body === 'string' ? init.body : '';
  // a path that never answers (a click test's switch), until the one asking gives up
  if (pathname === demoFlags().mowbiteDemoHang) return new Promise((_, fail) => init?.signal?.addEventListener('abort', () => fail(init.signal!.reason)));
  // the same out of reach
  if (pathname === demoFlags().mowbiteDemoGone) throw new TypeError('Failed to fetch');
  switch (pathname) {
    case '/version.json':
    case '/cgi-bin/version':
      return json({version: process.env.APP_VERSION ?? '0.0.0', level: CONTAINER_LEVEL});
    case '/cgi-bin/schedule':
      // today's, on its way, was started by hand
      if (q.has('log')) return text(demoMows().map((m) => `${Math.round(m.start)} ${m.planned ? 'started' : 'started_by_hand'}`).join('\n'));
      if (q.has('run')) return text('');
      if (post) schedule = body;
      return text(schedule);
    case '/cgi-bin/notify':
      if (q.has('log')) return text(String(demoFlags().mowbiteDemoNotifyLog ?? ''));
      if (q.has('test')) return text('no topic');
      if (q.has('snooze')) {
        notifySnooze = Math.floor(Date.now() / 1000) + Number(q.get('snooze'));
        return text('ok');
      }
      if (q.has('push-add')) {
        notify = `${notify}push ${body}\n`;
        return text('ok');
      }
      if (post) notify = savedNotify(body);
      return text(notify + (notifySnooze > Date.now() / 1000 ? `snooze ${notifySnooze}\n` : ''));
    case '/cgi-bin/params':
      if (post) params = body;
      return text(params);
    case '/cgi-bin/settings':
      if (post) {
        settings = JSON.parse(body || '{}');
        settingsVersion++;
      }
      return json(settings, {'X-Settings-Version': String(settingsVersion)});
    case '/cgi-bin/backups': {
      const list = backupList();
      const id = q.get('id');
      if (post && q.get('action') === 'delete') {
        backups = list.filter((b) => b.id !== id);
        return text('');
      }
      if (post) {
        const map: MowerMap = JSON.parse(body);
        list.unshift({
          id: `demo-${Date.now()}`,
          t: Date.now() / 1000,
          name: q.get('name') ?? '',
          areas: Number(q.get('areas')) || map.areas.length,
          auto: q.get('auto') === '1',
          size: body.length,
          map,
        });
        return text('');
      }
      if (id) {
        const b = list.find((x) => x.id === id);
        return b ? json(b.map) : missing();
      }
      return json(list.map((b) => ({id: b.id, t: b.t, name: b.name, areas: b.areas, auto: b.auto, size: b.size})));
    }
    case '/cgi-bin/update':
      if (post && q.has('conf')) {
        // the lines sent replace the ones there were, the rest stays. a model only of those that fit, none takes it away
        const key = (l: string) => l.slice(0, l.indexOf(' '));
        const sent = new Map(body.trim().split('\n').map((l) => [key(l), l]));
        const model = sent.get('os_model')?.split(' ')[1];
        if (model && model !== 'none' && !demoModels().includes(model)) sent.delete('os_model');
        const kept = updateConf.trim().split('\n').filter((l) => !sent.has(key(l)));
        updateConf = [...kept, ...sent.values()].filter((l) => l !== 'os_model none').join('\n') + '\n';
        return text('ok');
      }
      // lines "<path> <value>" from the list and within its bounds, like the updater checks them
      if (post && q.has('calib')) {
        if (q.get('calib') === 'back') {
          if (!calibCopy) return text('bad');
          calibAsk = {t: Math.round(Date.now() / 1000), pairs: 'back'};
          return text('ok');
        }
        const pairs = body
          .trim()
          .split('\n')
          .map((l) => l.split(' '))
          .map(([path, v]) => [path, Number(v)] as [string, number]);
        const fits = ([path, v]: [string, number]) => CALIB_LIST.some((c) => c[1] === path && v >= c[3] && v <= c[4]);
        if (!pairs.length || !pairs.every(fits)) return text('bad');
        calibAsk = {t: Math.round(Date.now() / 1000), pairs};
        return text('ok');
      }
      if (post && q.has('sound')) return text(demoSoundAsk(body) ? 'ok' : 'bad');
      if (post && q.has('mode')) {
        const mode = body.match(/^automatic_mode ([012])$/)?.[1];
        if (!mode) return text('bad');
        modeAsk = {t: Math.round(Date.now() / 1000), mode};
        return text('ok');
      }
      if (post && q.get('free')) {
        const what = q.get('free')!;
        take(`free:${what.split(':')[0]}`, () => {
          if (what === 'cache') cache = 0;
          else room = what === 'all' ? [] : room.filter((i) => `img:${i.id}` !== what);
        });
        return text('ok');
      }
      if (post && q.has('room')) take('room');
      if (post && q.has('check')) {
        take('check');
        demoLook = Math.round(Date.now() / 1000) + TAKE;
      }
      // an update or going back: played through in a few seconds after it took it, all of them with the updater itself
      // last
      if (post && (q.has('now') || q.has('back') || q.has('self')) && !demoRun) {
        const one = q.get('now');
        take(q.has('back') ? 'back:mowbite' : q.has('self') ? 'self' : one ? `now:${one}` : 'now:all');
        demoRun = {
          t: Date.now() / 1000 + TAKE,
          parts: q.has('back') ? ['back'] : q.has('self') ? ['updater'] : one && one in DEMO_STEPS ? [one] : ['openmower', 'planner', 'mowbite', 'updater'],
        };
      }
      // a switch, only the one offered
      if (post && q.get('switch')) {
        const to = q.get('switch');
        const on = demoOs?.on;
        const model = /^os_model (\S+)$/m.exec(updateConf)?.[1] ?? '';
        if (!demoFlags().mowbiteDemoOsSwitch || demoRun || (to === 'os' ? on || !demoModels().includes(model) : to !== 'openmower' || !on)) return text('bad');
        take(`switch:${to}`);
        demoRun = {t: Date.now() / 1000 + TAKE, parts: [to === 'openmower' ? 'osBack' : demoFlags().mowbiteDemoOsFails ? 'osFails' : 'osThere']};
      }
      if (post) return text('ok');
      // the models that fit and a model's picture
      if (q.get('models') === '') return json({release: 'os-0123456789ab', models: Object.fromEntries(demoModels().map((k) => [k, DEMO_MODELS[k].entry]))});
      if (q.get('models')) {
        const m = demoModels().includes(q.get('models')!) ? DEMO_MODELS[q.get('models')!] : null;
        return m ? new Response(m.svg, {headers: {'content-type': 'image/svg+xml'}}) : text('bad');
      }
      return json(demoFlags().mowbiteDemoNoUpdater ? {} : demoUpdate());
    case '/cgi-bin/sensors':
      return text(sensorHistory());
    case '/cgi-bin/battery':
      return text(batteryHistory());
    case '/cgi-bin/system':
      return text(SYSTEM);
    case '/cgi-bin/stats': {
      const {blade} = demoStats();
      const part = q.get('done') ?? q.get('due');
      if (post && part && parts) {
        parts = parts.map((p) => {
          const f = p.split(' ');
          if (f[0] !== part) return p;
          if (q.has('done')) return `${f[0]} ${f[1]} ${blade.toFixed(1)} ${Math.round(Date.now() / 1000)}`;
          return `${f[0]} ${Math.round(Number(q.get('h')))} ${f[2]} ${f[3]}`;
        });
      }
      return text(demoStats().text);
    }
    case '/cgi-bin/gpslog': {
      if (q.has('oldest')) return text(String(oldestKept()));
      if (q.has('from')) return text(gpsHistory(Number(q.get('from')), Number(q.get('to'))));
      // no plans or snapshots kept
      return q.has('plans') ? text('') : missing();
    }
    case '/cgi-bin/roslog': {
      if (q.has('oldest')) return text(String(oldestKept()));
      const t = Number(q.get('t'));
      return text(rosHistory(t - Number(q.get('before') ?? 120), t + Number(q.get('after') ?? 60)));
    }
    case '/cgi-bin/plannerlog':
      return text(plannerHistory(Number(q.get('from')), Number(q.get('to'))));
    default:
      return missing();
  }
}
// a click test asks like another phone
if (typeof window !== 'undefined') (window as {mowbiteDemoFetch?: typeof demoFetch}).mowbiteDemoFetch = demoFetch;
