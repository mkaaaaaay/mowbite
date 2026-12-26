import mqtt, {type IClientOptions, type MqttClient} from 'mqtt';
import {accessConnected, accessTurnedDown, awaitKey, connectAccess, dropAllAccess, type Access} from './auth/access';
import {AWAY_PORT, awayStore, awayTopic, homeTopic, isAwayAddress, isTailscale, mayGoAway, mowerIdOf, noteGone, noteLogin, noteReached, setAway, wentOut, whoAtFirst, whoSays, type AwayAddress, type AwayLogin} from './away';
import {toB64url} from './base64';
import {noteLink} from './callLog';
import {demoClient} from './demo/client';
import {homeConnected, homeGone, homeHolds, homeSaid, homeStore, NO_ID_MS, PLAIN_MS, SILENT_MS} from './homeMower';
import {DEMO_MOWER_ID, demoFlags} from './demo/flags';
import {expectedMower, isDemo, knownMower, noteMower, selectedMower, writeStored, WS_PORT} from './mowers';
import {isApp} from './native';
import type {OtherMower} from './settings';
import {TOPIC} from './openmower';

declare global {
  interface Window {
    // from /config.js, written by the container on start
    __MOWER_CONFIG__?: {mqttUrl?: string; mqttPrefix?: string};
  }
}

function config() {
  return typeof window === 'undefined' ? {} : (window.__MOWER_CONFIG__ ?? {});
}

// another mower picked in the app, or the one it runs on. that falls back to the host the app is
// served from, which is the mower itself when installed there
const brokerOf = (m: OtherMower) => `ws://${m.host}:${m.wsPort ?? WS_PORT}`;
function mqttUrl(): string {
  const other = selectedMower();
  if (other) return brokerOf(other);
  return config().mqttUrl || process.env.NEXT_PUBLIC_MOWER_MQTT_WS_URL || `ws://${window.location.hostname}:${WS_PORT}`;
}

// where MowBite OS answers a page it served itself over Tailscale: only on AWAY_PORT. a name without a dot can be the one at
// home or Tailscale's. null where the container or the build says where the broker is (its config.js always has mqttUrl)
let ownPage: AwayAddress | null | undefined;
function pageAddress(): AwayAddress | null {
  if (ownPage !== undefined) return ownPage;
  const host = typeof window === 'undefined' ? '' : window.location.hostname;
  const told = 'mqttUrl' in config() || !!process.env.NEXT_PUBLIC_MOWER_MQTT_WS_URL;
  const either = /^[a-z0-9-]+$/i.test(host) && host !== 'localhost';
  return (ownPage = !told && !isApp() && (isTailscale(host) || either) ? {host, wsPort: AWAY_PORT, page: true} : null);
}
// there's no way home from such a page
const awayAlways = () => !selectedMower() && !!pageAddress() && isTailscale(pageAddress()!.host);

// the second address of the mower looked at, null without one
function awayAddress(): AwayAddress | null {
  const m = selectedMower();
  if (!m) return pageAddress();
  return isAwayAddress(m.away) ? m.away : null;
}

// the host the app reaches the broker at, '' for none (the demo)
export function brokerHost(): string {
  const now = awayStore.get();
  if (now) return now.address.host;
  try {
    return new URL(mqttUrl()).hostname;
  } catch {
    return '';
  }
}

function topicPrefix(): string {
  const other = typeof window === 'undefined' ? null : selectedMower();
  return other ? (other.prefix ?? '') : (config().mqttPrefix ?? '');
}

export function withPrefix(topic: string): string {
  return topicPrefix() + topic;
}

// topic without the prefix, null if it's not one of ours
export function unprefix(topic: string): string | null {
  const prefix = topicPrefix();
  return topic.startsWith(prefix) ? topic.slice(prefix.length) : null;
}

// one shared connection for the whole app
let client: MqttClient | null = null;

