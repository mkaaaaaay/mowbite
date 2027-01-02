import {withPassword} from './auth/ask';
import {confirmed, confirmedUntil, loginOn} from './auth/login';
import {systemInfo} from './mowerOs';
import {apiBase, keptOs, mowerFetch} from './mowers';
import {ALARM_REPORTS_API, NOTIFY_OFFERED_API, RPC} from './openmower';
import {callCommand, callRpc, methodsUnknown, rpcMethods, RpcError} from './rpc';
import {sha256Js} from './sha256';
import {bareUrl} from './text';
import {containerFetch} from './updates';

// Push messages through ntfy, sent by the mower when it needs someone: to a topic, and to the phones signed up in
// MowBite's app (their UnifiedPush address, lib/push.ts). The container (docker/notify.sh) keeps the settings as lines
// (notify.cgi), MowBite OS over notify.*. The token is never handed back, only that there is one.

// on: picked from the start; since: the api of MowBite OS that has it
export const NOTIFY_EVENTS = [
  {key: 'emergency', label: 'Emergency stop', on: true},
  // MowBite OS from api 94: the theft alarm, at any hour
  {key: 'alarm', label: 'Alarm: mower moved or carried away', on: true, since: 94},
  {key: 'dock_failed', label: 'Docking given up', on: true},
  {key: 'undock_failed', label: "Didn't get out of the dock", on: true},
  {key: 'nav_error', label: 'Navigation error, waiting', on: true},
  {key: 'spinup', label: "Mow motor didn't start", on: true},
  {key: 'standstill', label: "Standing still for 10 min, not charging", on: true},
  // MowBite OS only: it says why it doesn't mow
  {key: 'refused', label: "Mowing refused, the map doesn't fit", on: true},
  {key: 'done', label: 'Done mowing', on: false},
  {key: 'rain', label: 'Going home because of rain', on: false},
  {key: 'battery', label: 'Going home to charge', on: false},
  // MowBite OS only
  {key: 'dark', label: 'Going home at sunset', on: false},
  {key: 'maintenance', label: 'Maintenance due (blades, cleaning)', on: true},
  {key: 'schedule_skipped', label: "A scheduled start didn't happen", on: false},
  // MowBite OS with a modem (api 98), on from the start
  {key: 'data_limit', label: 'Data limit almost or fully used', on: true, since: 98},
] as const;
export type NotifyEvent = (typeof NOTIFY_EVENTS)[number]['key'];

export const DEFAULT_SERVER = 'https://ntfy.sh';

// whether the phone with this address is among those signed up
export const signedUp = (pushes: string[], address: string) =>
  pushes.includes(address) || pushes.includes(sha256Js(new TextEncoder().encode(address)).slice(0, 16));

export interface NotifyConfig {
  // switched off, everything else stays as it is
  enabled: boolean;
  server: string;
  topic: string;
  // a new token to keep, '-' drops the one there is, empty keeps it
  token: string;
  hasToken: boolean;
  lang: 'de' | 'en';
  name: string;
  // where MowBite is, for the button in the message and a tap on it
  url: string;
  events: NotifyEvent[];
  // minutes between reminders while the mower can't get on by itself, 0: none
  remind: number;
  // seconds an emergency stop has to last before it's told: a bumper touched while docking clears itself
  emergencyWait: number;
  // until when reminders are snoozed (unix seconds), 0: not
  snooze: number;
  // the phones signed up in the app, kept by the container (a save doesn't send them): the start of their address's
  // sha256 (16 hex), from an older container and MowBite OS the address itself
  pushes: string[];
  // saved on the mower before: without, it sends nothing (no events picked), also to a phone signed up
  stored: boolean;
  // what MowBite OS with its login set holds back without a confirmation: whether there's a topic, how many phones and,
  // from api 98, SMS numbers
  hidden?: {topic: boolean; pushes: number; sms?: number; telegram?: boolean};
  // the events of MowBite OS the app doesn't offer (a newer OS's), sent back as they are so a save keeps them
  more?: string[];
  // the numbers MowBite OS sends SMS to, kept apart like the phones (notify.sms_add/_remove)
  sms?: SmsNumber[];
  // those of pushes that get the reports of an alarm, and the user's bot at Telegram (api 158)
  sealed?: string[];
  telegram?: Telegram | null;
}

// who the bot writes to, null until someone opened its link, and until when it waits for that (unix s)
export interface Telegram {
  bot: string;
  chat: string | null;
  until: number | null;
}

