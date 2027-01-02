import {AWAY_PORT, awayStore, MOWER_PROOF, noteLogin} from '../away';
import {brokerKey, connectAgain, connectProved, getMqttClient, onTopic, topicStore, withPrefix} from '../mqttClient';
import {tr} from '../i18n';
import {readMower, writeMower} from '../mowers';
import {TOPIC} from '../openmower';
import {stopAnswered} from '../remoteStop';
import {heldError, RpcError} from '../rpc';
import {accessOf, anyAccess, connectAccess, connectedKey, connectionNo, dropAccess, lastMower, noteProof, noteStatus, settleKey, usableAccess, writeAccess, type Access} from './access';
import {boxKeys, deviceName, grant, keyHash, mowerKnowsKey, newDeviceKey, open, seal} from './box';
import {kdfOk, newClient, newVerifier, passwordX, prove, type Kdf} from './srp';
import {fromB64url, toB64url} from '../base64';
import {sha256} from '@noble/hashes/sha2.js';
import {randomBytes} from '@noble/hashes/utils.js';

// MowBite OS's login (FP56, contract tron-stand FP56 14): one password per mower, each device logs in once and keeps a
// key of its own. without mowbite/auth/status (OpenMower, an older MowBite OS) nothing of it exists and all stays as it was

export type AuthState = 'open' | 'unset' | 'set';
const WINDOW_ENDS = ['key', 'moved', 'expired', 'used'] as const;
export type WindowEnd = (typeof WINDOW_ENDS)[number];

export interface AuthStatus {
  mower_id: string;
  name?: string;
  state: AuthState;
  busy: 'arming' | 'disarming' | null;
  // asked for by a device, until (unix s) a press of On/OK on the mower opens the window. commit: whose it is
  // (windowCommit), null from a mower that doesn't say
  request: {until: number; commit: string | null} | null;
  // open after that press, until (unix s): one password in it, only from the device of its commit
  window: {until: number; proof: string; commit: string | null} | null;
  // how the last window ended, at t (unix s), null for none or one this app can't read; key: closed by a press at the
  // mower. undefined from a mower that doesn't say (a press closes none there)
  closed?: {reason: WindowEnd; t: number} | null;
  retry_at: number | null;
  // reason as in the contract, message a detail in english
  failure: {reason: string; message?: string; t?: number} | null;
  // roughly how many others are connected, only while open
  clients: number | null;
  // the methods the mower takes only in the box once set, besides the app's own list (IN_BOX)
  confirm: string[];
  // whether the mower plays its tones for a request and a window now (api 92), undefined from an older OS
  tone?: boolean;
}

// a status there that this app doesn't understand (a newer schema or state, or broken): the login counts as on then
let unclear = false;
const json = (payload: Buffer) => {
  try {
    return JSON.parse(payload.toString());
  } catch {
    return null;
  }
};
export const statusUnclear = () => unclear;
const commitOf = (o: {commit?: unknown}) => (typeof o.commit === 'string' ? o.commit : null);
// a call with a secret while the login is newer than this app: it can't sign in, nothing goes out
export const NEWER_LOGIN = 'NEWER_LOGIN';
export const newerLogin = (method: string) => new RpcError(method, -32001, tr('This mower has a newer login. Update the app to sign in.'), {reason: NEWER_LOGIN});
export function parseStatus(payload: Buffer): AuthStatus | null {
  unclear = false;
  if (!payload.length) return null;
  const s = json(payload);
  if (s?.schema !== 1 || typeof s.mower_id !== 'string' || !['open', 'unset', 'set'].includes(s.state)) {
    unclear = true;
    // (what the login needs there this app can't tell, but whose it is: its key goes as ever)
    if (typeof s?.mower_id === 'string') settle(s.mower_id, 'set');
    return null;
  }
  settle(s.mower_id, s.state);
  return {
    mower_id: s.mower_id,
    name: typeof s.name === 'string' ? s.name : undefined,
    state: s.state,
    busy: s.busy === 'arming' || s.busy === 'disarming' ? s.busy : null,
    request: s.request && typeof s.request.until === 'number' ? {until: s.request.until, commit: commitOf(s.request)} : null,
    window: s.window && typeof s.window.until === 'number' ? {until: s.window.until, proof: String(s.window.proof ?? ''), commit: commitOf(s.window)} : null,
    ...('closed' in s && {closed: s.closed && WINDOW_ENDS.includes(s.closed.reason) && typeof s.closed.t === 'number' ? {reason: s.closed.reason, t: s.closed.t} : null}),
    retry_at: typeof s.retry_at === 'number' ? s.retry_at : null,
    failure: s.failure && typeof s.failure.reason === 'string' ? s.failure : null,
    clients: typeof s.clients === 'number' ? s.clients : null,
    confirm: Array.isArray(s.confirm) ? s.confirm.filter((m: unknown) => typeof m === 'string') : [],
    ...(typeof s.tone === 'boolean' && {tone: s.tone}),
  };
}
export const authStatus = topicStore<AuthStatus | null>(TOPIC.authStatus, null, parseStatus);

