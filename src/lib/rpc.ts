import {withPassword} from './auth/ask';
import {awayRefusal, NOT_FROM_AWAY} from './away';
import {keyAwaited, onKeySettled} from './auth/access';
import {BOX_MISSING, boxMissing, boxNeeded, confirmed, confirmNeeded} from './auth/login';
import {noteCall} from './callLog';
import {homeHolds, homeStore, OTHER_MOWER} from './homeMower';
import {appBranch, getMqttClient, mqtt5, onTopic, responseTopic, withPrefix} from './mqttClient';
import {RPC, TOPIC} from './openmower';

// json-rpc 2.0 over mqtt: rpc/request -> rpc/response, matched by id

// code: the json-rpc error code, 'timeout' when the mower didn't answer, 'too_large' for a call too big to send (the
// message then says how many bytes). data: what the mower adds to its error, MowBite OS e.g. {reason, until}.
// listed: the mower said -32601 for a method its own list names
export class RpcError extends Error {
  listed = false;
  constructor(
    public method: string,
    // held: not sent, the app held it back (an old picture of the mower, its interface not this app's). lost: the
    // connection dropped before the answer of a call that isn't sent again, whether it arrived can't be told
    public code: number | 'timeout' | 'too_large' | 'held' | 'lost',
    message: string,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

// connected, but this call has to wait: this device's key waits for the mower to show that it knows it, or it isn't told yet
// which mower answers. onSettled: either may be over
const notYet = (body: string) => keyAwaited() || homeHolds(TOPIC.rpcRequest, body) === 'unsure';
function onSettled(l: () => void) {
  const offs = [onKeySettled(l), homeStore.subscribe(l)];
  return () => offs.forEach((off) => off());
}

// a call that doesn't go out now: over the second address as the mower would refuse it, at home to another mower or before
// it's told which one it is. null when it does
export function heldError(method: string, body: string): RpcError | null {
  const at = homeHolds(TOPIC.rpcRequest, body);
  if (at) return at === 'other' ? new RpcError(method, 'held', OTHER_MOWER) : new RpcError(method, 'timeout', 'offline');
  const no = awayRefusal(method, body);
  if (!no) return null;
  return no === 'home_only' ? new RpcError(method, -32600, 'only at home', {event: 'REQUEST_REFUSED', reason: 'HOME_ONLY'}) : new RpcError(method, 'held', NOT_FROM_AWAY);
}

// a call the mower doesn't know, e.g. another OpenMower version
export const isMissingMethod = (e: unknown) => e instanceof RpcError && e.code === -32601;
// MowBite OS turned a map or the answer for a part of it down, another map was stored after the one the app last read
export const mapChanged = (e: unknown) =>
  e instanceof RpcError && e.code === -32001 && [RPC.replaceMap, RPC.mapFrameConfirm, RPC.mapBackupRestore].some((m) => m === e.method);

// each copy of the app counts its calls after a random name of its own: two phones, two tabs, a page and the app all
// hear the same answers, and another one's answer must not count for a call of this one (a map saved by nobody)
const instance = Math.random().toString(36).slice(2, 10);
let nextId = 1;
const pending = new Map<string, {method: string; resolve: (v: unknown) => void; reject: (e: Error) => void}>();
// the topics answers are listened for on
const heard = new Set<string>();

function listenOn(topic: string) {
  if (heard.has(topic)) return;
  heard.add(topic);
  onTopic(topic, answer);
}

function answer(payload: Buffer) {
  let msg: {id?: string; result?: unknown; error?: {code?: number; message: string; data?: unknown}};
  try {
    msg = JSON.parse(payload.toString());
  } catch {
    return;
  }
  if (!msg.id) return;
  const waiting = pending.get(msg.id);
  if (!waiting) return;
  pending.delete(msg.id);
  if (msg.error) {
    const data = msg.error.data;
    const fields = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined;
    const e = new RpcError(waiting.method, msg.error.code ?? 0, msg.error.message, fields);
    e.listed = isMissingMethod(e) && !!methodsNow?.has(e.method);
    waiting.reject(e);
  } else waiting.resolve(msg.result);
}

// with MQTT 5 the answers come to this client's own topic, from an older MowBite OS (after going back) still to all
function ensureListening() {
  listenOn(TOPIC.rpcResponse);
  const own = responseTopic();
  if (own) listenOn(own);
}

// The mower tells which methods it has (rpc.methods), asked once per page load. Calls it doesn't have
// fail right away instead of after the timeout. Older mowers can't tell, then nothing is checked.
// meta.* is answered by another service (openmower-cli), so it's never on that list.
let methods: Promise<Set<string> | null> | null = null;
// the same once it came, undefined before
let methodsNow: Set<string> | null | undefined;
// no answer at all: the connection may just have taken longer (phone waking up), so it's asked again after this
// instead of going without the newer features until a reload
let askAgainAt = 0;
export const ASK_AGAIN_MS = 15000;

export function rpcMethods(): Promise<Set<string> | null> {
  if (askAgainAt && Date.now() >= askAgainAt) {
    methods = appList = null;
    askAgainAt = 0;
  }
  methods ??= send<string[]>(RPC.methods, [], 5000).then(
    (list) => (methodsNow = Array.isArray(list) ? new Set(list) : null),
    (e) => {
      if (e instanceof RpcError && e.code === 'timeout') askAgainAt = Date.now() + ASK_AGAIN_MS;
      else methodsNow = null;
      return null;
    },
  );
  return methods;
}

// the methods that go only over this device's own branch (rpc.app_methods): none on a mower without them, and none while
// its login isn't set; null while it gave no answer. asked anew with the list above, and after no answer
let appList: Promise<Set<string> | null> | null = null;
export function appMethods(): Promise<Set<string> | null> {
  const unknown = <T>(v: T) => {
    appList = null;
    return v;
  };
  appList ??= rpcMethods().then((known) => {
    if (!known) return unknown(new Set<string>());
    if (!known.has(RPC.appMethods)) return new Set<string>();
    return send<string[]>(RPC.appMethods, [], 5000).then(
      (list) => new Set(Array.isArray(list) ? list : []),
      () => unknown(null),
    );
  });
  return appList;
}

// what rpc.methods said, without waiting: undefined while it hasn't answered, null for a mower that can't tell
export const knownMethods = () => methodsNow;

// rpcMethods() had no answer and will ask again
export const methodsUnknown = () => askAgainAt > 0;

// asks until the mower has answered, after a timeout again once rpcMethods() asks again; got only hears a sure answer.
// returns the stop for an effect's cleanup
export function askUntilAnswered<T>(ask: () => Promise<T>, got: (v: T) => void, unsure: (v: T) => boolean = methodsUnknown, again = ASK_AGAIN_MS): () => void {
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const go = () =>
    void ask().then((v) => {
      if (!alive) return;
      if (unsure(v)) timer = setTimeout(go, again);
      else got(v);
    });
  go();
  return () => {
    alive = false;
    clearTimeout(timer);
  };
}

// MowBite OS's methods can change while it runs (a camera coming up or its process gone): asked again on its
// METHODS_CHANGED, on each new connection and when one it listed is gone, then told to who listens
const methodsHeard = new Set<(m: Set<string> | null) => void>();
let watching = false;
let stopAsking: (() => void) | undefined;

function askMethodsAgain() {
  methods = null;
  appList = null;
  askAgainAt = 0;
  stopAsking?.();
  stopAsking = askUntilAnswered(rpcMethods, (m) => methodsHeard.forEach((l) => l(m)));
}

export function onMethodsChanged(l: (m: Set<string> | null) => void): () => void {
  if (!watching) {
    watching = true;
    onTopic(TOPIC.events, (payload) => {
      const text = payload.toString();
      if (!text.includes('METHODS_CHANGED')) return;
      try {
        if (JSON.parse(text).type === 'METHODS_CHANGED') askMethodsAgain();
      } catch {}
    });
    const c = getMqttClient();
    let before = c.connected;
    c.on('connect', () => {
      if (before) askMethodsAgain();
      before = true;
    });
  }
  methodsHeard.add(l);
  return () => void methodsHeard.delete(l);
}

export const unavailable = (known: Set<string> | null, method: string) =>
  !!known && method !== RPC.methods && !method.startsWith('meta.') && !known.has(method);

// (a mower that goes on listing a method and saying it has none doesn't get the list asked at every such answer)
const REASK_MS = 5000;
let reasked = 0;

// params by position (array) or by name (object), json-rpc allows both
export async function callRpc<T = unknown>(method: string, params: unknown[] | object = [], timeoutMs = 10000): Promise<T> {
  if (boxNeeded(method)) return withPassword(method, () => confirmed<T>(method, params, timeoutMs));
  if (unavailable(await rpcMethods(), method)) throw new RpcError(method, -32601, 'Method not found');
  return send<T>(method, params, timeoutMs, {again: AGAIN.has(method)}).catch((e) => {
    if (e instanceof RpcError && e.listed && Date.now() - reasked >= REASK_MS) {
      reasked = Date.now();
      askMethodsAgain();
    }
    throw e;
  });
}

// mosquitto drops a message of about 2 MB without a word (a map with very many points): such a call fails at once
// instead of after its time
export const MAX_RPC_BYTES = 1_900_000;

// calls that set a whole state (the map, parameters), sent twice they leave the same: the connection dropping before
// their answer sends them again once it's back, the call or its answer may have gone with it (a map save at the station
// over a weak wifi, the app reconnecting the same second). the planner's settings and plans too, they're only read and
// waited for a minute and more. the others aren't sent twice, a change of the planner's settings neither: waited for up
// to ten minutes, a second phone's change meanwhile would be overwritten. one sent as a command never is
const AGAIN = new Set<string>([RPC.replaceMap, RPC.setParams, RPC.plannerAngleReset, RPC.plannerSettings, RPC.plannerPlan]);

// A command to the mower as a call (MowBite OS, masterplan App ↔ OS): never sent again by itself and never waiting for
// the connection, a start that went out minutes later would drive off then. an answer after the time still comes to
// late for a minute (accepted after all, or why not), the call has failed by then
export const LATE_MS = 60000;

// with MowBite OS's login set, the calls that carry secrets go only in the box of a confirmation (lib/auth/login)
export function callCommand<T = unknown>(method: string, params: object, timeoutMs: number, late?: (answer: T | RpcError) => void): Promise<T> {
  if (boxNeeded(method)) return withPassword(method, () => confirmed<T>(method, params, timeoutMs));
  if (!getMqttClient().connected || notYet(JSON.stringify({method}))) return Promise.reject(new RpcError(method, 'timeout', 'offline'));
  return send<T>(method, params, timeoutMs, {late});
}

// A stop (blade off, the end of a drive) like a command, but offline it waits for the connection within its time: a stop
// that goes out late can only stop
export function callStop<T = unknown>(method: string, params: object, timeoutMs: number): Promise<T> {
  if (boxNeeded(method)) return withPassword(method, () => confirmed<T>(method, params, timeoutMs));
  return send<T>(method, params, timeoutMs);
}

// A call only this device's account may make (talking through the mower), over its own branch: like a command never
// sent again and never waiting for the connection. Only what rpc.app_methods names goes there
export async function callApp<T = unknown>(method: string, params: object, timeoutMs: number): Promise<T> {
  const via = (await appMethods())?.has(method) ? appBranch() : null;
  if (!via) throw new RpcError(method, -32601, 'Method not found');
  if (!getMqttClient().connected || notYet(JSON.stringify({method}))) throw new RpcError(method, 'timeout', 'offline');
  listenOn(via.response);
  return send<T>(method, params, timeoutMs, {via});
}

function send<T>(
  method: string,
  params: unknown[] | object,
  timeoutMs: number,
  {late, via, again}: {late?: (answer: T | RpcError) => void; via?: {request: string; response: string}; again?: boolean} = {},
): Promise<T> {
  ensureListening();
  const id = `${instance}-${nextId++}`;
  const c = getMqttClient();
  const body = JSON.stringify({jsonrpc: '2.0', method, params, id});
  // (counted in bytes only where it could matter, a short one can't be too big)
  const bytes = body.length > MAX_RPC_BYTES / 3 ? new TextEncoder().encode(body).length : body.length;
  if (bytes > MAX_RPC_BYTES) return Promise.reject(new RpcError(method, 'too_large', String(bytes)));

  const note = noteCall(method);
  const answered = new Promise<T>((resolve, reject) => {
    // with MQTT 5 the answer is asked to this client's topic alone (the connection it goes out on counts)
    const publish = () => {
      // (looked at when it goes out: the connection it waited for can be the one from away)
      // (and whether it may go in the clear: the login's state can have come meanwhile)
      const no = boxNeeded(method) ? confirmNeeded(method) : boxMissing(method) ? new RpcError(method, 'held', BOX_MISSING) : heldError(method, body);
      if (no) {
        const refused = pending.get(id);
        pending.delete(id);
        return refused?.reject(no);
      }
      note.sent();
      const own = via?.response ?? (mqtt5() ? responseTopic() : null);
      c.publish(withPrefix(via?.request ?? TOPIC.rpcRequest), body, own ? {properties: {responseTopic: withPrefix(own)}} : {});
    };
    // offline the call waits for the connection and is dropped when it times out, so a map save the app
    // reported as failed can't happen later after all. subscribed again first, the answer could beat the
    // subscription right after a reconnect
    const topics = [TOPIC.rpcResponse, ...(responseTopic() ? [responseTopic()!] : [])].map(withPrefix);
    let stopWaiting = () => {};
    const wait = () => {
      stopWaiting();
      let waiting = true;
      const look = () => {
        if (!waiting || !c.connected || notYet(body)) return;
        stopWaiting();
        // (the connection can end before the SUBACK)
        c.subscribe(topics, () => pending.has(id) && (c.connected && !notYet(body) ? publish() : wait()));
      };
      c.on('connect', look);
      // (once everybody has heard: as a connection starts, the key's wait is set right after)
      const off = onSettled(() => queueMicrotask(look));
      stopWaiting = () => {
        waiting = false;
        c.off('connect', look);
        off();
      };
    };
    const done = () => {
      clearTimeout(timer);
      stopWaiting();
      c.off('close', wait);
    };
    const timer = setTimeout(() => {
      pending.delete(id);
      done();
      reject(new RpcError(method, 'timeout', `${method} timed out`));
      if (!late) return;
      const drop = setTimeout(() => pending.delete(id), LATE_MS);
      const after = (a: T | RpcError) => {
        clearTimeout(drop);
        late(a);
      };
      pending.set(id, {method, resolve: (v) => after(v as T), reject: (e) => after(e as RpcError)});
    }, timeoutMs);

    pending.set(id, {
      method,
      resolve: (v) => {
        done();
        resolve(v as T);
      },
      reject: (e) => {
        done();
        reject(e);
      },
    });

    // (every failed try to connect again closes once more, it still goes out once)
    if (again) c.on('close', wait);
    if (c.connected && !notYet(body)) publish();
    else wait();
  });
  answered.then(
    () => note.end('ok'),
    (e: RpcError) => note.end(e.code),
  );
  return answered;
}
