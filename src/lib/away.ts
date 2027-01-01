import {ACTION, COMMAND, RPC, TOPIC} from './openmower';

// The second address of a mower, for away from home (a VPN such as Tailscale). Never one on the internet: a mower's MQTT
// without a login would be open to everybody there
export interface AwayAddress {
  host: string;
  // AWAY_PORT on MowBite OS, else the mower's MQTT over websockets as at home
  wsPort: number;
  // the mower that answered there when it was entered (mowbite/auth/status), none on OpenMower
  mowerId?: string;
  // OpenMower doesn't say which mower it is: the owner did
  mine?: boolean;
  // the app entered it itself (lib/remoteAddress)
  auto?: boolean;
  // the page itself came from there (lib/mqttClient), never kept
  page?: boolean;
}
export const isAwayAddress = (a: unknown): a is AwayAddress => {
  const x = a as Partial<AwayAddress> | null | undefined;
  return typeof x?.host === 'string' && !!x.host && !isPublic(x.host) && typeof x.wsPort === 'number' && (x.mowerId === undefined || typeof x.mowerId === 'string');
};

// MowBite OS's listener for away from home (api 120): only the stop, the login's own topics and rpc/remote may be written
export const AWAY_PORT = 9002;

const v4 = (host: string) => (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ? host.split('.').map(Number) : null);

// the first 16 bits of an IPv6 address in brackets, 0 for one that starts with ::
const v6Head = (host: string) => (host.startsWith('[') ? parseInt(host.slice(1).split(':')[0] || '0', 16) : null);
// the IPv4 address inside an IPv6 one (::ffff:1.2.3.4)
const mapped = (host: string) => /^\[(?:0{0,4}:)*:?ffff:(\d{1,3}(?:\.\d{1,3}){3})\]$/.exec(host)?.[1] ?? null;

// 100.64.0.0/10: Tailscale's, and what mobile carriers give their customers
const shared = ([a, b]: number[]) => a === 100 && b >= 64 && b < 128;
const privateV4 = (ip: number[]) => {
  const [a, b] = ip;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || shared(ip);
};

// an address (mowers' parseAddress) on the internet. a name can't be told from here, it counts as fine
export function isPublic(host: string): boolean {
  const inner = mapped(host);
  if (inner) return isPublic(inner);
  const ip = v4(host);
  if (ip) return !privateV4(ip);
  const head = v6Head(host);
  if (head === null || Number.isNaN(head)) return false;
  // fc00::/7 of a network's own, fe80::/10 of the link, ::1 this device
  return !((head & 0xfe00) === 0xfc00 || (head & 0xffc0) === 0xfe80 || host === '[::1]');
}

// an address of Tailscale: the mower answers there only on AWAY_PORT
export function isTailscale(host: string): boolean {
  const ip = v4(host);
  return ip ? shared(ip) : /\.ts\.net\.?$/.test(host) || host.startsWith('[fd7a:115c:a1e0:');
}