// what the status tells about the access kept for this mower (lib/auth/access), then the connection takes the access it
// should have: another mower on the address that this device has one for, or a key's one more try once due
function settle(mowerId: string, state: AuthState) {
  if (awayStore.get()) return void askMower(mowerId, state);
  const due = noteStatus(brokerKey(), mowerId, state === 'open');
  if (state === 'set') showUp(mowerId);
  clearTimeout(check);
  if (due !== null && due > Date.now()) check = setTimeout(takeNow, due - Date.now());
  else takeNow();
  if (!connectAccess(brokerKey())?.proves) settleKey();
}
// once on each connection taken with this device's access: one call on its session topic. the mower counts a device as
// seen by its calls there (last_seen in auth.devices), a connection alone doesn't tell it
let shownOn = -1;
function showUp(mowerId: string) {
  const a = usableAccess(brokerKey(), mowerId);
  if (!a || a.key !== connectedKey() || shownOn === connectionNo()) return;
  shownOn = connectionNo();
  Promise.resolve()
    .then(() => authCall(`${TOPIC.authSession}/${a.user}`, 'auth.devices', {}))
    .catch(() => undefined);
}
// Over the second address the status changes nothing about the access kept, anything could answer there. With the login on this
// device's key goes there only once the mower showed that it knows it (auth.mower_proof, api 127): asked once on each
// connection, again a while later when no answer came
const ASK_AGAIN_MS = 15000;
let askedOn = -1;
// still the connection it was asked on, over the second address or at home
const stillOn = (on: number, away: boolean) => connectionNo() === on && getMqttClient().connected && !!awayStore.get() === away;
const askLater = (on: number, away: boolean, ask: () => void) =>
  setTimeout(() => {
    if (!stillOn(on, away)) return;
    askedOn = -1;
    ask();
  }, ASK_AGAIN_MS);