export function getMqttClient(): MqttClient {
  if (!client) {
    client = isDemo() ? demoOther(demoAway(demoClient())) : connect();
    client.on('connect', () => {
      // (first who answers there: the broker sends what it kept in this order)
      if (awayStore.get() || knownMower()) client!.subscribe(withPrefix(TOPIC.authStatus));
      if (handlers.size) client!.subscribe([...handlers.keys()].map(withPrefix));
    });
    client.on('message', (full, payload, packet) => {
      const wired = unprefix(full);
      if (wired === null) return;
      const topic = onAwayPort() ? homeTopic(wired, clientAs()) : wired;
      const retained = !!packet?.retain;
      if (!heardAway(topic, payload, retained)) return;
      if (held && !NEVER_HELD.some((t) => topic.startsWith(t))) held.list.push([topic, payload, retained]);
      else deliver(topic, payload, retained);
    });
  }
  return client;
}

// MQTT 5 only on MowBite OS that said so in system.info (mqtt 5), from the next connection on, kept per mower; never on
// OpenMower. then each answer comes to rpc/response/<the client id> alone instead of to everyone on rpc/response
const mqtt5KeyOf = (url: string, prefix: string) => `mowbite.mqtt5.${url}|${prefix}`;
const mqtt5Key = () => mqtt5KeyOf(mqttUrl(), topicPrefix());
// the broker and prefix this app talks to, what's kept for the connection goes by it
export const brokerKey = () => `${mqttUrl()}|${topicPrefix()}`;
// a mower taken out of the list (rest: the ones left): what's kept for its broker goes, unless one left talks to it too
export function forgetMqtt5(m: OtherMower, rest: OtherMower[]) {
  const broker = (o: OtherMower) => `${brokerOf(o)}|${o.prefix ?? ''}`;
  if (rest.some((o) => broker(o) === broker(m))) return;
  writeStored(mqtt5KeyOf(brokerOf(m), m.prefix ?? ''), null);
  dropAllAccess(broker(m));
}
function mqtt5Stored(): boolean {
  try {
    return localStorage.getItem(mqtt5Key()) === '1';
  } catch {
    return false;
  }
}
function storeMqtt5(on: boolean) {
  try {
    if (on) localStorage.setItem(mqtt5Key(), '1');
    else localStorage.removeItem(mqtt5Key());
  } catch {
    // without storage it stays 3.1.1
  }
}

// the version the connection there is made with, 5 or 4 (3.1.1), and the one the next try takes. mqtt.js reads it from
// its options for every packet, changed only right before a try, never under a running connection
let connectedVersion = 4;
let nextVersion: 4 | 5 = 4;
export const mqtt5 = () => connectedVersion === 5;
// where this client's answers come with MQTT 5: its own client id, as MowBite OS takes it (1 to 64 of A-Za-z0-9._-).
// null for the demo mower
export function responseTopic(): string | null {
  const id = getMqttClient().options?.clientId;
  return id ? `${TOPIC.rpcResponse}/${id}` : null;
}

// this device's own branch on MowBite OS: only its account may write the request and read the answer there (the broker
// sees to it), so the mower knows who calls. the answer's address names this client. null without an access or MQTT 5
// (the demo mower has no version to tell)
export function appBranch(): {request: string; response: string} | null {
  const {username, clientId} = getMqttClient().options ?? {};
  if (!username || !clientId || !(mqtt5() || isDemo())) return null;
  const branch = `rpc/app/${username}`;
  return {request: `${branch}/request`, response: `${branch}/response/${clientId}`};
}

// what system.info told: the mower is OpenMower (no system.info) or MowBite OS with the MQTT version of its bridge.
// OpenMower over MQTT 5 goes back to 3.1.1 at once, a change on MowBite OS counts from the next connection
export function noteMqtt(said: 'openmower' | {mqtt?: number}) {
  if (!client || isDemo()) return;
  const five = said !== 'openmower' && said.mqtt === 5;
  storeMqtt5(five);
  nextVersion = five ? 5 : 4;
  // (mqtt.js connects again a second later, with 3.1.1)
  if (said === 'openmower' && connectedVersion === 5 && client.connected) client.stream.destroy();
}

// what the broker says to a login it doesn't take: 3.1.1 5, MQTT 5 0x86 or 0x87
const REFUSED = [5, 0x86, 0x87];