// a number for SMS through the modem of a mower with MowBite OS; quiet: no SMS then, but of an emergency or alarm
export interface SmsNumber {
  number: string;
  name: string;
  events: string[];
  quiet: {from: string; to: string} | null;
  // gets the position of an alarm
  owner: boolean;
}
// at most this many, + and the country code with 7 to 15 digits
export const SMS_MAX = 5;
export const smsNumber = (typed: string) => typed.replace(/[\s()/-]/g, '');
export const validSmsNumber = (n: string) => /^\+[1-9][0-9]{6,14}$/.test(n);

export const defaultNotify = (lang: 'de' | 'en', url: string, name = ''): NotifyConfig => ({
  enabled: true,
  server: DEFAULT_SERVER,
  topic: '',
  token: '',
  hasToken: false,
  lang,
  name,
  url,
  events: NOTIFY_EVENTS.filter((e) => e.on).map((e) => e.key),
  remind: 30,
  emergencyWait: 10,
  snooze: 0,
  pushes: [],
  stored: false,
});

// with the mower's own address, for settings saved before while looking at it from another mower's page (they took
// that page's)
export function withMowerUrl(c: NotifyConfig, url: string, page: string): NotifyConfig {
  return url !== page && bareUrl(c.url) === page ? {...c, url} : c;
}

// what the switch shows: off too without anywhere to send to, a topic, a phone, an SMS number or a chat. those held back
// by the login count as there
export const notifyOn = (c: NotifyConfig) =>
  c.enabled &&
  [c.topic, c.pushes.length, c.sms?.length, c.telegram?.chat, c.hidden?.topic, c.hidden?.pushes, c.hidden?.sms, c.hidden?.telegram].some(Boolean);

const KNOWN = new Set<string>(NOTIFY_EVENTS.map((e) => e.key));

export function parseNotify(text: string, fallback: NotifyConfig): NotifyConfig {
  const c: NotifyConfig = {...fallback, topic: '', token: '', hasToken: false, snooze: 0, pushes: []};
  let events: NotifyEvent[] | null = null;
  let named = false;
  for (const line of text.split('\n')) {
    const at = line.indexOf(' ');
    if (at < 0) continue;
    const key = line.slice(0, at);
    const value = line.slice(at + 1).trim();
    if (key === 'enabled') c.enabled = value !== '0';
    else if (key === 'server') c.server = value;
    else if (key === 'topic') c.topic = value;
    else if (key === 'token') c.hasToken = value === 'set';
    else if (key === 'lang' && (value === 'de' || value === 'en')) c.lang = value;
    else if (key === 'name') {
      c.name = value;
      named = true;
    } else if (key === 'url') c.url = value;
    else if (key === 'events') events = value.split(',').filter((e): e is NotifyEvent => KNOWN.has(e));
    else if (key === 'remind') c.remind = Number(value) || 0;
    else if (key === 'emergency_wait') c.emergencyWait = Number(value) || 0;
    else if (key === 'snooze') c.snooze = Number(value) || 0;
    else if (key === 'push') c.pushes.push(value);
  }
  // saved once, an empty list is what was picked
  c.stored = !!events;
  if (events) c.events = events;
  else if (c.topic) c.events = [];
  // an empty name has no line
  if (events && !named) c.name = '';
  return c;
}