async function askMower(mowerId: string, state: AuthState) {
  const now = awayStore.get();
  if (state !== 'set' || now?.who !== 'known' || now.address.wsPort !== AWAY_PORT) return;
  const a = accessOf(brokerKey(), mowerId);
  if (!a) return;
  if (a.key === connectedKey()) return showUp(mowerId);
  const on = connectionNo();
  if (askedOn === on) return;
  askedOn = on;
  if (!usableAccess(brokerKey(), mowerId)) return noteLogin('refused');
  noteLogin('asking');
  try {
    const knows = await knowsKey(a);
    if (!stillOn(on, true)) return;
    if (knows) connectProved(a);
    else noteLogin('refused');
  } catch (e) {
    if (!stillOn(on, true)) return;
    noteLogin(undefined);
    // (one that doesn't know the call says so and isn't asked again)
    if (e instanceof RpcError && e.code === 'timeout') askLater(on, true, () => void askMower(mowerId, authStatus.get()?.state ?? state));
  }
}
// (what comes of it can end the connection: a stop on it gets its answer first)
async function knowsKey(a: Access) {
  const nonce = toB64url(randomBytes(32));
  const knows = mowerKnowsKey(a, nonce, await anteroom(MOWER_PROOF, {user: a.user, nonce}));
  await stopAnswered();
  return knows;
}
// The same at home, for a mower that showed once that it can (proves). in with the key already it's asked whether it can,
// an older MowBite OS says it has no such call and keeps getting the key as ever
async function askHome(a: Access) {
  const inNow = a.key === connectedKey();
  const on = connectionNo();
  if (askedOn === on || (inNow && a.proves)) return;
  askedOn = on;
  const knows = await knowsKey(a).catch((e) => (e instanceof RpcError && e.code === 'timeout' ? null : false));
  if (!stillOn(on, false)) return;
  if (inNow) return void (knows && noteProof(brokerKey(), a, true));
  if (knows === null) return void askLater(on, false, takeNow);
  noteProof(brokerKey(), a, knows);
  if (knows) connectProved(a);
  else settleKey();
}
// at most once a minute: two mowers answering on one address never throw the connection back and forth
const TAKE_MS = 60000;
let took = -Infinity;
let check: ReturnType<typeof setTimeout> | undefined;
function takeNow() {
  if (awayStore.get()) return;
  const a = connectAccess(brokerKey());
  if (!a) return;
  if (a.proves || a.key === connectedKey()) return void askHome(a);
  const wait = took + TAKE_MS - Date.now();
  if (wait > 0) {
    check = setTimeout(takeNow, wait);
    return;
  }
  took = Date.now();
  connectAgain();
}

// the mower's clock against this one (s), for what's left of a request or a window: from now in each answer of the login
// and from t of a status sent now. one kept by the broker carries the t of when it was sent
let skew = 0;
const noteClock = (mowerS: unknown) => typeof mowerS === 'number' && Number.isFinite(mowerS) && (skew = mowerS - Date.now() / 1000);
export const mowerNow = () => Date.now() / 1000 + skew;
// whole seconds left until a time of the mower's clock, 0 once past
export const secondsLeft = (until: number) => Math.max(0, Math.ceil(until - mowerNow()));
let clockHeard = false;
export function startAuthStatus() {
  authStatus.start();
  if (clockHeard) return;
  clockHeard = true;
  onTopic(TOPIC.authStatus, (payload, _t, retained) => {
    if (retained || !payload.length) return;
    try {
      noteClock(JSON.parse(payload.toString()).t);
    } catch {}
  });
}

// this device's access to the mower now there, null without one or while its key is turned down
export function accessHere(status: AuthStatus | null): Access | null {
  return status ? usableAccess(brokerKey(), status.mower_id) : null;
}

// the setup's offer of the login, skipped for this mower
const LOGIN_SKIPPED_KEY = 'loginSkipped';
export const loginSkipped = () => readMower<boolean>(LOGIN_SKIPPED_KEY) === true;
export const skipLogin = () => writeMower(LOGIN_SKIPPED_KEY, true);

// where the app is with the login: none (no login on this mower), open (not switched on, the app reminds), unset
// (on, no password yet), login (this device has to log in), in (logged in), newer (a login this app can't read)
export type AuthView = 'none' | 'open' | 'unset' | 'login' | 'in' | 'newer';
export function authView(status: AuthStatus | null): AuthView {
  if (!status) return unclear ? 'newer' : 'none';
  if (status.state !== 'set') return status.state;
  return accessHere(status) ? 'in' : 'login';
}

// calls of the login: json-rpc 2.0 with this client's id, before logging in to auth/request, after it to its own
// session topic; the answer comes to auth/response/<client id>
const pending = new Map<string, {method: string; resolve: (v: unknown) => void; reject: (e: Error) => void}>();
let listeningAs = '';
let nextId = 1;
const AUTH_MS = 10000;

