import {useSyncExternalStore} from 'react';
import {parseEvent} from './events';
import {fmt, tr} from './i18n';
import {onTopic} from './mqttClient';
import {RPC, TOPIC} from './openmower';
import {callCommand, callRpc} from './rpc';

// The modem of a mower with MowBite OS and its eSIM profiles (host.cellular_*, host.esim_*), only where the host lists
// host.cellular_get. The activation code of an eSIM is a secret: it goes only to the mower, in the box once the login
// has a password, and is never shown or kept

export type CellMode = 'off' | 'always' | 'no_wifi';
export type NtripWay = 'wifi' | 'cellular' | 'auto';
export type CellOp = 'list' | 'add' | 'enable' | 'disable' | 'delete' | 'rename' | 'restart';
export interface CellJob {
  op: CellOp;
  state: 'running' | 'done' | 'failed';
  // english, from the OS
  message: string | null;
  // why it failed, a reason of UPDATE_REFUSED (api 99); null or missing otherwise
  reason?: string | null;
}
export interface Signal {
  rssi: number | null;
  rsrp: number | null;
  rsrq: number | null;
}
export interface Cellular {
  mode: CellMode;
  state: 'off' | 'searching' | 'registered' | 'data' | 'fault';
  message: string | null;
  // why the modem can't run on this mower, a reason of CELLULAR_HELD
  reason?: string | null;
  operator?: string | null;
  tech?: string | null;
  signal?: Signal | null;
  // data go over the modem now
  route?: boolean;
  // what may go over the modem besides the rest (api 98), all false from the start; a taken mower shows its live
  // picture anyway
  updates_cellular?: boolean;
  live_cellular?: boolean;
  roaming?: boolean;
  ntrip?: NtripWay;
  ntrip_via?: 'wifi' | 'cellular' | null;
  usage?: {month: string; rx: number; tx: number; limit_mb: number | null; over: boolean};
  // set by the owner, null: the profile's own
  apn?: string | null;
  // an operational profile of the owner is on
  esim_ready?: boolean;
  profile?: {name: string | null; iccid_tail: string} | null;
  job?: CellJob | null;
}
export interface EsimProfile {
  iccid: string;
  name: string | null;
  provider: string | null;
  class: 'operational' | 'provisioning' | 'test';
  enabled: boolean;
  deletable: boolean;
}

// asked again this often while something shows it, a CELLULAR event brings the new state at once
const LOOK_MS = 30_000;
const JOB_MS = 10_000;

const loadCellular = () => callRpc<Cellular>(RPC.hostCellularGet, {});
export type CellSwitch = 'updates_cellular' | 'live_cellular' | 'roaming';
// what changes, answered like host.cellular_get
export const setCellular = (change: {mode?: CellMode; ntrip?: NtripWay; limit_mb?: number | null; apn?: string} & Partial<Record<CellSwitch, boolean>>) =>
  callCommand<Cellular>(RPC.hostCellularSet, change, 10000).then(keep);
// the jobs run in the background, the state tells how they went
export const restartModem = () => callCommand(RPC.hostCellularRestart, {}, 10000).then(look);
// profiles null before they were read once. eid (api 98) names the device: shown only on asking, never kept or logged
export const loadEsims = (refresh = false) =>
  callRpc<{profiles: EsimProfile[] | null; eid?: string | null}>(RPC.hostEsimList, refresh ? {refresh} : {}).then((r) => ({
    profiles: Array.isArray(r?.profiles) ? r.profiles : null,
    eid: typeof r?.eid === 'string' ? r.eid : null,
  }));
const ESIM_OP = {enable: RPC.hostEsimEnable, disable: RPC.hostEsimDisable, delete: RPC.hostEsimDelete} as const;
export const esimOp = (op: keyof typeof ESIM_OP, iccid: string) => callCommand(ESIM_OP[op], {iccid}, 10000).then(look);
export const renameEsim = (iccid: string, name: string) => callCommand(RPC.hostEsimRename, {iccid, name}, 10000).then(look);
// what the host takes (api 99), checked before sending
const LIMIT_MB_MAX = 10_000_000;
export const limitOk = (mb: number | null) => mb === null || (Number.isInteger(mb) && mb >= 1 && mb <= LIMIT_MB_MAX);
export const apnOk = (apn: string) => /^[A-Za-z0-9._-]{0,63}$/.test(apn);
// empty: none, it isn't sent
export const confirmationOk = (code: string) => /^[!-~]{0,32}$/.test(code);
export const profileNameOk = (name: string) => name.length <= 32 && !/[\x00-\x1f\x7f]/.test(name) && !name.startsWith('-');
export const addEsim = (code: string, confirmation: string) =>
  callCommand(RPC.hostEsimAdd, {code, ...(confirmation ? {confirmation} : {})}, 10000).then(look);

