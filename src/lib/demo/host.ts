import type {Cellular, CellOp, CellSwitch, EsimProfile} from '../cellular';
import type {HostOs, OsState, SshState, WifiChange, WifiNetwork} from '../hostOs';
import type {HotspotStatus} from '../hotspotRules';
import {AWAY_PORT} from '../away';
import {canRenew, type RemoteAccess} from '../remoteRules';
import {RPC, SETUP_WIFI_MINUTES, SSH_PASSWORD, TOPIC} from '../openmower';
import {demoFlags, demoTron} from './flags';

// MowBite OS's host for the click tests, on with window.mowbiteDemoHost; window.mowbiteDemoHostOs starts it off,
// window.mowbiteDemoTrial starts it on trial ('failed': its first start failed, nothing installed). The WLAN "Shed" fails, any other connects. As a Tron
// (window.mowbiteDemoPlatform) it restarts into its USB mode and is gone, window.mowbiteDemoUsbFails keeps it there, and
// it runs the maker's kernel without the AI chip. There it restarts as a whole too: gone for a moment, or by
// window.mowbiteDemoReboot 'gone' (until that is taken back), 'off' (MowBite OS stays off after it), 'fails', 'same'
// (nothing happens) or a refusal's fields ({reason: 'BUSY', state: 'BASE_TRIAL'}).
// window.mowbiteDemoPowerOff: it switches off from the app too, out of its dock first. 'old': not out of the dock, 'waits' on its way out, 'fails', a
// refusal's fields, or 'on' once it's off: its button pressed
// SSH starts off without a password; window.mowbiteDemoSshNoPassword has root without one whatever the status says.
// window.mowbiteDemoHardwareOff: the drivers off as after an installation, until the setup's step hardware.
// window.mowbiteDemoCellular: a modem with an eSIM in use and the maker's profile ('fault': the modem has one, 'unread':
// host.cellular_get fails, 'fresh': online with the profiles not read yet, 'unused': no profile in use, 'maker': the
// maker's in use, both searching for a network, 'kernel': off, the kernel without the protection); a code with FAIL in it
// fails to download.
// window.mowbiteDemoHotspot: 'unsupported' (no extender in the status, its methods answer UNSUPPORTED), 'held' (on, held for
// HOT once it is turned on), 'mowing' (on, held for MOWING); the login's state isn't known here, so LOGIN_OPEN is never answered
// window.mowbiteDemoRemote: the way from away, off, or what it starts with (parts of RemoteAccess), no page to sign in comes with
// window.mowbiteDemoRemoteFails. The owner's part on that page is window.mowbiteDemo.remote({state: 'on'})

const START_MS = 300;
const WIFI_MS = 400;
// what a mower goes without under the kernel of the maker
export const MAKERS_OFF = Object.fromEntries(['cellular', 'cellular_vpn', 'remote', 'repeater', 'watchdog_reboot'].map((k) => [k, 'KERNEL_VENDOR']));
export const REBOOT_TIMES = {expected_s: 60, guide_after_s: 180, battery_after_s: 1080};
const GONE_MS = 1000;
const JOB_MS = 400;
const NETWORKS: WifiNetwork[] = [
  {ssid: 'Garden', signal: 72, secure: true, in_use: true},
  {ssid: 'Shed', signal: 48, secure: true, in_use: false},
  {ssid: 'Guests', signal: 31, secure: false, in_use: false},
];
const OFF: Partial<Record<OsState, Partial<HostOs>>> = {
  stopped: {},
  down: {reason: 'CRASH_LOOP', restarts: 5},
  halted: {reason: 'DATA_DIR_LOCKED'},
};

// a refusal with the host's code, event and reason
export const refuse = (reason: string, message: string, more: object = {}) =>
  Object.assign(new Error(message), {code: reason === 'INVALID' ? -32602 : -32600, data: {event: 'UPDATE_REFUSED', reason, message, ...more}});
const invalid = (field: string, message: string) => Object.assign(new Error(message), {code: -32602, data: {field, reason: 'INVALID'}});

type Methods = Record<string, (params: unknown) => unknown>;
// mower: what the host reads from MowBite OS's files. updater: the host's methods kept with the updates
type Note = (e: {type: string} & Record<string, unknown>) => void;