function clientId() {
  const id = getMqttClient().options.clientId;
  if (!id) throw new Error('no client id');
  if (listeningAs !== id) {
    listeningAs = id;
    onTopic(`${TOPIC.authResponse}/${id}`, (payload) => {
      let msg: {id?: string; result?: unknown; error?: {code?: number; message?: string; data?: Record<string, unknown>}};
      try {
        msg = JSON.parse(payload.toString());
      } catch {
        return;
      }
      const waiting = msg.id ? pending.get(msg.id) : undefined;
      if (!waiting) return;
      noteClock((msg.result as {now?: unknown} | undefined)?.now ?? msg.error?.data?.now);
      pending.delete(msg.id!);
      if (msg.error) waiting.reject(new RpcError(waiting.method, msg.error.code ?? 0, msg.error.message ?? '', msg.error.data));
      else waiting.resolve(msg.result);
    });
  }
  return id;
}

function authCall<T>(topic: string, method: string, params: object, timeoutMs = AUTH_MS): Promise<T> {
  const c = getMqttClient();
  if (!c.connected) return Promise.reject(new RpcError(method, 'timeout', 'offline'));
  const client = clientId();
  const id = `${client}-${nextId++}`;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new RpcError(method, 'timeout', 'no answer'));
    }, timeoutMs);
    const done = <V>(f: (v: V) => void) => (v: V) => {
      clearTimeout(timer);
      f(v);
    };
    pending.set(id, {method, resolve: done(resolve as (v: unknown) => void), reject: done(reject)});
    c.publish(withPrefix(topic), JSON.stringify({jsonrpc: '2.0', method, params, id, client}));
  });
}
const anteroom = <T>(method: string, params: object) => authCall<T>(TOPIC.authRequest, method, params);
function session<T>(method: string, params: object, timeoutMs?: number) {
  const a = accessHere(authStatus.get());
  if (!a) return Promise.reject(new RpcError(method, 'held', 'not logged in'));
  return authCall<T>(`${TOPIC.authSession}/${a.user}`, method, params, timeoutMs);
}

export const reason = (e: unknown) => (e instanceof RpcError && typeof e.data?.reason === 'string' ? e.data.reason : null);

// the mower's half of an SRP proof (auth.start, auth.confirm_start)
interface Start {
  session: string;
  salt: string;
  b: string;
  kdf: Kdf;
}
async function proof(password: string, start: Start, a: bigint) {
  if (!kdfOk(start.kdf) || typeof start.session !== 'string') throw new Error('refused');
  return prove(await passwordX(password, fromB64url(start.salt), start.kdf), a, start.b);
}
// the mower answered with an m2 that doesn't fit: it doesn't know this password, it isn't the mower it says it is
export class NotTheMower extends Error {}

// the window belongs to the device that asked for it: the request carries commit = SHA-256(s) of 32 random bytes s, the
// password in the window has to bring s. s is kept here in memory only, for one run of the steps: gone once the
// password is set, the steps are left or its request or window ran out (forgetWindow)
let mine: {s: string; commit: string; until: number} | null = null;
export const windowCommit = () => mine?.commit ?? null;
export const forgetWindow = () => void (mine = null);
// the steps left without an end: the secret goes once nothing on the mower waits for it. while its request or window is
// still there, asking again takes it up; a new secret would meet the old request like another device's
export function leaveWindow() {
  const m = mine;
  if (!m) return;
  const s = authStatus.get();
  const until = Math.max(m.until, s?.request?.commit === m.commit ? s.request.until : 0, s?.window?.commit === m.commit ? s.window.until : 0);
  const ms = (until - mowerNow()) * 1000;
  if (ms <= 0) forgetWindow();
  else setTimeout(() => mine === m && leaveWindow(), Math.min(ms + 1000, 60000));
}

