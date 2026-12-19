import type {Cellular, CellOp, CellSwitch, EsimProfile} from '../cellular';
import type {HostOs, OsState, SshState, WifiChange, WifiNetwork} from '../hostOs';
import {DEMO_ADDRESS, HOTSPOT_ACCESS, hotspotProblems, type Hotspot, type HotspotChange, type HotspotLimits} from '../hotspotRules';
import {RPC, SETUP_WIFI_MINUTES, SSH_PASSWORD, TOPIC, TRON_PLATFORM} from '../openmower';
import {demoFlags} from './flags';

// MowBite OS's host for the click tests, on with window.mowbiteDemoHost; window.mowbiteDemoHostOs starts it off,
// window.mowbiteDemoTrial starts it on trial ('failed': its first start failed, nothing installed). The WLAN "Shed" fails, any other connects. As a Tron
// (window.mowbiteDemoPlatform) it restarts into its USB mode and is gone, window.mowbiteDemoUsbFails keeps it there, and
// it runs the maker's kernel without the AI chip.
// SSH starts off without a password; window.mowbiteDemoSshNoPassword has root without one whatever the status says.
// window.mowbiteDemoHardwareOff: the drivers off as after an installation, until the setup's step hardware.
// window.mowbiteDemoCellular: a modem with an eSIM in use and the maker's profile ('fault': the modem has one); a code with
// FAIL in it fails to download.
// window.mowbiteDemoHotspot: 'unsupported' (no hotspot in the status, its methods answer UNSUPPORTED), 'held' (on, held for HOT once it is turned on), 'mowing' (the
// settings are turned down with NOT_YET), 'inside' (the page reaches the mower over the mower's own Wi-Fi); the login's state isn't known here, so LOGIN_OPEN is never answered

const START_MS = 300;
const WIFI_MS = 400;
const JOB_MS = 400;
const NETWORKS: WifiNetwork[] = [
  {ssid: 'Garden', signal: 72, secure: true, in_use: true},
  {ssid: 'Shed', signal: 48, secure: true, in_use: false},
  {ssid: 'Guests', signal: 31, secure: false, in_use: false},
];
const HOTSPOT_LIMITS: HotspotLimits = {
  ssid_max: 32,
  password_min: 12,
  password_max: 63,
  password_made: 16,
  limit_day_mb: [10, 10_000],
  limit_month_mb: [10, 100_000],
  max_devices: [8, 8],
  modes: ['off', 'extender'],
};
// what the demo makes up where the mower would: as long as password_made
const hotspotMade = () => 'demo-hotspot-net'.slice(0, HOTSPOT_LIMITS.password_made);
const HOTSPOT_KEYS = ['mode', 'ssid', 'password', 'access', 'limit_day_mb', 'limit_month_mb', 'max_devices'];
const OFF: Partial<Record<OsState, Partial<HostOs>>> = {
  stopped: {},
  down: {reason: 'CRASH_LOOP', restarts: 5},
  halted: {reason: 'DATA_DIR_LOCKED'},
};

// a refusal with the host's code, event and reason
const refuse = (reason: string, message: string) => Object.assign(new Error(message), {code: -32600, data: {event: 'UPDATE_REFUSED', reason, message}});
const invalid = (field: string, message: string) => Object.assign(new Error(message), {code: -32602, data: {field, reason: 'INVALID'}});

// mower: what the host reads from MowBite OS's files. others: the host's methods kept elsewhere (the updater's)
type Note = (e: {type: string} & Record<string, unknown>) => void;