// note: an event into the day's log, as the activity reads it
// leave: drives the mower a short way out of its dock, mower tells how far that is
export function demoHost(
  deliver: (topic: string, text: string) => void,
  mower: () => {idle: boolean; emergency: boolean; charging?: boolean; leave?: 'leaving' | 'left' | null},
  updater: Methods,
  note?: Note,
  leave?: () => void,
) {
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
  let boot = 1;
  let rebootFailed: {t: number; error: string} | null = null;
  let poweringOff: {step: 'leaving' | 'off'; since: number} | null = null;
  let powerOffFailed: {t: number; error: string; reason: string | null} | null = null;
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
  // the extender starts off
  const hotspotFlag = demoFlags().mowbiteDemoHotspot;
  let hotspot: HotspotStatus = {mode: 'off', state: 'off', reason: null, devices: 0};
  const hotspotGet = () => {
    if (hotspotFlag === 'unsupported') throw refuse('UNSUPPORTED', 'this mower has no repeater');
    return hotspot;
  };
  // the methods that are in the box and not in the method lists
  const boxMethods: Methods = {
    [RPC.hostHotspotGet]: hotspotGet,
    [RPC.hostHotspotSet]: (params) => {
      hotspotGet();
      const change = (params ?? {}) as Record<string, unknown>;
      const unknown = Object.keys(change).find((k) => k !== 'mode');
      if (unknown) throw invalid(unknown, `host.hotspot_set takes mode, not ${unknown}`);
      if (change.mode !== 'off' && change.mode !== 'repeater') throw invalid('mode', 'mode is one of off, repeater');
      const on = change.mode === 'repeater';
      const held = on && (hotspotFlag === 'held' ? 'HOT' : hotspotFlag === 'mowing' ? 'MOWING' : null);
      // two devices while it is on
      hotspot = {mode: change.mode, state: !on ? 'off' : held ? 'held' : 'on', reason: held || null, devices: on && !held ? 2 : 0};
      said();
      return hotspot;
    },
  };
  const methods: Methods = {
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
      if (!demoTron()) throw refuse('UNSUPPORTED', 'only a Tron has the USB mode');
      atRest('an emergency stands: release it first');
      if (!demoFlags().mowbiteDemoUsbFails)
        setTimeout(() => {
          online = false;
          said();
        }, START_MS);
      return {rebooting: true};
    },
  };
  const tron = demoTron();
  const reboot = () => demoFlags().mowbiteDemoReboot;
  const comeBack = () => {
    if (reboot() === 'gone') return void setTimeout(comeBack, GONE_MS);
    boot++;
    online = true;
    os = {...os, state: reboot() === 'off' ? 'stopped' : 'running', reason: null, restarts: 0, since: now()};
    said();
  };
  // a flag with a refusal's fields turns the call down
  const turnedDown = (flag: unknown) => {
    if (!flag || typeof flag !== 'object') return;
    const {reason, ...more} = flag as {reason: string};
    throw refuse(reason, 'turned down', more);
  };
  if (tron)
    methods[RPC.hostReboot] = () => {
      turnedDown(reboot());
      atRest('an emergency stands: release it first');
      const {phase} = (updater[RPC.updateStatus]?.({}) ?? {phase: 'idle'}) as {phase: string};
      if (phase === 'switching' || phase === 'checking') throw refuse('HOLD', 'an update runs');
      if (phase !== 'idle') updater[RPC.updateAbort]({});
      rebootFailed = null;
      setTimeout(() => {
        if (reboot() === 'same') return;
        if (reboot() === 'fails') rebootFailed = {t: now(), error: 'exit code 1'};
        else {
          online = false;
          setTimeout(comeBack, GONE_MS);
        }
        said();
      }, START_MS);
      said();
      return {rebooting: true};
    };
  const powerOff = () => demoFlags().mowbiteDemoPowerOff;
  const staysOn = (reason: string | null, error: string) => {
    poweringOff = null;
    powerOffFailed = {t: now(), error, reason};
    said();
  };
  const goesOff = () => {
    poweringOff = {step: 'off', since: now()};
    said();
    setTimeout(() => {
      if (powerOff() === 'fails') return staysOn(null, 'exit code 1');
      online = false;
      said();
      const pressed = setInterval(() => {
        if (powerOff() !== 'on') return;
        clearInterval(pressed);
        poweringOff = null;
        comeBack();
      }, 200);
    }, START_MS);
  };
  if (tron && powerOff())
    methods[RPC.hostPowerOff] = (params) => {
      turnedDown(powerOff());
      if (os.state !== 'running') throw refuse('NOT_RUNNING', 'MowBite OS does not run');
      atRest('an emergency stands: release it first');
      const out = !!mower().charging;
      if (out && (params as {leave_station?: boolean} | undefined)?.leave_station !== true) throw refuse('ON_DOCK', 'the mower is on its charging contacts');
      powerOffFailed = null;
      if (!out) {
        goesOff();
        return {powering_off: true, leaving: false};
      }
      leave!();
      poweringOff = {step: 'leaving', since: now()};
      said();
      const watch = setInterval(() => {
        const {emergency, leave: way} = mower();
        if (way === 'leaving' && !emergency) return;
        clearInterval(watch);
        if (emergency) staysOn('EMERGENCY', 'an emergency stands');
        else if (way === 'left') goesOff();
        else staysOn('STOPPED', 'Aborted by the app');
      }, 100);
      return {powering_off: true, leaving: true};
    };
  const kernel = tron
    ? {
        kernel: {release: '5.10.160', kind: 'vendor'},
        kernel_checks: {cameras: 'ok', mcu: 'ok', npu: 'missing', watchdog: 'ok', wlan: 'ok'},
        features_off: MAKERS_OFF,
      }
    : {kernel: null, kernel_checks: {}, features_off: {}};
  const status = () =>
    !online
      ? JSON.stringify({schema: 1, online: false})
      : JSON.stringify({schema: 1, online: true, t: now(), ...(tron && {boot_id: `demo-${boot}`, reboot_times: REBOOT_TIMES, reboot_failed: rebootFailed, power_off: poweringOff, power_off_failed: powerOffFailed}), methods: [...Object.keys(updater), ...Object.keys(methods)], os: {...os, stalled: null}, trial, wifi, setup_wifi: setupWifi, ssh, hardware, repeater: hotspotFlag === 'unsupported' ? null : hotspot, ...kernel});
  const said = () => deliver(TOPIC.hostStatus, status());
  if (demoFlags().mowbiteDemoCellular) Object.assign(methods, demoModem(deliver, atRest, note));
  const remote = demoFlags().mowbiteDemoRemote ? demoRemote(deliver, note) : null;
  Object.assign(methods, remote?.methods);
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
    retained: (topic: string): [string, string][] | null =>
      topic === TOPIC.hostStatus ? [[topic, status()]] : topic === TOPIC.hostRemote && remote ? [[topic, remote.text()]] : null,
    // whether the drivers run, and switching them as host.hardware does for the setup program (the app doesn't call it)
    hardware: () => hardware,
    remote: remote?.change,
    switchHardware: (on: boolean) => {
      hardware = on;
      said();
    },
  };
}