// on the switch: asked for, the request waits 2 min for a press of On/OK that opens the window, then it's armed and the
// password set (auth.request_window, auth.arm, auth.set_password). only at rest, before api 92 also not in the quiet time.
// asked again with the same commit the mower answers with the request or the window it has for it
export function requestWindow() {
  if (!mine) {
    const s = randomBytes(32);
    mine = {s: toB64url(s), commit: toB64url(sha256(s)), until: 0};
  }
  const m = mine;
  return anteroom<{request: {until: number} | null}>('auth.request_window', {commit: m.commit}).then((r) => {
    if (typeof r?.request?.until === 'number') m.until = r.request.until;
    return r;
  });
}
export const arm = () => anteroom<{state: string; busy: string}>('auth.arm', {});

// s only goes to a broker that keeps auth/request to itself. one that lets this device read there is open to anyone,
// whatever the status says (a forged status, an arming that didn't take): this device listens there and sends a line
// without a method, which the mower ignores. anything heard there within PROBE_MS means open
export const PROBE_MS = 2000;
export const BROKER_OPEN = 'BROKER_OPEN';
function brokerOpen(method: string): Promise<boolean> {
  const c = getMqttClient();
  const offline = () => new RpcError(method, 'timeout', 'offline');
  if (!c.connected) return Promise.reject(offline());
  const topic = withPrefix(TOPIC.authRequest);
  return new Promise<boolean>((resolve, reject) => {
    let ended = false;
    const end = (open: boolean | null) => {
      ended = true;
      clearTimeout(timer);
      c.off('message', heard);
      c.off('close', lost);
      c.unsubscribe(topic);
      if (open === null) reject(offline());
      else resolve(open);
    };
    const heard = (t: string) => {
      if (t === topic) end(true);
    };
    // another connection after it could be to another broker
    const lost = () => end(null);
    let timer = setTimeout(lost, AUTH_MS);
    c.on('message', heard);
    c.on('close', lost);
    c.subscribe(topic, () => {
      if (ended) return;
      clearTimeout(timer);
      timer = setTimeout(() => end(false), PROBE_MS);
      c.publish(topic, JSON.stringify({probe: toB64url(randomBytes(8))}));
    });
  });
}
// arming and disarming take the mower at most 30 s, the app waits this long for the state to change
export const BUSY_MS = 45000;
// at least this many characters, the mower never sees the password to check it
export const PASSWORD_MIN = 10;
export const passwordOk = (p: string) => [...p.normalize('NFKC')].length >= PASSWORD_MIN;
async function verifierOf(method: string, password: string) {
  if (!passwordOk(password)) throw new RpcError(method, 'held', 'short');
  return newVerifier(password);
}
// only to a mower that is on: while it's open every client on the network reads the verifier and s. and only into the
// window this device asked for
export async function setPassword(password: string) {
  const method = 'auth.set_password';
  const refused = (reason: string) => new RpcError(method, -32001, reason, {reason});
  const status = authStatus.get();
  if (status?.state !== 'unset' && status?.state !== 'set') throw refused('AUTH_NOT_ARMED');
  const m = mine;
  if (!m || status.window?.commit !== m.commit) throw refused('AUTH_NOT_YOURS');
  const v = await verifierOf(method, password);
  // s didn't go out: it stays for the next try into this window
  if (await brokerOpen(method)) throw refused(BROKER_OPEN);
  // (the probe took its time: still this device's window)
  if (authStatus.get()?.window?.commit !== m.commit) throw refused('AUTH_NOT_YOURS');
  try {
    const done = await anteroom<{state: 'set'}>(method, {...v, s: m.s});
    if (mine === m) forgetWindow();
    return done;
  } catch (e) {
    if (reason(e) === 'AUTH_NOT_YOURS' && mine === m) forgetWindow();
    throw e;
  }
}