// what notify.cgi takes, a setting that doesn't fit turns the whole save down. none picked is "-", a token "-" drops
// the one there is
export function serializeNotify(c: NotifyConfig): string {
  const o = toOs(c);
  return [
    `enabled ${o.enabled ? 1 : 0}`,
    `server ${o.server}`,
    o.topic && `topic ${o.topic}`,
    c.token && `token ${c.token.trim()}`,
    `lang ${o.lang}`,
    o.name && `name ${o.name}`,
    o.url && `url ${o.url}`,
    `events ${o.events.join(',') || '-'}`,
    `remind ${o.remind}`,
    `emergency_wait ${o.emergency_wait}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// ntfy topics: letters, digits, - and _. on ntfy.sh anyone who knows one can read along, so a long random one
export function randomTopic(): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return 'mowbite-' + Array.from(bytes, (b) => b.toString(36).padStart(2, '0').slice(-2)).join('');
}

export const validTopic = (t: string) => /^[A-Za-z0-9_-]{1,64}$/.test(t);
export const validServer = (s: string) => /^https?:\/\/[A-Za-z0-9.:/_-]{1,200}$/.test(s.trim());
// a bearer token as notify.cgi takes it, ntfy's own are tk_ and letters
export const validToken = (t: string) => /^[A-Za-z0-9._~+/=-]{1,200}$/.test(t.trim());

// where a topic opens: in ntfy's Android app, which subscribes to it (docs.ntfy.sh/subscribe/phone), and in a browser.
// null for a server with a path, an ntfy:// link has no place for one
export function topicLinks(server: string, topic: string): {app: string; web: string} | null {
  const m = bareUrl(server).match(/^(https?):\/\/([A-Za-z0-9.:_-]+)$/);
  return m && validTopic(topic) ? {app: `ntfy://${m[2]}/${topic}${m[1] === 'http' ? '?secure=false' : ''}`, web: `${m[0]}/${topic}`} : null;
}

// a setting notify.cgi turned down (400): its key, e.g. token or url
export class NotifyRejected extends Error {
  constructor(readonly key: string) {
    super(`notify: bad ${key}`);
  }
}

const endpoint = (base = apiBase()) => base + '/cgi-bin/notify';

// MowBite OS from api 26 (notify.get), the selected mower only (base undefined or its own): rpc goes to that one
export const notifyOnOs = async (base?: string) => (base === undefined || base === apiBase()) && !!(await rpcMethods())?.has(RPC.notifyGet);
// the same for a call with a secret: before rpc.methods answered it isn't known, and the container's way would send it
// in the clear to a mower that may have the login; the same for one known to run MowBite OS whose list lacks notify.get
async function notifyOnOsSure(base?: string) {
  if (await notifyOnOs(base)) return true;
  if (base === undefined || base === apiBase()) {
    if (methodsUnknown()) throw new RpcError(RPC.methods, 'timeout', 'rpc.methods unanswered');
    if (keptOs()) throw new RpcError(RPC.notifyGet, -32601, 'notify.get not offered');
  }
  return false;
}

// what notify.get and the other notify.* answer
export interface OsNotify {
  enabled: boolean;
  server: string;
  // both only with the login open or in the box of a confirmation, else has_topic and push_count
  topic?: string;
  lang: 'de' | 'en';
  name: string;
  url: string;
  events: string[];
  remind: number;
  emergency_wait: number;
  has_token: boolean;
  pushes?: string[];
  sms?: SmsNumber[];
  has_topic?: boolean;
  push_count?: number;
  sms_count?: number;
  sealed?: string[];
  telegram?: Telegram | null;
  has_telegram?: boolean;
  snooze: number;
  stored: boolean;
}

// never saved: what's shown is the fallback, with what the OS keeps apart from the settings
export function fromOs(r: OsNotify, fallback: NotifyConfig): NotifyConfig {
  const hidden =
    r.topic === undefined || r.pushes === undefined || (!r.topic && r.has_topic)
      ? {
          topic: !!r.has_topic,
          pushes: r.push_count ?? 0,
          ...(r.sms_count === undefined ? {} : {sms: r.sms_count}),
          ...(r.has_telegram === undefined ? {} : {telegram: r.has_telegram}),
        }
      : undefined;
  const more = r.events.filter((e) => !KNOWN.has(e));
  const kept = {
    token: '',
    hasToken: r.has_token,
    snooze: r.snooze,
    pushes: r.pushes ?? [],
    stored: r.stored,
    hidden,
    ...(more.length ? {more} : {}),
    ...(Array.isArray(r.sms) ? {sms: r.sms} : {}),
    ...(Array.isArray(r.sealed) ? {sealed: r.sealed} : {}),
    ...(r.telegram === undefined ? {} : {telegram: r.telegram}),
  };
  if (!r.stored) return {...fallback, ...kept};
  return {
    ...kept,
    enabled: r.enabled,
    server: r.server,
    topic: r.topic ?? '',
    lang: r.lang,
    name: r.name,
    url: r.url,
    events: r.events.filter((e): e is NotifyEvent => KNOWN.has(e)),
    remind: r.remind,
    emergencyWait: r.emergency_wait,
  };
}

// notify.set's change: the token only when one was typed, '' drops it. the name without quotes and backslashes.
// api: MowBite OS's, it takes only the events it has, and from NOTIFY_OFFERED_API the list of those the app offers
export function toOs(c: NotifyConfig, api?: number) {
  const has = (key: string) => api === undefined || !NOTIFY_EVENTS.some((e) => e.key === key && 'since' in e && e.since > api);
  return {
    enabled: c.enabled,
    server: bareUrl(c.server) || DEFAULT_SERVER,
    topic: c.topic.trim(),
    lang: c.lang,
    name: c.name.replace(/["\\\n\r]/g, '').trim().slice(0, 40),
    url: bareUrl(c.url),
    events: [...c.events.filter(has), ...(c.more ?? [])],
    remind: Math.max(0, Math.round(c.remind)),
    emergency_wait: Math.max(0, Math.round(c.emergencyWait)),
    ...(c.token ? {token: c.token === '-' ? '' : c.token.trim()} : {}),
    ...(api !== undefined && api >= NOTIFY_OFFERED_API ? {offered: NOTIFY_EVENTS.map((e) => e.key).filter(has)} : {}),
  };
}

// with the login set the topic and the phones come only in the box: read there while a confirmation runs
async function osNotify(): Promise<OsNotify> {
  const inBox = confirmedUntil() ? await confirmed<OsNotify>(RPC.notifyGet, {}).catch(() => null) : null;
  return inBox ?? callRpc<OsNotify>(RPC.notifyGet);
}

// null: not served by the container (the dev server, an older container) nor by MowBite OS, no push messages then.
// undefined: the mower didn't answer
export async function loadNotify(fallback: NotifyConfig): Promise<NotifyConfig | null | undefined> {
  if (await notifyOnOs()) return osNotify().then((r) => fromOs(r, fallback), () => undefined);
  let res: Response | null;
  try {
    res = await containerFetch(endpoint(), {cache: 'no-store'});
  } catch {
    return undefined;
  }
  if (!res) return null;
  if (res.status >= 500) return undefined;
  if (!res.ok || !res.headers.get('content-type')?.includes('text/plain')) return null;
  return parseNotify(await res.text(), fallback);
}

// jobs one after another: a load and save of one switch must not run between those of another or of Save
export function serialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const done = tail.then(job);
    tail = done.catch(() => undefined);
    return done;
  };
}

export async function saveNotify(c: NotifyConfig): Promise<NotifyConfig> {
  if (await notifyOnOsSure()) {
    // a topic held back stays: read in the box (the save needs the confirmation anyway) instead of sent empty
    const topic = c.hidden?.topic && !c.topic.trim() ? (await withPassword(RPC.notifySet, () => confirmed<OsNotify>(RPC.notifyGet, {}))).topic : undefined;
    return fromOs(await callRpc<OsNotify>(RPC.notifySet, toOs({...c, topic: topic ?? c.topic}, (await systemInfo())?.api)), c);
  }
  const res = await mowerFetch(endpoint(), {method: 'POST', body: serializeNotify(c)});
  if (res.status === 400) throw new NotifyRejected((await res.text()).trim().replace(/^bad /, ''));
  if (!res.ok) throw new Error(`notify ${res.status}`);
  return parseNotify(await res.text(), c);
}

// a change worked out from what the mower has at that moment
export type NotifyChange = (there: NotifyConfig) => Partial<NotifyConfig>;

// the password is needed and wasn't asked for
export class PasswordNeeded extends Error {}

// read afresh, changed and saved: what another device changed stays. held back by the login, the password comes before
// the reading that counts. without a full answer nothing is changed. ask: false changes nothing where it needs the
// password
export async function changeNotify(
  read: () => ReturnType<typeof loadNotify>,
  change: NotifyChange,
  ask = true,
): Promise<{there: NotifyConfig; now: NotifyConfig}> {
  if (!ask && loginOn() && !confirmedUntil()) throw new PasswordNeeded();
  let there = await read();
  if (there?.hidden) there = await withPassword(RPC.notifySet, read);
  if (!there || there.hidden) throw new RpcError(RPC.notifyGet, 'timeout', 'no answer');
  return {there, now: await saveNotify({...there, ...change(there)})};
}

// the switch turned on by hand, the only time a topic is made: whoever knows it reads along, one there is stays
export const turnedOn: NotifyChange = (there) => ({enabled: true, ...(there.topic || there.hidden ? {} : {topic: randomTopic()})});

// another device changed the server a token was typed for
export class ServerMoved extends Error {}

// the server and token fields as typed, saved together: a token only goes to the server shown beside it. null: nothing
// new in them
export function accessChange(shown: NotifyConfig, typed: {server?: string; token?: string}): {wrong: 'server' | 'token'} | {change: NotifyChange} | null {
  const {server = shown.server} = typed;
  const token = typed.token?.trim();
  const moved = bareUrl(server) !== bareUrl(shown.server);
  if (!moved && !token) return null;
  if (moved && !validServer(server)) return {wrong: 'server'};
  if (token && !validToken(token)) return {wrong: 'token'};
  return {
    change: (there) => {
      if (!moved && bareUrl(there.server) !== bareUrl(shown.server)) throw new ServerMoved();
      return {...(moved ? {server} : {}), ...(token ? {token} : {})};
    },
  };
}

// notify.test, to all or to one phone (its address in the box while the login is on), with the container's word for
// nowhere to send it
async function osTest(params: {address?: string; channel?: 'telegram'}, none: string): Promise<string> {
  const {result} = await (params.address && loginOn()
    ? withPassword(RPC.notifyTest, () => confirmed<{result: string}>(RPC.notifyTest, params))
    : callRpc<{result: string}>(RPC.notifyTest, params));
  return result === 'no_target' ? none : result;
}

// sends a test message with what's saved, to the topic and the phones: 'sent', 'failed' or 'no topic' (neither)
export async function testNotify(): Promise<string> {
  if (await notifyOnOs()) return osTest({}, 'no topic');
  const res = await mowerFetch(`${endpoint()}?test`, {method: 'POST'});
  return (await res.text()).trim();
}

// a phone's UnifiedPush address on the mower, it sends there too from now on (a few per mower, the oldest goes)
// to the selected mower, or the one at base. key: the phone's for the reports of an alarm, only where reportsOnOs
export async function addPush(address: string, base?: string, key?: string): Promise<void> {
  if (await notifyOnOsSure(base)) return void (await callRpc(RPC.notifyPushAdd, {address, ...(key && {key})}));
  const res = await mowerFetch(`${endpoint(base)}?push-add`, {method: 'POST', body: address});
  const r = (await res.text()).trim();
  if (!res.ok || r !== 'ok') throw new Error(r || `notify ${res.status}`);
}

// whether the mower sends reports of an alarm to phones with a key, the selected one only
export const reportsOnOs = async (base?: string) => (await notifyOnOs(base)) && ((await systemInfo())?.api ?? 0) >= ALARM_REPORTS_API;

// the bot with the token from BotFather: its link opens the chat on a phone. until: how long the mower waits for that
export const beginTelegram = (token: string) => callCommand<{bot: string; link: string; until: number}>(RPC.notifyTelegramBegin, {token: token.trim()}, 30000);
export const removeTelegram = () => callCommand(RPC.notifyTelegramRemove, {}, 10000);
export const testTelegram = () => osTest({channel: 'telegram'}, 'no chat');

export async function removePush(address: string, base?: string): Promise<void> {
  if (await notifyOnOsSure(base)) return void (await callRpc(RPC.notifyPushRemove, {address}));
  await mowerFetch(`${endpoint(base)}?push-remove`, {method: 'POST', body: address});
}

// an SMS number with its settings, a number already there gets them
export const addSms = (n: SmsNumber) => callRpc(RPC.notifySmsAdd, n);
export const removeSms = (number: string) => callRpc(RPC.notifySmsRemove, {number});

// a test to one phone signed up: 'sent', 'failed' or 'not signed up'
export async function testPush(address: string): Promise<string> {
  if (await notifyOnOsSure()) return osTest({address}, 'not signed up');
  const res = await mowerFetch(`${endpoint()}?push-test`, {method: 'POST', body: address});
  return (await res.text()).trim();
}

// no reminders for this many seconds (a day at most), 0 lifts it
export async function snoozeNotify(seconds: number): Promise<void> {
  const s = Math.min(86400, Math.max(0, Math.round(seconds)));
  if (await notifyOnOs()) return void (await callRpc(RPC.notifySnooze, {seconds: s}));
  await mowerFetch(`${endpoint()}?snooze=${s}`, {method: 'POST'});
}

export interface NotifyLog {
  t: number;
  sent: boolean;
  title: string;
}

export async function notifyLog(): Promise<NotifyLog[]> {
  try {
    if (await notifyOnOs()) return await callRpc<NotifyLog[]>(RPC.notifyLog, {limit: 50});
    const res = await containerFetch(`${endpoint()}?log`, {cache: 'no-store'});
    if (!res?.ok) return [];
    return (await res.text())
      .split('\n')
      .map((l) => l.match(/^(\d+) (sent|failed) ?(.*)$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => ({t: Number(m[1]), sent: m[2] === 'sent', title: m[3]}))
      .reverse();
  } catch {
    return [];
  }
}