// what's known about who answers at the second address on this connection. unsure: not said yet, nothing counts before it;
// look: OpenMower, not confirmed as the owner's, only shown; known: the mower the address was entered for; other: another one
export type Who = 'unsure' | 'look' | 'known' | 'other';
export const whoAtFirst = (a: AwayAddress): Who => (a.page ? 'known' : a.mowerId ? 'unsure' : a.mine ? 'known' : 'look');
// from a mowbite/auth/status there: only MowBite OS sends one, so it's never the OpenMower entered
export function whoSays(a: AwayAddress, status: string): Who {
  if (a.page) return 'known';
  if (!a.mowerId) return status ? 'other' : whoAtFirst(a);
  return mowerIdOf(status) === a.mowerId ? 'known' : 'other';
}
// the mower's id in a mowbite/auth/status, null without one
export function mowerIdOf(status: string): string | null {
  try {
    const id = (JSON.parse(status) as {mower_id?: unknown} | null)?.mower_id;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

// this device's login over the second address, on MowBite OS with the login on: the mower asked whether it knows this device's
// key (lib/auth/login), in with that key, or refused: it doesn't know it
export type AwayLogin = 'asking' | 'in' | 'refused';
// what's asked for it, and signing in on a page that came from there (its key stays with that page)
export const MOWER_PROOF = 'auth.mower_proof';
export const SIGN_IN = new Set(['auth.start', 'auth.finish']);

// MowBite OS's calls that go only at home (x-methods home_only of its interface), the planner's calibration drive with them
export const HOME_ONLY = new Set<string>([
  'calibration.start',
  'docking.test',
  'firmware.get',
  'firmware.stop_test',
  'firmware.update',
  'host.hotspot_set',
  'host.ssh',
  'host.wifi_set',
  'manual_mowing.alive',
  'manual_mowing.blade_on',
  'manual_mowing.start',
  'setup.answer',
  'setup.keep',
  'setup.platform.set',
  'setup.ports.listen',
  'setup.reset',
  'setup.skip',
  'setup.start',
  'undocking.start',
  RPC.plannerCalibStart,
]);
// OpenMower's actions that go only at home: recording mode with its blade
const HOME_ONLY_ACTIONS = [ACTION.startRecording, ACTION.recording('start_manual_mowing')];

// letting go of an emergency from away: only right after the question was answered there (lib/awayRelease), once each time
const RELEASE_MS = 3000;
let releaseUntil = 0;
export const allowRelease = () => void (releaseUntil = Date.now() + RELEASE_MS);
export const releaseAllowed = () => Date.now() < releaseUntil;
const isRelease = (topic: string, body: string) =>
  topic === TOPIC.action ? body === ACTION.resetEmergency : topic === TOPIC.rpcRequest && methodOf(body) === COMMAND[ACTION.resetEmergency].method;
// told what went out, the release counts for that one
export function wentOut(topic: string, body: string) {
  if (isRelease(topic, body)) releaseUntil = 0;
}
// what may be asked while it isn't known who answers
const ASKS = new Set<string>([RPC.methods, RPC.systemInfo]);

// whether a message may go out over the second address (topic without the mower's prefix, as at home). what isn't named
// here doesn't: the joystick, the blade's keep-alive, setting up the login. user: the account this device is in with there
export function mayGoAway(topic: string, body: string, a: AwayAddress, who: Who, user?: string): boolean {
  if (topic === TOPIC.stop) return who !== 'other';
  if (topic === TOPIC.authRequest || topic.startsWith(`${TOPIC.authSession}/`)) {
    if (who !== 'known' || a.wsPort !== AWAY_PORT) return false;
    if (topic !== TOPIC.authRequest) return !!user && topic === `${TOPIC.authSession}/${user}`;
    const method = methodOf(body);
    return method === MOWER_PROOF || (!!a.page && method !== null && SIGN_IN.has(method));
  }
  if (isRelease(topic, body) && !releaseAllowed()) return false;
  if (topic === TOPIC.rpcRequest) {
    const method = methodOf(body);
    return method !== null && (ASKS.has(method) ? who !== 'other' : who === 'known' && !HOME_ONLY.has(method));
  }
  return topic === TOPIC.action && a.wsPort !== AWAY_PORT && who === 'known' && !HOME_ONLY_ACTIONS.includes(body);
}
// why a call doesn't go out over the second address now, null when it does
export function awayRefusal(method: string, body: string): 'home_only' | 'who' | null {
  if (!away || mayGoAway(TOPIC.rpcRequest, body, away.address, away.who)) return null;
  return away.who === 'known' || HOME_ONLY.has(method) ? 'home_only' : 'who';
}
// the same for an action
export const actionRefused = (id: string) => !!away && !mayGoAway(TOPIC.action, id, away.address, away.who);
export function methodOf(body: string): string | null {
  try {
    const m = (JSON.parse(body) as {method?: unknown} | null)?.method;
    return typeof m === 'string' ? m : null;
  } catch {
    return null;
  }
}

// the topics as MowBite OS has them on AWAY_PORT, as: the account this client is in with, else its id. all others are the same
export function awayTopic(topic: string, as: string): string {
  if (topic === TOPIC.rpcRequest) return `rpc/remote/${as}/request`;
  if (topic === TOPIC.rpcResponse) return `rpc/remote/${as}/response`;
  return topic === TOPIC.authRequest || topic.startsWith(`${TOPIC.authSession}/`) ? topic.replace('mowbite/', 'mowbite/remote/') : topic;
}
export const homeTopic = (topic: string, as: string) => (topic === `rpc/remote/${as}/response` ? TOPIC.rpcResponse : topic);

// how the page reaches its mower now, null over its address at home
export interface Away {
  address: AwayAddress;
  who: Who;
  login?: AwayLogin;
}
let away: Away | null = null;
// another mower answered at the second address the last time, until the one looked at answers somewhere
let other = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
export const awayStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => away,
  other: () => other,
};
// what doesn't go out over the second address, a call or a request to MowBite's container (lib/rpcText has the words)
export const NOT_FROM_AWAY = 'not from away';
export class NotFromAway extends Error {
  constructor() {
    super(NOT_FROM_AWAY);
  }
}

// the mower answers now, over one address or the other. what waits for it goes on after REACH_MS in any case
const REACH_MS = 15000;
let reached = false;
let waiting: (() => void)[] = [];
function reach(now: boolean) {
  reached = now;
  if (!now) return;
  const go = waiting;
  waiting = [];
  go.forEach((f) => f());
}
export const whenReached = () =>
  reached
    ? Promise.resolve()
    : new Promise<void>((go) => {
        waiting.push(go);
        setTimeout(go, REACH_MS);
      });
// the connection ended
export const noteGone = () => reach(false);
// the broker answered over the address it's at
export function noteReached() {
  if (!away) noteHome();
  if (!away || away.who === 'known' || away.who === 'look') reach(true);
}

export function setAway(next: Away | null) {
  if (next === away || (next && away && next.address === away.address && next.who === away.who && next.login === away.login)) return;
  away = next;
  if (next?.who === 'other') other = true;
  else if (next?.who === 'known') other = false;
  tell();
}
export function noteLogin(login: AwayLogin | undefined) {
  if (away) setAway({...away, login});
}
function noteHome() {
  if (!other) return;
  other = false;
  tell();
}