// the access kept for the mower this broker showed last (logged in on MowBite OS), read anew for every try: another tab
// may have logged in or out meanwhile
// (over the second address only the one its mower just proved to know, see connectProved, at home too once it could)
function accessNow(): Access | null {
  const now = awayStore.get();
  const p = proved && proved.away === !!now && proved.host === brokerHost() && Date.now() < proved.until ? proved.access : null;
  proved = null;
  if (now) return onAwayPort() ? p : null;
  const a = connectAccess(brokerKey());
  return a?.proves && a.key !== p?.key ? null : a;
}
function takeAccess(o: Pick<IClientOptions, 'username' | 'password'>) {
  const a = accessNow();
  o.username = a?.user;
  o.password = a?.key;
}
// connects again with the access kept now (logged in or out)
export function connectAgain() {
  if (!client || isDemo()) return;
  takeAccess(client.options);
  if (client.connected) client.stream.destroy();
}

// The mower proved to know this device's key (lib/auth/login): the next try goes straight back there with it. That try alone
// and soon, each connection asks anew: by then something else can be at the address
const PROVED_MS = 10000;
let proved: {away: boolean; host: string; access: Access; until: number} | null = null;
export function connectProved(access: Access) {
  const now = awayStore.get();
  if (!client || (now && (now.who !== 'known' || !onAwayPort()))) return;
  proved = {away: !!now, host: brokerHost(), access, until: Date.now() + PROVED_MS};
  reconnectHere();
}
// the connection ended to make a new one at once, over the same address first
let here = false;
export function reconnectHere() {
  if (!client) return;
  here = true;
  client.options.reconnectPeriod = AT_ONCE_MS;
  client.stream.destroy();
}
// how long mqtt.js waits before it tries again, and for a connection ended only to come back at once
const RECONNECT_MS = 1000;
const AT_ONCE_MS = 50;

const clientId = () => client?.options?.clientId ?? '';
const clientAs = () => client?.options?.username ?? clientId();
const onAwayPort = () => awayStore.get()?.address.wsPort === AWAY_PORT;
// a topic as the broker connected now has it
const onWire = (topic: string) => (onAwayPort() ? awayTopic(topic, clientAs()) : topic);

// what came over the second address before it's known who sent it, handed on once it's the mower
let early: [string, Buffer, boolean][] = [];
const EARLY_MAX = 500;
// at home the id is compared with the one kept for the mower looked at, the first one seen is kept. without one after a while
// it has none
let noId: ReturnType<typeof setTimeout> | undefined;
let stateHeard = false;
function noIdAfter(ms: number) {
  clearTimeout(noId);
  noId = setTimeout(() => homeStore.get().said === undefined && homeSaid(expectedMower(), null), ms);
}
function heardHome(topic: string, payload: Buffer) {
  if (isDemo()) return;
  if (topic === TOPIC.authStatus) {
    const id = mowerIdOf(payload.toString());
    if (!id) return;
    clearTimeout(noId);
    const expected = expectedMower();
    if (!expected.id) noteMower(id);
    homeSaid(expected, id);
  } else if (topic === TOPIC.robotState && !stateHeard) {
    stateHeard = true;
    const {who, said} = homeStore.get();
    if (said === undefined && (who === 'other' || (who === 'unsure' && !expectedMower().plain))) noIdAfter(NO_ID_MS);
  }
}
// a message may be handed on. over the second address the status of the login tells who answers there, another mower
// than the one entered is left at once
function heardAway(topic: string, payload: Buffer, retained: boolean): boolean {
  const now = awayStore.get();
  if (!now) {
    heardHome(topic, payload);
    return true;
  }
  if (topic === TOPIC.authStatus) {
    const who = whoSays(now.address, payload.toString());
    setAway({...now, who});
    noteReached();
    const waited = early;
    early = [];
    if (who === 'known') waited.forEach((m) => deliver(...m));
    if (who === 'other') client?.stream.destroy();
    return who !== 'other';
  }
  if (now.who === 'unsure' && early.length < EARLY_MAX) early.push([topic, payload, retained]);
  return now.who === 'known' || now.who === 'look';
}