// the tunnel into the owner's network; the sign-in stays while it's off
function demoRemote(deliver: (topic: string, text: string) => void, note?: Note) {
  const now = () => Math.floor(Date.now() / 1000);
  const account = {name: 'mowbite.tail1234.ts.net', address: '100.101.102.103', expires: now() + 180 * 86400};
  const none = {name: null, address: null, expires: null};
  const wanted = demoFlags().mowbiteDemoRemote;
  let r: RemoteAccess = {available: true, enabled: false, state: 'off', reason: null, ...none, port: AWAY_PORT};
  let signedIn: Pick<RemoteAccess, 'name' | 'address' | 'expires'> | null = null;
  const text = () => JSON.stringify(r);
  const change = (to: Partial<RemoteAccess>) => {
    const known = signedIn;
    if (to.state === 'on') signedIn = {...account, ...signedIn, ...to};
    const {name, address, expires} = signedIn ?? none;
    r = {...r, enabled: to.state !== 'off', reason: null, ...(to.state === 'on' || to.state === 'connecting' ? {name, address, expires} : none), ...to};
    deliver(TOPIC.hostRemote, text());
    if (to.state === 'on' && !known) note?.({type: 'REMOTE_ACCESS_ON', name: r.name, severity: 'info', resume: 'auto'});
    return r;
  };
  if (typeof wanted === 'object') change(wanted as Partial<RemoteAccess>);
  const possible = () => {
    if (!r.available) throw refuse(r.reason ?? 'NOT_IN_OS', 'this mower has no tunnel');
  };
  return {
    text,
    change,
    methods: {
      [RPC.hostRemoteSet]: (params: unknown) => {
        const {enabled} = (params ?? {}) as {enabled?: unknown};
        if (typeof enabled !== 'boolean') throw invalid('enabled', 'host.remote_set takes enabled, true or false');
        if (!enabled) return change({state: 'off'});
        possible();
        return change({state: signedIn ? 'on' : 'needs_login'});
      },
      [RPC.hostRemoteLogin]: () => {
        possible();
        // (signed in it goes on trying without the internet)
        if (demoFlags().mowbiteDemoRemoteFails) {
          change({state: signedIn ? 'connecting' : 'needs_login'});
          throw refuse('NO_INTERNET', 'no page to sign in came');
        }
        // (the sign-in stayed while it was off)
        if (r.state === 'off' && signedIn) change({state: 'on'});
        if (r.state === 'needs_approval' || (r.state === 'on' && !canRenew(r))) return {...r, url: null};
        // (the mower tells that it waits before the page is there, in a renewal still with where it is.
        // window.mowbiteDemoRemoteMs: how long the page takes)
        const said = {...change({...(r.address ? signedIn : none), state: 'needs_login'}), url: 'https://login.tailscale.com/a/demo'};
        const ms = demoFlags().mowbiteDemoRemoteMs as number | undefined;
        return ms ? new Promise((r) => setTimeout(() => r(said), ms)) : said;
      },
      [RPC.hostRemoteForget]: () => {
        signedIn = null;
        return change({state: 'off'});
      },
    },
  };
}