export interface Device {
  id: string;
  kind: 'device' | 'ha';
  name: string;
  created: number;
  // last seen on the mower (unix s, to the minute), null when not since it started
  last_seen?: number | null;
  self?: boolean;
}
// logs this device in with the password under name; with replace that account of the full list goes instead.
// returns the list when the mower has no room for another one (AUTH_FULL)
export async function logIn(status: AuthStatus, password: string, name: string, replace?: string): Promise<{full: Device[]} | null> {
  const n = deviceName(name);
  if (!n) throw new RpcError('auth.finish', 'held', 'name');
  const {a, A} = newClient();
  const start = await anteroom<Start>('auth.start', {a: A});
  const p = await proof(password, start, a);
  const key = newDeviceKey();
  const g = grant(p.K, start.session, n, keyHash(key), replace);
  try {
    const done = await anteroom<{m2: string; user: string; device_id: string}>('auth.finish', {session: start.session, m1: p.m1, ...g});
    if (!p.m2ok(done.m2)) throw new NotTheMower();
    // m2 doesn't cover these, the user becomes a topic and the MQTT user: only an account as the contract has it
    if (!/^d-[a-z0-9]{10}$/.test(done.user) || !/^[a-z0-9]{10}$/.test(done.device_id)) throw new Error('refused');
    writeAccess(brokerKey(), {mower_id: status.mower_id, user: done.user, key, device_id: done.device_id});
    connectAgain();
    return null;
  } catch (e) {
    if (reason(e) !== 'AUTH_FULL') throw e;
    const data = (e as RpcError).data as {m2?: string; devices?: Device[]};
    if (typeof data.m2 !== 'string' || !p.m2ok(data.m2)) throw new NotTheMower();
    return {full: Array.isArray(data.devices) ? data.devices : []};
  }
}

// out on the mower too: the account goes, this device connects without one again
export async function logOut() {
  await session('auth.logout', {}).catch(() => undefined);
  forgetAccess();
}
// the access to the mower there, another mower's on the address stays
export function forgetAccess() {
  const id = authStatus.get()?.mower_id ?? lastMower(brokerKey());
  if (id) dropAccess(brokerKey(), id);
  forgetConfirmation();
  connectAgain();
}

export const devices = () => session<{devices: Device[]}>('auth.devices', {}).then((r) => r.devices);

// a confirmation with the password: for five minutes the calls that carry secrets go in a box only the mower opens.
// kept in memory only, gone with the page
let confirmation: {session: string; keys: ReturnType<typeof boxKeys>; n: number; until: number} | null = null;
const confirmListeners = new Set<() => void>();
let ends: ReturnType<typeof setTimeout> | undefined;
const setConfirmation = (c: typeof confirmation) => {
  confirmation = c;
  clearTimeout(ends);
  // gone from memory once it runs out by the mower's clock, checked at least once a minute
  const end = () => {
    if (!c || confirmation !== c) return;
    const ms = (c.until - mowerNow()) * 1000;
    if (ms > 0) ends = setTimeout(end, Math.min(ms, 60000));
    else setConfirmation(null);
  };
  end();
  confirmListeners.forEach((l) => l());
};
export const confirmedUntil = () => (confirmation && mowerNow() < confirmation.until ? confirmation.until : null);
export const forgetConfirmation = () => setConfirmation(null);
// who shows the confirmation hears when one is made or forgotten, its end it reads from until by the mower's clock
export const confirmationStore = {
  subscribe(l: () => void) {
    confirmListeners.add(l);
    return () => void confirmListeners.delete(l);
  },
  until: () => confirmation?.until ?? null,
};

export async function confirm(password: string) {
  const {a, A} = newClient();
  const start = await session<Start>('auth.confirm_start', {a: A});
  const p = await proof(password, start, a);
  const done = await session<{m2: string; until: number}>('auth.confirm_finish', {session: start.session, m1: p.m1});
  if (!p.m2ok(done.m2)) throw new NotTheMower();
  setConfirmation({session: start.session, keys: boxKeys(p.K), n: 0, until: done.until});
}