// one state for everything that shows it, asked while something listens
let current: Cellular | null = null;
// why the last reading failed, while nothing is known of the modem
let unread: unknown = null;
const heard = new Set<() => void>();
let stop: (() => void) | null = null;
const tell = () => heard.forEach((l) => l());
function keep(c: Cellular): Cellular {
  current = c;
  unread = null;
  tell();
  return c;
}
// a reading that fails leaves what is known as it is
function look() {
  loadCellular().then(keep, (e) => {
    if (current) return;
    unread = e;
    tell();
  });
}
function start() {
  let timer: ReturnType<typeof setTimeout>;
  // quicker while a job runs
  const next = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!document.hidden) look();
      next();
    }, current?.job?.state === 'running' ? JOB_MS : LOOK_MS);
  };
  // not while the page is hidden, once more when it shows again
  const back = () => {
    if (!document.hidden) look();
  };
  look();
  next();
  document.addEventListener('visibilitychange', back);
  const off = onTopic(TOPIC.events, (payload) => {
    const text = payload.toString();
    if (!text.includes('CELLULAR')) return;
    const e = parseEvent(text);
    if (e?.type !== 'CELLULAR') return;
    const c = (e as {cellular?: Cellular}).cellular;
    if (c && typeof c.state === 'string') keep(c);
    else look();
    next();
  });
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', back);
    off();
  };
}
function subscribe(l: () => void) {
  heard.add(l);
  if (!stop) stop = start();
  return () => {
    heard.delete(l);
    if (!heard.size && stop) {
      stop();
      stop = null;
    }
  };
}
const none = () => () => {};
// on: off nothing is asked, for a mower without a modem
export const useCellular = (on = true) => useSyncExternalStore(on ? subscribe : none, () => (on ? current : null), () => null);
// the error of the last reading while useCellular has nothing, null while the first one runs
export const useCellularUnread = () => useSyncExternalStore(subscribe, () => unread, () => null);

// signal quality from rsrp (LTE), else from rssi; null without a measurement
const SIGNAL = {rsrp: [-90, -105], rssi: [-70, -85]} as const;
export function signalQuality(s: Signal | null | undefined): 'good' | 'fair' | 'weak' | null {
  const key = s?.rsrp != null ? 'rsrp' : s?.rssi != null ? 'rssi' : null;
  if (!key) return null;
  const [good, fair] = SIGNAL[key];
  const v = s![key]!;
  return v >= good ? 'good' : v >= fair ? 'fair' : 'weak';
}

// bytes as MB with one decimal under 10 MB, whole MB above, GB from 1000 MB
export function dataText(bytes: number): string {
  const mb = bytes / 1e6;
  if (mb >= 1000) return `${fmt(mb / 1000, 1)} GB`;
  return `${fmt(mb, mb < 10 ? 1 : 0)} MB`;
}

// the state in one line under the group's title
// wanted, but none of the profiles read is on. not by esim_ready: false with the maker's in use too, which also goes online
export const noProfileInUse = (c: Cellular, profiles: EsimProfile[] | null | undefined) =>
  !!profiles?.length && !profiles.some((p) => p.enabled) && c.mode !== 'off' && c.state !== 'data';

export function cellularHint(c: Cellular | null): string {
  if (!c) return '';
  if (c.state === 'off') return tr('Off');
  if (c.state === 'searching') return tr('Searching for a network');
  if (c.state === 'registered') return tr('{operator}, no data yet', {operator: c.operator ?? '?'});
  if (c.state === 'data') return [c.operator, c.tech].filter(Boolean).join(' · ');
  return tr('Fault');
}

// an activation code as the provider gives it: LPA:1$<server>$<matching id>, maybe more fields after it
const LPA = /^LPA:1\$([^$\s]+)\$([^$\s]+)(\$[^\s]*)?$/;
export function parseLpa(text: string): {code: string; server: string} | null {
  const code = text.trim();
  const m = LPA.exec(code);
  return m ? {code, server: m[1]} : null;
}