// the modem and its eSIM profiles; each job runs for a moment and tells its end with a CELLULAR event
function demoModem(deliver: (topic: string, text: string) => void, atRest: (emergency: string, busy?: [string, string]) => void, note?: Note): Methods {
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
  if (demoFlags().mowbiteDemoCellular === 'kernel') {
    const message = 'no firewall for the mobile interface: the modem stays off';
    cell = {...cell, state: 'off', message, reason: 'NO_FIREWALL', operator: null, tech: null, signal: null};
  }
  let profiles: EsimProfile[] = [
    {iccid: '89490200001234564821', name: 'Demo Mobile', provider: 'Demo Mobile', class: 'operational', enabled: true, deletable: false},
    {iccid: '89882390000000000017', name: null, provider: 'Maker', class: 'provisioning', enabled: false, deletable: false},
  ];
  const ofProfiles = () => {
    const inUse = profiles.find((p) => p.enabled);
    return {esim_ready: inUse?.class === 'operational', profile: inUse ? {name: inUse.name, iccid_tail: inUse.iccid.slice(-4)} : null};
  };
  // online, but the profiles not read since the start
  let read = demoFlags().mowbiteDemoCellular !== 'fresh';
  if (!read) cell = {...cell, state: 'data', esim_ready: false, profile: null};
  if (['unused', 'maker'].includes(String(demoFlags().mowbiteDemoCellular))) {
    profiles = profiles.map((p) => ({...p, enabled: demoFlags().mowbiteDemoCellular === 'maker' && p.class === 'provisioning'}));
    cell = {...cell, ...ofProfiles(), state: 'searching', operator: null, tech: null, signal: null};
  }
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
      read = true;
      profiles = profiles.map((p) => ({...p, deletable: !p.enabled && p.class === 'operational'}));
      cell = {
        ...cell,
        ...ofProfiles(),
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
    [RPC.hostCellularGet]: () => {
      if (demoFlags().mowbiteDemoCellular === 'unread') throw Object.assign(new Error("the modem's state can't be read"), {code: -32603});
      return cell;
    },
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
    [RPC.hostEsimList]: (params) => ((params as {refresh?: boolean})?.refresh && job('list', () => null), {eid: '89049032000001000000123456789012', profiles: read ? profiles : null}),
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