// a call that needs the confirmation, once the login is set: in the box (auth.confirmed). Without one or once it ran out
// it fails with AUTH_CONFIRM_NEEDED like the mower's own answer, the app asks for the password then (lib/auth/ask)
export const confirmNeeded = (method: string) => new RpcError(method, -32001, tr('Canceled'), {reason: 'AUTH_CONFIRM_NEEDED'});
// one at a time: the mower takes n only rising, two calls overtaking each other would turn the later one down
let boxQueue: Promise<unknown> = Promise.resolve();
export function confirmed<T>(method: string, params: object, timeoutMs?: number): Promise<T> {
  const run = boxQueue.then(() => boxCall<T>(method, params, timeoutMs));
  boxQueue = run.catch(() => undefined);
  return run;
}
async function boxCall<T>(method: string, params: object, timeoutMs?: number): Promise<T> {
  // (inside the box the connection can't tell what goes only at home)
  const no = heldError(method, JSON.stringify({method}));
  if (no) throw no;
  const c = confirmedUntil() ? confirmation! : null;
  if (!c) throw confirmNeeded(method);
  const n = ++c.n;
  let answer: {box: string};
  try {
    const box = seal(c.keys.call, 'call', c.session, n, {method, params});
    answer = await session<{box: string}>('auth.confirmed', {session: c.session, n, box}, timeoutMs);
  } catch (e) {
    if (reason(e) === 'AUTH_EXPIRED') {
      if (confirmation === c) forgetConfirmation();
      throw confirmNeeded(method);
    }
    throw e;
  }
  const inner = open(c.keys.result, 'result', c.session, n, answer.box) as {result?: T; error?: {code?: number; message?: string; data?: Record<string, unknown>}};
  if (inner.error) throw new RpcError(method, inner.error.code ?? 0, inner.error.message ?? '', inner.error.data);
  return inner.result as T;
}

// the methods MowBite OS takes only in the box once the login is set. the status names its own (confirm): one in either
// goes in the box, a newer mower's list never makes it less
export const IN_BOX = new Set(['auth.disarm', 'auth.revoke', 'auth.grant_ha', 'auth.change_password', 'host.ssh', 'host.hotspot_get', 'host.hotspot_set', 'host.usb_mode', 'host.wifi_set', 'host.remote_set', 'host.remote_login', 'host.remote_forget', 'host.esim_add', 'ntrip.set', 'notify.set', 'notify.push_add', 'notify.push_remove', 'notify.sms_add', 'notify.sms_remove', 'notify.test']);
// the login on as far as this device can tell: set, or unset where none can open a box, a status it doesn't understand,
// and while the state isn't known yet but this device keeps an access for a mower on the address. a secret never goes
// out in the clear then
export function loginOn() {
  startAuthStatus();
  const s = authStatus.get();
  return s ? s.state !== 'open' : unclear || anyAccess(brokerKey());
}
export const boxNeeded = (method: string) => (IN_BOX.has(method) || !!authStatus.get()?.confirm.includes(method)) && loginOn();
// calls with a secret that an older MowBite Host doesn't take in the box yet: only as its status names them. with the login
// on and not named there they don't go out at all
export const IN_BOX_IF_NAMED = new Set(['alarm.code.set', 'notify.telegram_begin', 'notify.telegram_remove']);
export const BOX_MISSING = 'BOX_MISSING';
export const boxMissing = (method: string) => IN_BOX_IF_NAMED.has(method) && loginOn() && !boxNeeded(method);

export const revoke = (id: string) => confirmed<unknown>('auth.revoke', {id});
// the login off again, only at rest: the mower is open to anyone on its network then, every access is gone
export const disarm = () => confirmed<{state: 'set'; busy: 'disarming'}>('auth.disarm', {});
export async function changePassword(password: string, keepDevices: boolean) {
  return confirmed<unknown>('auth.change_password', {...(await verifierOf('auth.change_password', password)), keep_devices: keepDevices});
}
// an access for Home Assistant: its password, 24 of a-z and 2-7, shown once and kept nowhere
export async function grantHa(name: string) {
  const n = deviceName(name);
  if (!n) throw new RpcError('auth.grant_ha', 'held', 'name');
  const abc = 'abcdefghijklmnopqrstuvwxyz234567';
  const password = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => abc[b & 31]).join('');
  const {user} = await confirmed<{user: string}>('auth.grant_ha', {name: n, key_hash: keyHash(password)});
  return {user, password};
}