// note: an event into the day's log, as the activity reads it
export function demoHost(deliver: (topic: string, text: string) => void, mower: () => {idle: boolean; emergency: boolean}, others: string[], note?: Note) {
  const now = () => Math.floor(Date.now() / 1000);
  const wanted = demoFlags().mowbiteDemoHostOs as OsState | undefined;
  const off = wanted && OFF[wanted];
  let os: HostOs = {
    state: off ? wanted : 'running',
    reason: null,
    since: now() - 3600,
    restarts: 0,
    last_crash: off?.restarts ? now() - 3600 : null,
    revision: '3f9c2a17d0e4b865',
    ...off,
  };
  let trial = !!demoFlags().mowbiteDemoTrial;
  if (demoFlags().mowbiteDemoTrial === 'failed') os = {...os, state: 'stopped', revision: null};
  // mowbiteDemoSetupWifi: its setup WLAN open, closed once a WLAN connects
  let setupWifi = demoFlags().mowbiteDemoSetupWifi ? {until: now() + SETUP_WIFI_MINUTES * 60} : null;
  const change = (state: WifiChange['state'], ssid: string, reason: string | null = null, message: string | null = null): WifiChange => ({
    state,
    ssid,
    reason,
    message,
    t: now(),
  });
  let wifi: WifiChange | null = null;
  // false once it restarted into its USB mode: only its last will is left
  let online = true;
  let networks = NETWORKS;
  let ssh: SshState = {enabled: false, password: false};
  // MOWBITE_HARDWARE: the drivers of the platform run
  let hardware = !demoFlags().mowbiteDemoHardwareOff;
  // a MowBite OS that runs has to idle without an emergency stop, in the words of what asks for it
  // busy: the refusal while the mower works
  const atRest = (emergency: string, busy: [string, string] = ['BUSY', 'MowBite OS is not idle']) => {
    if (os.state !== 'running') return;
    const m = mower();
    if (m.emergency) throw refuse('EMERGENCY', emergency);
    if (!m.idle) throw refuse(...busy);
  };
  // the hotspot starts off, without a name and a password until it is first turned on; with a modem it has the mobile mode too
  const hotspotFlag = demoFlags().mowbiteDemoHotspot;
  const hotspotLimits: HotspotLimits = {...HOTSPOT_LIMITS, ...(demoFlags().mowbiteDemoCellular ? {modes: [...HOTSPOT_LIMITS.modes!, 'extender_cellular' as const]} : {})};
  let hotspot: Hotspot = {
    state: 'off',
    reason: null,
    devices: 0,
    used_day_mb: 0,
    used_month_mb: 0,
    mode: 'off',
    ssid: null,
    access: 'app',
    while_mowing: hotspotFlag === 'mowing',
    address: hotspotFlag === 'inside' ? DEMO_ADDRESS : '10.88.7.1',
    limit_day_mb: 200,
    limit_month_mb: 1000,
    max_devices: 8,
    password: null,
    limits: hotspotLimits,
  };
  const hotspotGet = () => {
    if (hotspotFlag === 'unsupported') throw refuse('UNSUPPORTED', 'this mower has no hotspot');
    return hotspot;
  };
  // the methods that are in the box and not in the method lists
  const boxMethods: Record<string, (params: unknown) => unknown> = {
    [RPC.hostHotspotGet]: hotspotGet,
    [RPC.hostHotspotSet]: (params) => {
      hotspotGet();
      const change = (params ?? {}) as Record<string, unknown>;
      const unknown = Object.keys(change).find((k) => !HOTSPOT_KEYS.includes(k));
      if (unknown) throw invalid(unknown, `${unknown} is not a setting`);
      if (change.mode !== undefined && !hotspotLimits.modes!.includes(change.mode as never)) throw invalid('mode', 'mode is not one the mower offers');
      if (change.access !== undefined && !HOTSPOT_ACCESS.includes(change.access as never)) throw invalid('access', 'access has to be app or internet');
      for (const k of ['ssid', 'password']) if (change[k] !== undefined && typeof change[k] !== 'string') throw invalid(k, `${k} has to be a string`);
      for (const k of ['limit_day_mb', 'limit_month_mb', 'max_devices']) if (change[k] !== undefined && typeof change[k] !== 'number') throw invalid(k, `${k} has to be a number`);
      const problem = Object.keys(hotspotProblems(change as HotspotChange, hotspotLimits))[0];
      if (problem) throw invalid(problem, `${problem} is out of range`);
      if (hotspot.while_mowing) throw refuse('NOT_YET', 'the hotspot is not set while the mower mows');
      const {password, ...rest} = change as HotspotChange;
      const mode = rest.mode ?? hotspot.mode;
      // the first turning on makes up a name and a password
      const on = mode !== 'off';
      const held = hotspotFlag === 'held';
      const first = on && hotspot.ssid === null;
      const made = password === '' || (password === undefined && first);
      hotspot = {
        ...hotspot,
        ...rest,
        ssid: rest.ssid ?? hotspot.ssid ?? (first ? 'MowBite-DEMO' : null),
        password: made ? hotspotMade() : (password ?? hotspot.password),
        state: !on ? 'off' : held ? 'held' : 'on',
        reason: on && held ? 'HOT' : null,
        // two devices and some use while it is on
        devices: on && !held ? 2 : 0,
        used_day_mb: mode === 'extender_cellular' ? 120 : 0,
        used_month_mb: mode === 'extender_cellular' ? 640 : 0,
      };
      said();
      return hotspot;
    },
  };
  const methods: Record<string, (params: unknown) => unknown> = {
    [RPC.hostConfirmStart]: () => {
      trial = false;
      said();
      return {trial: false};
    },
    [RPC.hostWifiScan]: () => ({networks}),
    [RPC.hostWifiSet]: (params) => {
      const {ssid, password} = (params ?? {}) as {ssid?: string; password?: string};
      if (!ssid) throw invalid('ssid', 'ssid has to be a name of 1 to 32 bytes');
      if (wifi?.state === 'trying') throw refuse('BUSY', 'a change of the WLAN runs');
      wifi = change('trying', ssid);
      said();
      setTimeout(() => {
        const fails = ssid === 'Shed' || (networks.find((n) => n.ssid === ssid)?.secure && !password);
        wifi = fails ? change('failed', ssid, 'WIFI_FAILED', `no connection to ${ssid}`) : change('connected', ssid);
        if (!fails) {
          networks = networks.map((n) => ({...n, in_use: n.ssid === ssid}));
          setupWifi = null;
        }
        said();
      }, WIFI_MS);
      return wifi;
    },
    [RPC.hostSsh]: (params) => {
      const {enabled, password} = (params ?? {}) as {enabled?: unknown; password?: unknown};
      if (typeof enabled !== 'boolean') throw invalid('enabled', 'enabled has to be true or false');
      const length = typeof password === 'string' ? [...password].length : 0;
      if (password !== undefined && (!enabled || length < SSH_PASSWORD.min || length > SSH_PASSWORD.max || /\p{Cc}/u.test(String(password))))
        throw invalid('password', `password has to have ${SSH_PASSWORD.min} to ${SSH_PASSWORD.max} characters and comes only with enabled true`);
      const has = password !== undefined || (ssh.password && !demoFlags().mowbiteDemoSshNoPassword);
      if (enabled && !has) throw refuse('NO_PASSWORD', 'root has no password');
      ssh = {enabled, password: has || ssh.password};
      said();
      return ssh;
    },
    [RPC.hostRestartOs]: () => {
      atRest('MowBite OS holds an emergency stop');
      if (os.state !== 'running' && !OFF[os.state]) throw refuse('BUSY', `MowBite OS is ${os.state}`);
      os = {...os, state: 'starting', reason: null, restarts: 0, since: now()};
      said();
      setTimeout(() => {
        os = {...os, state: 'running', since: now()};
        said();
      }, START_MS);
      return os;
    },
    [RPC.hostUsbMode]: () => {
      if (demoFlags().mowbiteDemoPlatform !== TRON_PLATFORM) throw refuse('UNSUPPORTED', 'only a Tron has the USB mode');
      atRest('an emergency stands: release it first');
      if (!demoFlags().mowbiteDemoUsbFails)
        setTimeout(() => {
          online = false;
          said();
        }, START_MS);
      return {rebooting: true};
    },
  };
  const tron = demoFlags().mowbiteDemoPlatform === TRON_PLATFORM;
  const kernel = tron
    ? {
        kernel: {release: '5.10.160', kind: 'vendor'},
        kernel_checks: {cameras: 'ok', mcu: 'ok', npu: 'missing', watchdog: 'ok', wlan: 'ok'},
        features_off: {watchdog_reboot: 'KERNEL_VENDOR', cellular_vpn: 'KERNEL_VENDOR'},
      }
    : {kernel: null, kernel_checks: {}, features_off: {}};
  const status = () =>
    !online
      ? JSON.stringify({schema: 1, online: false})
      : JSON.stringify({schema: 1, online: true, t: now(), methods: [...others, ...Object.keys(methods)], os: {...os, stalled: null}, trial, wifi, setup_wifi: setupWifi, ssh, hardware, hotspot: hotspotFlag === 'unsupported' ? null : hotspotStatus(), ...kernel});
  const hotspotStatus = () => {
    const status: Partial<Hotspot> = {...hotspot};
    delete status.password;
    delete status.limits;
    return status;
  };
  const said = () => deliver(TOPIC.hostStatus, status());
  if (demoFlags().mowbiteDemoCellular) Object.assign(methods, demoModem(deliver, atRest, note));
  // as the host: params are an object or left out
  for (const list of [methods, boxMethods])
    for (const [name, call] of Object.entries(list))
      list[name] = (params) => {
        if (params != null && (typeof params !== 'object' || Array.isArray(params))) throw invalid('params', 'params has to be an object');
        return call(params);
      };
  return {
    methods,
    boxMethods,
    // what it keeps on its topic, null for another one
    retained: (topic: string): [string, string][] | null => (topic === TOPIC.hostStatus ? [[topic, status()]] : null),
    // whether the drivers run, and switching them as host.hardware does for the setup program (the app doesn't call it)
    hardware: () => hardware,
    switchHardware: (on: boolean) => {
      hardware = on;
      said();
    },
  };
}