// Every message and subscription of the app goes through here: over the second address only what lib/away lets out, on
// the topics MowBite OS has there, to another mower at home only what lib/homeMower does
function guard(c: MqttClient) {
  const subscribe = c.subscribe.bind(c) as (topics: string | string[], ...rest: unknown[]) => MqttClient;
  const wired = (full: string) => withPrefix(onWire(unprefix(full) ?? full));
  c.subscribe = ((topics: string | string[], ...rest: unknown[]) =>
    subscribe(!onAwayPort() ? topics : Array.isArray(topics) ? topics.map(wired) : wired(topics), ...rest)) as MqttClient['subscribe'];
  const publish = c.publish.bind(c) as (topic: string, message: string | Buffer, ...rest: unknown[]) => MqttClient;
  c.publish = ((full: string, message: string | Buffer, ...rest: unknown[]) => {
    const now = awayStore.get();
    const topic = unprefix(full);
    if (!now) return topic === null || !homeHolds(topic, message.toString()) ? publish(full, message, ...rest) : c;
    const body = message.toString();
    if (topic === null || !mayGoAway(topic, body, now.address, now.who, now.login === 'in' ? c.options.username : undefined)) return c;
    wentOut(topic, body);
    return publish(withPrefix(onWire(topic)), message, ...rest);
  }) as MqttClient['publish'];
}

// how long a try at the address at home waits while there's a second one, and one at that
const HOME_TRY_MS = 4000;
const AWAY_TRY_MS = 10000;
const awayUrl = (a: AwayAddress) => `ws://${a.host}:${a.wsPort}`;

// back home while connected from away: looked for now and then while the page is open, the connection there then ends and the
// next try goes home first
const HOME_LOOK_MS = 60000;
let looking = false;
function lookHome(c: MqttClient) {
  if (looking || !c.connected || !awayStore.get() || awayAlways() || document.visibilityState !== 'visible') return;
  looking = true;
  const ws = new WebSocket(mqttUrl(), 'mqtt');
  const done = (there: boolean) => {
    if (!looking) return;
    looking = false;
    clearTimeout(timer);
    ws.close();
    if (there && awayStore.get()) c.stream.destroy();
  };
  const timer = setTimeout(() => done(false), HOME_TRY_MS);
  ws.onopen = () => done(true);
  ws.onerror = ws.onclose = () => done(false);
}

// (window.mowbiteDemoAway: the demo mower as from away: true for a page that came from there, 'look' for one not confirmed as
// the owner's, 'app' for one entered in the app, or with its login's 'asking', 'in' or 'refused')
function demoAway(c: MqttClient): MqttClient {
  const how = demoFlags().mowbiteDemoAway;
  if (!how) return c;
  const address = {host: '10.8.0.5', wsPort: WS_PORT};
  if (how === 'look') setAway({address, who: 'look'});
  else if (how === true) setAway({address: {...address, page: true}, who: 'known'});
  else setAway({address: {...address, mowerId: DEMO_MOWER_ID}, who: 'known', login: how === 'app' ? undefined : (how as AwayLogin)});
  guard(c);
  return c;
}

// (window.mowbiteDemoOtherMower: another mower than before at the demo mower's address)
function demoOther(c: MqttClient): MqttClient {
  if (!demoFlags().mowbiteDemoOtherMower) return c;
  homeSaid({id: DEMO_MOWER_ID, plain: false}, 'demo2');
  guard(c);
  return c;
}