// the modem and its eSIM profiles; each job runs for a moment and tells its end with a CELLULAR event
function demoModem(deliver: (topic: string, text: string) => void, atRest: (emergency: string, busy?: [string, string]) => void, note?: Note): Record<string, (params: unknown) => unknown> {
  const month = new Date().toISOString().slice(0, 7);
  let cell: Cellular = {
    mode: 'no_wifi',
    state: 'registered',
    message: null,
    operator: 'Demo Mobile',
    tech: 'LTE',
    signal: {rssi: -71, rsrp: -97, rsrq: -11},
    route: false,
    updates_cellular: false,
    live_cellular: false,
    roaming: false,
    ntrip: 'auto',
    ntrip_via: 'wifi',
    usage: {month, rx: 3_400_000, tx: 1_100_000, limit_mb: 500, over: false},
    apn: null,
    esim_ready: true,
    profile: {name: 'Demo Mobile', iccid_tail: '4821'},
    job: null,
  };
  if (demoFlags().mowbiteDemoCellular === 'fault') cell = {...cell, state: 'fault', message: "the modem doesn't answer", signal: null};
  let profiles: EsimProfile[] = [
    {iccid: '89490200001234564821', name: 'Demo Mobile', provider: 'Demo Mobile', class: 'operational', enabled: true, deletable: false},
    {iccid: '89882390000000000017', name: null, provider: 'Maker', class: 'provisioning', enabled: false, deletable: false},
  ];
  let n = 0;
  const event = (e: object) => deliver(TOPIC.events, JSON.stringify({id: `cell${++n}`, t: Math.floor(Date.now() / 1000), ...e}));
  const tell = () => event({type: 'CELLULAR', severity: 'info', cellular: cell});
  // CELLULAR_LIMIT at 80 and 100 % of a new limit
  const limitReached = (limit: number) => {
    const used = (cell.usage!.rx + cell.usage!.tx) / 1e6;
    const percent = used >= limit ? 100 : used >= limit * 0.8 ? 80 : 0;
    const e = {type: 'CELLULAR_LIMIT', percent, month, used_mb: Math.round(used), limit_mb: limit, severity: percent === 100 ? 'warning' : 'info', resume: 'auto'};
    if (percent) (note ?? event)(e);
  };
  // run: null, or the message of a failure for the reason given
  const job = (op: CellOp, run: () => string | null, reason = 'FAILED') => {
    if (cell.job?.state === 'running') throw refuse('BUSY', 'a job of the modem runs');
    cell = {...cell, job: {op, state: 'running', message: null, reason: null}};
    tell();
    setTimeout(() => {
      const failed = run();
      const inUse = profiles.find((p) => p.enabled);
      profiles = profiles.map((p) => ({...p, deletable: !p.enabled && p.class === 'operational'}));
      cell = {
        ...cell,
        esim_ready: inUse?.class === 'operational',
        profile: inUse ? {name: inUse.name, iccid_tail: inUse.iccid.slice(-4)} : null,
        job: {op, state: failed ? 'failed' : 'done', message: failed, reason: failed ? reason : null},
      };
      tell();
    }, JOB_MS);
    return {accepted: true};
  };
  const profile = (params: unknown) => {
    const p = profiles.find((x) => x.iccid === (params as {iccid?: string})?.iccid);
    if (!p) throw refuse('NOT_FOUND', 'no such profile');
    return p;
  };
  const rest = () => atRest('an emergency stands: release it first', ['NOT_AT_REST', 'the mower is not at rest']);
  return {
    [RPC.hostCellularGet]: () => cell,
    [RPC.hostCellularSet]: (params) => {
      const {mode, ntrip, limit_mb, apn, ...switches} = (params ?? {}) as Partial<
        Record<CellSwitch, boolean> & {mode: Cellular['mode']; ntrip: Cellular['ntrip']; limit_mb: number | null; apn: string}
      >;
      cell = {...cell, ...switches};
      if (mode) cell = {...cell, mode, state: mode === 'off' ? 'off' : 'registered', route: false};
      if (ntrip) cell = {...cell, ntrip};
      if (limit_mb !== undefined) cell = {...cell, usage: {...cell.usage!, limit_mb, over: limit_mb !== null && limit_mb * 1e6 <= cell.usage!.rx + cell.usage!.tx}};
      if (limit_mb) limitReached(limit_mb);
      if (apn !== undefined) cell = {...cell, apn: apn || null};
      tell();
      return cell;
    },
    [RPC.hostCellularRestart]: () => (rest(), job('restart', () => null)),
    [RPC.hostEsimList]: (params) => ((params as {refresh?: boolean})?.refresh && job('list', () => null), {eid: '89049032000001000000123456789012', profiles}),
    [RPC.hostEsimAdd]: (params) => {
      const code = String((params as {code?: unknown})?.code ?? '');
      const server = /^LPA:1\$([^$]+)\$[^$\s]/.exec(code)?.[1];
      if (!server) throw invalid('code', 'code has to be LPA:1$<server>$<matching id>');
      return job(
        'add',
        () => {
          if (code.includes('FAIL')) return 'the server turned the code down';
          profiles = [...profiles, {iccid: `8949${String(Date.now()).slice(-14)}00`, name: null, provider: server, class: 'operational', enabled: false, deletable: true}];
          return null;
        },
        'ESIM_FAILED',
      );
    },
    [RPC.hostEsimEnable]: (params) => {
      rest();
      const p = profile(params);
      return job('enable', () => ((profiles = profiles.map((x) => ({...x, enabled: x.iccid === p.iccid}))), null));
    },
    [RPC.hostEsimDisable]: (params) => {
      rest();
      const p = profile(params);
      return job('disable', () => ((profiles = profiles.map((x) => (x.iccid === p.iccid ? {...x, enabled: false} : x))), null));
    },
    [RPC.hostEsimDelete]: (params) => {
      rest();
      const p = profile(params);
      if (!p.deletable) throw refuse('PROTECTED', 'the profile of the maker cannot be deleted');
      return job('delete', () => ((profiles = profiles.filter((x) => x.iccid !== p.iccid)), null));
    },
    [RPC.hostEsimRename]: (params) => {
      const p = profile(params);
      const name = String((params as {name?: unknown}).name ?? '');
      return job('rename', () => ((profiles = profiles.map((x) => (x.iccid === p.iccid ? {...x, name: name || null} : x))), null));
    },
  };
}