function connect(): MqttClient {
  if (awayAlways()) setAway({address: pageAddress()!, who: 'known'});
  nextVersion = mqtt5Stored() && !awayStore.get() ? 5 : 4;
  const access = accessNow();
  const c = mqtt.connect(mqttUrl(), {
    protocolVersion: nextVersion,
    // MowBite OS answers a login only to this id (1 to 64 of A-Za-z0-9._-), so nobody can guess it
    clientId: `mb_${toB64url(crypto.getRandomValues(new Uint8Array(16)))}`,
    ...(access && {username: access.user, password: access.key}),
    // mqtt.js tries one connection after the other, the next only once the last is gone
    reconnectPeriod: RECONNECT_MS,
    // a broker turning the connection down (CONNACK with an error, e.g. while it starts) is tried again like a lost one,
    // mqtt.js gives up on it otherwise
    reconnectOnConnackError: true,
    // a dead wifi link shows up after ~15 s instead of ~90 s with the default of 60
    keepalive: 10,
    // nothing sent while offline is kept for later: a start or go home tapped then would go out on the
    // next reconnect, maybe minutes later. rpc waits for the connection itself (lib/rpc.ts)
    queueQoSZero: false,
    // the topics are subscribed again above, once each
    resubscribe: false,
    // each try takes the address it's the turn of
    transformWsUrl: (url) => {
      const now = awayStore.get();
      return now ? awayUrl(now.address) : url;
    },
    ...(awayAddress() && {connectTimeout: awayStore.get() ? AWAY_TRY_MS : HOME_TRY_MS}),
  });
  guard(c);
  if (awayAddress()) setInterval(() => lookHome(c), HOME_LOOK_MS);
  // back from the background (app minimised, phone asleep): a page that couldn't ping for 15 s (1.5 x keepalive) has
  // been dropped by the broker, often without its socket saying so. when nothing came for that long the socket is
  // closed, mqtt.js connects again a second later instead of after the keepalive. never a connect of its own next to
  // mqtt.js's: two connections with the same client id threw each other out every 2 s (session taken over)
  let lastPacket = Date.now();
  c.on('packetreceive', () => (lastPacket = Date.now()));
  // a broker that turns MQTT 5 down (CONNACK with an error) or closes twice in a row after the CONNECT before its
  // CONNACK: 3.1.1 again, forgotten for this mower until system.info says 5 once more. a socket that didn't even open
  // is the network, it doesn't count
  let opened = false;
  let acked = false;
  let shut = 0;
  // each try makes a new socket right after 'reconnect', the first one is there already
  const watchSocket = () => {
    const socket = (c.stream as unknown as {socket?: WebSocket} | undefined)?.socket;
    opened = !socket || socket.readyState === WebSocket.OPEN;
    socket?.addEventListener('open', () => (opened = true));
  };
  watchSocket();
  c.on('reconnect', () => {
    // (MQTT 5 only at home, what's kept about it is about the broker there)
    c.options.protocolVersion = awayStore.get() ? 4 : nextVersion;
    c.options.reconnectPeriod = RECONNECT_MS;
    takeAccess(c.options);
    queueMicrotask(watchSocket);
  });
  const back = () => {
    storeMqtt5(false);
    nextVersion = 4;
    shut = 0;
  };
  c.on('connect', () => {
    noteLink(true);
    connectedVersion = c.options.protocolVersion ?? 4;
    acked = true;
    shut = 0;
    noteReached();
    stateHeard = false;
    if (!awayStore.get()) {
      homeConnected(expectedMower());
      const {who} = homeStore.get();
      if (who !== 'known') noIdAfter(who === 'unsure' && expectedMower().plain ? PLAIN_MS : SILENT_MS);
    }
    accessConnected(c.options.password ? String(c.options.password) : null);
    awaitKey(!awayStore.get() && !c.options.password && !!connectAccess(brokerKey())?.proves);
    if (c.options.password) noteLogin('in');
  });
  c.on('error', (e) => {
    // turned down with this device's access: the next tries go without it, the status then tells whose (lib/auth/access)
    const refused = !acked && 'code' in e && REFUSED.includes(e.code as number);
    if (refused && c.options.password) {
      accessTurnedDown(String(c.options.password));
      c.options.username = c.options.password = undefined;
      return;
    }
    if (c.options.protocolVersion !== 5 || nextVersion !== 5 || acked || !('code' in e) || typeof e.code !== 'number' || e.code <= 0) return;
    // (mqtt.js tries again a second later, with 3.1.1 then)
    back();
  });
  c.on('close', () => {
    if (opened && !acked && c.options.protocolVersion === 5 && nextVersion === 5 && ++shut >= 2) back();
    // nothing there at one address: the next try at the other. a mower that answers at home, though it turns the login
    // down, and one connected before is tried at home first, one that comes back at once where it is
    const second = awayAddress();
    early = [];
    clearTimeout(noId);
    awaitKey(false);
    homeGone(expectedMower());
    noteLink(false);
    noteGone();
    setAway(second && (awayAlways() || (here && !!awayStore.get()) || (!opened && !awayStore.get())) ? {address: second, who: whoAtFirst(second)} : null);
    if (second) c.options.connectTimeout = awayStore.get() ? AWAY_TRY_MS : HOME_TRY_MS;
    opened = acked = here = false;
  });
  document.addEventListener('visibilitychange', () => {
    lookHome(c);
    if (document.visibilityState !== 'visible' || !c.connected || Date.now() - lastPacket < 15000) return;
    lastPacket = Date.now();
    c.stream.destroy();
  });
  return c;
}

// One listener for the whole app hands each message to whoever asked for its topic (without the prefix, + for one
// level). Every topic is subscribed once, and again after a reconnect. The subscriptions stay when the last one
// stops listening, retained topics like the map wouldn't come again otherwise.
// retained: the one the broker kept, sent after subscribing, not one sent now
export type TopicHandler = (payload: Buffer, topic: string, retained: boolean) => void;
const handlers = new Map<string, Set<TopicHandler>>();

function deliver(topic: string, payload: Buffer, retained: boolean) {
  for (const [t, set] of handlers) if (t === topic || matches(t, topic)) set.forEach((h) => h(payload, topic, retained));
}

// While another page is being drawn the messages wait, at most ms, and come in one go once it's there (passMessages).
// Each one draws what's open again at once, and react starts the new page over then: a page with the garden's map
// would only be drawn once its time ran out. An rpc's answer doesn't wait, its call would time out meanwhile; the
// state, the actions and the events don't either, buttons and the emergency stop go by them
const NEVER_HELD = [TOPIC.rpcResponse, TOPIC.robotState, TOPIC.actions, TOPIC.events, TOPIC.authStatus, TOPIC.authResponse];
let held: {list: [string, Buffer, boolean][]; timer: ReturnType<typeof setTimeout>} | null = null;

export function holdMessages(ms = 10000) {
  if (held) clearTimeout(held.timer);
  held = {list: held?.list ?? [], timer: setTimeout(passMessages, ms)};
}

export function passMessages() {
  const h = held;
  if (!h) return;
  clearTimeout(h.timer);
  held = null;
  for (const [topic, payload, retained] of h.list) deliver(topic, payload, retained);
}

const matches = (pattern: string, topic: string) => {
  if (!pattern.includes('+')) return false;
  const p = pattern.split('/');
  const t = topic.split('/');
  return p.length === t.length && p.every((part, i) => part === '+' || part === t[i]);
};

export function onTopic(topic: string, handler: TopicHandler): () => void {
  const c = getMqttClient();
  let set = handlers.get(topic);
  if (!set) {
    handlers.set(topic, (set = new Set()));
    // offline the connect above does it
    if (c.connected) c.subscribe(withPrefix(topic));
  }
  set.add(handler);
  return () => set.delete(handler);
}

// A topic's latest value kept for the whole time the app runs, for useSyncExternalStore. Retained topics (map,
// actions) only come once per subscription, so a page that opens later still needs what came before. parse gets
// the previous value too, for topics with + that build one value from many messages
export function topicStore<T>(topic: string, initial: T, parse: (payload: Buffer, prev: T, topic: string) => T) {
  let value = initial;
  let started = false;
  const listeners = new Set<() => void>();
  // keeps from here on, before a page reads it: for a retained topic something else listens for too, the one message
  // goes to those listening when the topic is first asked for
  const start = () => {
    if (started) return;
    started = true;
    onTopic(topic, (payload, t) => {
      try {
        value = parse(payload, value, t);
      } catch {
        return; // malformed payload
      }
      listeners.forEach((l) => l());
    });
  };
  return {
    start,
    subscribe(listener: () => void) {
      start();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get: () => value,
    initial: () => initial,
    // a value that came another way, an answer with the same content
    set(v: T) {
      value = v;
      listeners.forEach((l) => l());
    },
  };
}

