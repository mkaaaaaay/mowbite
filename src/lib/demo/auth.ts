import {accessTurnedDown, connectAccess} from '../auth/access';
import {boxKeys, deviceName, grantMac, keyHash, open, seal} from '../auth/box';
import {IN_BOX, IN_BOX_IF_NAMED} from '../auth/login';
import {element, kdfOk, mowerProof, newVerifier, sameBytes, type Kdf} from '../auth/srp';
import {fromB64url, fromBase64, toB64url} from '../base64';
import {brokerKey} from '../mqttClient';
import {sha256} from '@noble/hashes/sha2.js';
import {DEFAULT_SERVER, NOTIFY_EVENTS, SMS_MAX, validSmsNumber, type SmsNumber, type Telegram} from '../notify';
import {RPC, TOPIC} from '../openmower';
import {DEMO_MOWER_ID, demoFlags} from './flags';

// MowBite OS's login (FP56) for the click tests, the mower's side of lib/auth/login: its status, the window opened by a
// press of On/OK, SRP, the accounts, the box of a confirmation and notify.* with the topic held back. Switched on before
// the page loads (window.mowbiteDemoLogin: true or 'open', 'unset', 'set'; 'set' with DEMO_PASSWORD). Simpler than the
// mower: the broker's rights only on the session topics, an account taken back turns this page's key down at once
// instead of at the next connection, and the throttle's numbers are the demo's own

export const DEMO_PASSWORD = 'demo password';
// the commit of the demo's other device (hooks.other)
const OTHER_COMMIT = 'other-device-commit-0000000000000000000000A';
const REQUEST_S = 120;
const WINDOW_S = 600;
const CONFIRM_S = 300;
const START_S = 60;
const ACCOUNTS = 32;
const REQUESTS_PER_HOUR = 3;
const TRIES = 5;
const WAIT_S = 30;
// how long arming and disarming take the demo (the mower up to 30 s)
const BUSY_MS = 1500;

type State = 'open' | 'unset' | 'set';
interface Account {
  id: string;
  kind: 'device' | 'ha';
  name: string;
  created: number;
  key_hash: string;
  last_seen: number | null;
}
interface Verifier {
  salt: string;
  verifier: string;
  kdf: Kdf;
}
type Proof = ReturnType<typeof mowerProof>;
type Params = Record<string, unknown>;

// a refusal as MowBite OS gives it: data.reason, now and what else belongs to it
class Refused extends Error {
  readonly data: Params;
  constructor(
    readonly reason: string,
    data: Params = {},
    readonly code = -32600,
  ) {
    super(reason.toLowerCase().replace(/_/g, ' '));
    this.data = {...data, reason};
  }
}
const invalid = () => new Refused('INVALID', {}, -32602);

const nowS = () => Math.floor(Date.now() / 1000);
const random = (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes));
const ABC = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newId = () => Array.from(random(10), (b) => ABC[b % ABC.length]).join('');
const userOf = (a: Pick<Account, 'id' | 'kind'>) => `${a.kind === 'ha' ? 'ha' : 'd'}-${a.id}`;
// the broker's line for a key: $7$1$<salt 12 bytes>$<64 bytes>, standard base64
const COMMIT = /^[A-Za-z0-9_-]{43}$/;
const KEY_HASH = /^\$7\$1\$[A-Za-z0-9+/]{16}\$[A-Za-z0-9+/]{86}==$/;

// bytes off the wire, INVALID when they aren't base64url
function bytes(v: unknown) {
  try {
    return fromB64url(v as string);
  } catch {
    throw invalid();
  }
}

// what auth.set_password and auth.change_password take: v of 256 bytes in 2..N-1, a salt of 16 to 64 bytes, the costs
function checkedVerifier(p: Params): Verifier {
  const {salt, verifier, kdf} = p;
  if (typeof salt !== 'string' || typeof verifier !== 'string' || !kdfOk(kdf)) throw invalid();
  const s = bytes(salt).length;
  let v: bigint;
  try {
    v = element(verifier);
  } catch {
    throw invalid();
  }
  if (s < 16 || s > 64 || v < BigInt(2)) throw invalid();
  return {salt, verifier, kdf};
}

// the demo's push messages on MowBite OS: a topic set, no phone
const BOT = 'demo_mower_bot';
const NOTIFY = {
  enabled: true,
  server: DEFAULT_SERVER,
  topic: 'mowbite-demo-k3v8q2',
  lang: 'en',
  name: 'Demo',
  url: '',
  events: NOTIFY_EVENTS.map((e) => e.key) as string[],
  remind: 0,
  emergency_wait: 0,
  has_token: false,
  pushes: [] as string[],
  // only with a modem (window.mowbiteDemoCellular)
  sms: [{number: '+4915123456789', name: 'Anna', events: ['emergency', 'alarm'], quiet: null, owner: true}] as SmsNumber[],
  // the phones with a key for the reports of an alarm, and the bot at Telegram
  sealed: [] as string[],
  telegram: null as Telegram | null,
  snooze: 0,
  stored: true,
};

export interface DemoLogin {
  // a press of On/OK at the mower: opens the window while one is asked for (true), closes an open one
  press(): boolean;
  // another device on the network: asks for the window with a commit of its own (the reason it's turned down with, or
  // null), or sets a password in a window it got
  other(does: 'ask' | 'set'): string | null;
  // another device takes back the account of this name
  revoke(name: string): void;
  // so many more devices signed in, one more day not seen each, the first unseen of them not since the mower's restart
  fill(n: number, unseen?: number): void;
  inspect(): {state: State; accounts: {user: string; name: string; kind: string}[]; request: number | null; window: number | null};
}

export interface LoginWorld {
  // at rest: idle, a latched emergency stop or not
  atRest: () => boolean;
  note: (...events: ({type: string} & Params)[]) => void;
  // the mower's other methods, for the calls in the box
  call: (method: string, params: unknown) => unknown;
}

export function demoLogin(deliver: (topic: string, text: string) => void, world: LoginWorld) {
  const start = demoFlags().mowbiteDemoLogin;
  let state: State = start === 'set' || start === 'unset' ? start : 'open';
  let verifier: Verifier | Promise<Verifier> | null = state === 'set' ? newVerifier(DEMO_PASSWORD) : null;
  let busy: 'arming' | 'disarming' | null = null;
  // commit: whose it is, the hash of a secret only that device has
  let request: {until: number; commit: string} | null = null;
  let window: {until: number; proof: 'button'; commit: string} | null = null;
  // how the last window ended, null from the next one's opening on
  let closed: {reason: 'key' | 'expired' | 'used'; t: number} | null = null;
  let failure: {reason: string; message: string; t: number} | null = null;
  let asked: number[] = [];
  const accounts = new Map<string, Account>();
  // the anteroom's bucket for all who aren't signed in, the confirmations' one per account
  const buckets = new Map<string, {fails: number; until: number}>();
  const starts = new Map<string, {proof: Proof; expires: number; user?: string}>();
  const confirmations = new Map<string, {user: string; keys: ReturnType<typeof boxKeys>; until: number; n: number}>();
  let notify = {...NOTIFY, pushes: [...NOTIFY.pushes], sms: demoFlags().mowbiteDemoCellular ? NOTIFY.sms : []};

  const tone = demoFlags().mowbiteDemoLoginTone;
  // window.mowbiteDemoOldHost: a MowBite Host from before the code of the alarm and Telegram
  const boxed = [...IN_BOX, ...(demoFlags().mowbiteDemoOldHost ? [] : IN_BOX_IF_NAMED)];
  const status = () => ({
    schema: 1,
    mower_id: DEMO_MOWER_ID,
    name: 'Demo',
    state,
    busy,
    request,
    window,
    closed,
    retry_at: waitUntil('') || null,
    failure,
    ...(state === 'open' && {clients: 0}),
    // like the OS: what gets AUTH_CONFIRM_NEEDED outside the box once set
    confirm: boxed.filter((m) => !m.startsWith('auth.')),
    // whether it plays its tones for a request (api 92), as window.mowbiteDemoLoginTone says (true or false); without it
    // the field is missing as from an older OS
    ...(typeof tone === 'boolean' && {tone}),
    srp: {group: 'rfc5054-2048', hash: 'sha256'},
    t: nowS(),
  });
  let said = JSON.stringify(status());
  const publish = () => deliver(TOPIC.authStatus, (said = JSON.stringify(status())));
  // the status again when a time in it runs out
  const at = (t: number, then: () => void) => setTimeout(then, Math.max(0, t - Date.now() / 1000) * 1000 + 20);

  function waitUntil(bucket: string) {
    const b = buckets.get(bucket);
    return b && b.until > nowS() ? b.until : 0;
  }
  function throttled(bucket: string) {
    const until = waitUntil(bucket);
    if (until) throw new Refused('AUTH_THROTTLED', {retry_at: until});
  }
  function failed(bucket: string) {
    const b = buckets.get(bucket) ?? {fails: 0, until: 0};
    b.fails++;
    if (b.fails >= TRIES) {
      b.until = nowS() + WAIT_S;
      if (!bucket) at(b.until, publish);
    }
    buckets.set(bucket, b);
    if (!bucket) publish();
  }

  // the account this page is connected with, as the broker took it: only it may write to its session topic
  function connected(): string | null {
    const a = connectAccess(brokerKey());
    const acc = a && state !== 'open' ? accounts.get(a.user) : undefined;
    return acc && keyFits(a!.key, acc.key_hash) ? a!.user : null;
  }
  // the broker turns this page's key down once its account is gone or doesn't fit (CONNACK 5), the page connects
  // without it and hears the status again
  function admit() {
    const a = connectAccess(brokerKey());
    if (!a || state === 'open' || connected()) return;
    accessTurnedDown(a.key);
    publish();
  }
  // an account gone: its page is turned down, unless it signed out itself (it connects without its key then)
  function drop(user: string, kick = true) {
    const acc = accounts.get(user);
    if (!acc) return;
    accounts.delete(user);
    for (const [s, c] of confirmations) if (c.user === user) confirmations.delete(s);
    world.note({type: 'AUTH_DEVICE_REVOKED', device_id: acc.id, kind: acc.kind, name: acc.name, severity: 'info'});
    if (kick) admit();
  }
  function add(kind: Account['kind'], name: string, key_hash: string, seen: number | null) {
    const acc: Account = {id: newId(), kind, name, created: nowS(), key_hash, last_seen: seen};
    accounts.set(userOf(acc), acc);
    world.note({type: 'AUTH_DEVICE_ADDED', device_id: acc.id, kind, name, severity: 'info'});
    return acc;
  }
  const list = (self?: string) =>
    [...accounts.entries()].map(([user, a]) => ({id: a.id, kind: a.kind, name: a.name, created: a.created, last_seen: a.last_seen, ...(self !== undefined && {self: user === self})}));
  const windowOpen = () => !!window && window.until > nowS();
  const usedVerifier = async () => {
    if (state !== 'set' || !verifier) throw new Refused('AUTH_NOT_SET');
    return verifier;
  };
  // what the grant of auth.finish and auth.grant_ha carry: a name the mower takes and a key line the broker takes
  function checkedName(name: unknown) {
    const n = typeof name === 'string' ? deviceName(name) : null;
    if (!n || n !== name) throw invalid();
    return n;
  }
  const checkedKey = (k: unknown) => {
    if (typeof k !== 'string' || !KEY_HASH.test(k)) throw invalid();
    return k;
  };

  // a proof's first half, for signing in and for a confirmation
  async function proofStart(p: Params, bucket: string, user?: string) {
    const v = await usedVerifier();
    throttled(bucket);
    if (typeof p.a !== 'string') throw invalid();
    let proof: Proof;
    try {
      proof = mowerProof(v.verifier, p.a);
    } catch {
      throw invalid();
    }
    const session = toB64url(random(16));
    const expires = nowS() + START_S;
    starts.set(session, {proof, expires, user});
    return {session, salt: v.salt, b: proof.B, kdf: v.kdf, expires};
  }
  // its second half: one try per session, right or wrong
  function proofFinish(p: Params, bucket: string, user?: string) {
    const s = typeof p.session === 'string' ? starts.get(p.session) : undefined;
    if (s) starts.delete(p.session as string);
    if (!s || s.expires < nowS() || s.user !== user) throw new Refused('AUTH_EXPIRED');
    throttled(bucket);
    if (typeof p.m1 !== 'string' || !s.proof.m1ok(p.m1)) {
      failed(bucket);
      throw new Refused('AUTH_FAILED');
    }
    buckets.delete(bucket);
    return {proof: s.proof, session: p.session as string};
  }

  function newPassword(v: Verifier | Promise<Verifier>) {
    verifier = v;
    buckets.clear();
    world.note({type: 'AUTH_PASSWORD_SET', severity: 'warning'});
  }
  // the one password of the open window. a new one at the mower: every device signs in again, Home Assistant stays
  function setInWindow(v: Verifier | Promise<Verifier>) {
    const forgot = state === 'set';
    newPassword(v);
    state = 'set';
    window = null;
    closed = {reason: 'used', t: nowS()};
    if (forgot) for (const [user, a] of accounts) if (a.kind === 'device') drop(user);
    publish();
  }

  // the switch of arming or disarming, as the host does it after its broker came back (window.mowbiteDemoLoginFails
  // 'arm' or 'disarm': it doesn't)
  function settle(doing: 'arming' | 'disarming') {
    busy = doing;
    failure = null;
    publish();
    setTimeout(() => {
      busy = null;
      const fails = demoFlags().mowbiteDemoLoginFails === (doing === 'arming' ? 'arm' : 'disarm');
      if (fails) failure = {reason: doing === 'arming' ? 'ARMING_FAILED' : 'DISARMING_FAILED', message: 'the broker did not come back', t: nowS()};
      else if (doing === 'arming') state = 'unset';
      else {
        state = 'open';
        verifier = null;
        accounts.clear();
        confirmations.clear();
        world.note({type: 'AUTH_DISARMED', severity: 'warning'});
      }
      publish();
    }, BUSY_MS);
  }

  const anteroom: Record<string, (p: Params) => unknown> = {
    'auth.request_window'(p) {
      const commit = p.commit;
      if (typeof commit !== 'string' || !COMMIT.test(commit)) throw invalid();
      if (!world.atRest()) throw new Refused('AUTH_NOT_AT_REST');
      if (demoFlags().mowbiteDemoLoginQuiet) throw new Refused('AUTH_QUIET_HOURS');
      if (busy) throw new Refused('BUSY');
      // the same device again gets what it has, another one waits for the window to close
      if (windowOpen()) {
        if (window!.commit === commit) return {request: null, window};
        throw new Refused('BUSY');
      }
      const now = nowS();
      const pending = request && request.until > now ? request : null;
      if (pending?.commit === commit) return {request};
      asked = asked.filter((t) => t > now - 3600);
      if (asked.length >= REQUESTS_PER_HOUR) throw new Refused('AUTH_THROTTLED', {retry_at: asked[0] + 3600});
      asked.push(now);
      // two devices asking: neither gets the press
      if (pending) {
        request = null;
        world.note({type: 'AUTH_REQUEST_EXPIRED', severity: 'info'});
        publish();
        throw new Refused('AUTH_REQUEST_CONFLICT');
      }
      const r = (request = {until: now + REQUEST_S, commit});
      world.note({type: 'AUTH_WINDOW_REQUESTED', severity: 'info'});
      publish();
      at(r.until, () => {
        if (request !== r) return;
        request = null;
        world.note({type: 'AUTH_REQUEST_EXPIRED', severity: 'info'});
        publish();
      });
      return {request};
    },
    'auth.arm'() {
      if (!windowOpen()) throw new Refused('AUTH_NO_WINDOW');
      if (busy) throw new Refused('BUSY');
      if (state !== 'open') throw new Refused('AUTH_ARMED');
      if (!world.atRest()) throw new Refused('AUTH_NOT_AT_REST');
      // window.mowbiteDemoLoginFails 'newer': a part of MowBite OS can't run behind the login yet
      if (demoFlags().mowbiteDemoLoginFails === 'newer') throw new Refused('LOGIN_NEEDS_NEWER');
      settle('arming');
      return {state, busy: 'arming'};
    },
    'auth.set_password'(p) {
      if (!windowOpen()) throw new Refused('AUTH_NO_WINDOW');
      if (state === 'open') throw new Refused('AUTH_NOT_ARMED');
      if (busy) throw new Refused('BUSY');
      // only from the device that asked for this window: it brings the secret its commit was made of
      let s: Uint8Array | null = null;
      try {
        s = typeof p.s === 'string' ? fromB64url(p.s) : null;
      } catch {}
      if (s?.length !== 32 || toB64url(sha256(s)) !== window!.commit) throw new Refused('AUTH_NOT_YOURS');
      setInWindow(checkedVerifier(p));
      return {state: 'set'};
    },
    'auth.start': (p) => proofStart(p, ''),
    'auth.finish'(p) {
      const {proof, session} = proofFinish(p, '');
      if (typeof p.grant !== 'string' || !sameBytes(bytes(grantMac(proof.K, session, p.grant)), bytes(p.mac))) throw invalid();
      let g: Params;
      try {
        g = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes(p.grant)));
      } catch {
        throw invalid();
      }
      if (g.kind !== 'device') throw invalid();
      const name = checkedName(g.name);
      const keyHash = checkedKey(g.key_hash);
      if (g.replace !== undefined) {
        const gone = [...accounts.entries()].find(([, a]) => a.id === g.replace && a.kind === 'device');
        if (!gone) throw invalid();
        drop(gone[0]);
      } else if (accounts.size >= ACCOUNTS) throw new Refused('AUTH_FULL', {m2: proof.m2, devices: list()});
      const acc = add('device', name, keyHash, nowS());
      return {m2: proof.m2, user: userOf(acc), device_id: acc.id};
    },
  };

  // the calls in the box, each with its full answer
  const inBox: Record<string, (p: Params, user: string) => unknown> = {
    'auth.revoke'(p) {
      const gone = [...accounts.entries()].find(([, a]) => a.id === p.id);
      if (!gone) throw invalid();
      drop(gone[0]);
      return {};
    },
    'auth.grant_ha'(p) {
      const name = checkedName(p.name);
      const keyHash = checkedKey(p.key_hash);
      if (accounts.size >= ACCOUNTS) throw new Refused('AUTH_FULL', {devices: list()});
      return {user: userOf(add('ha', name, keyHash, null))};
    },
    'auth.change_password'(p, user) {
      if (typeof p.keep_devices !== 'boolean') throw invalid();
      newPassword(checkedVerifier(p));
      if (!p.keep_devices) for (const [u, a] of accounts) if (a.kind === 'device' && u !== user) drop(u);
      return {};
    },
    'auth.disarm'() {
      if (!world.atRest()) throw new Refused('AUTH_NOT_AT_REST');
      if (busy) throw new Refused('BUSY');
      settle('disarming');
      return {state, busy: 'disarming'};
    },
    'notify.get': () => {
      const chat = demoFlags().mowbiteDemoTelegram;
      if (notify.telegram && typeof chat === 'string') notify = {...notify, telegram: {...notify.telegram, chat, until: null}};
      return notify;
    },
    'notify.set': (p) => (notify = {...notify, ...notifyChange(p, notify)}),
    'notify.push_add': (p) => {
      if (typeof p.address !== 'string' || !p.address) throw invalid();
      if (p.key !== undefined && !/^[A-Za-z0-9+/]{43}=$/.test(String(p.key))) throw invalid();
      if (!notify.pushes.includes(p.address)) notify = {...notify, pushes: [...notify.pushes, p.address].slice(-5)};
      if (p.key && !notify.sealed.includes(p.address)) notify = {...notify, sealed: [...notify.sealed, p.address]};
      return notify;
    },
    'notify.push_remove': (p) =>
      (notify = {...notify, pushes: notify.pushes.filter((a) => a !== p.address), sealed: notify.sealed.filter((a) => a !== p.address)}),
    // (window.mowbiteDemoTelegram: the chat that opened the link, until then it waits)
    'notify.telegram_begin': (p) => {
      if (p.token === undefined ? !notify.telegram : !/^[0-9]{6,}:[A-Za-z0-9_-]{30,}$/.test(String(p.token))) throw new Refused('TELEGRAM_TOKEN', {event: 'TELEGRAM_REFUSED'});
      const until = nowS() + 600;
      notify = {...notify, telegram: {bot: BOT, chat: null, until}};
      return {bot: BOT, link: `https://t.me/${BOT}?start=demo`, until};
    },
    'notify.telegram_remove': () => (notify = {...notify, telegram: null}),
    'notify.sms_add': (p) => {
      const n = p as unknown as SmsNumber;
      const others = notify.sms.filter((s) => s.number !== n.number);
      if (typeof n.number !== 'string' || !validSmsNumber(n.number) || others.length >= SMS_MAX) throw invalid();
      return (notify = {...notify, sms: [...others, n]});
    },
    'notify.sms_remove': (p) => (notify = {...notify, sms: notify.sms.filter((s) => s.number !== p.number)}),
    'notify.test': (p) => {
      const none = p.channel === 'telegram' ? !notify.telegram?.chat : p.address !== undefined && !notify.pushes.includes(String(p.address));
      return {result: none ? 'no_target' : 'sent'};
    },
  };
  for (const m of ['host.ssh', 'host.usb_mode', 'host.wifi_set', 'host.hotspot_get', 'host.hotspot_set', RPC.hostRemoteSet, RPC.hostRemoteLogin, RPC.hostRemoteForget, 'ntrip.set', RPC.alarmCodeSet]) inBox[m] = (p) => world.call(m, p);

  const session: Record<string, (p: Params, user: string) => unknown> = {
    // window.mowbiteDemoLoginFails 'devices': the list can't be read
    'auth.devices'(_p, user) {
      if (demoFlags().mowbiteDemoLoginFails === 'devices') throw new Refused('OTHER');
      return {devices: list(user)};
    },
    'auth.logout'(_p, user) {
      drop(user, false);
      return {};
    },
    'auth.confirm_start': (p, user) => proofStart(p, user, user),
    'auth.confirm_finish'(p, user) {
      const {proof, session: s} = proofFinish(p, user, user);
      const until = nowS() + CONFIRM_S;
      confirmations.set(s, {user, keys: boxKeys(proof.K), until, n: 0});
      return {m2: proof.m2, until};
    },
    async 'auth.confirmed'(p, user) {
      const c = typeof p.session === 'string' ? confirmations.get(p.session) : undefined;
      if (!c || c.user !== user || c.until <= nowS()) throw new Refused('AUTH_EXPIRED');
      const n = p.n;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) throw invalid();
      if (n <= c.n) throw new Refused('AUTH_REPLAY');
      let inner: {method?: unknown; params?: unknown};
      try {
        inner = open(c.keys.call, 'call', p.session as string, n, String(p.box)) as typeof inner;
      } catch {
        throw invalid();
      }
      c.n = n;
      const run = typeof inner.method === 'string' ? inBox[inner.method] : undefined;
      let answer: object;
      try {
        if (!run) throw new Refused('INVALID', {}, -32601);
        answer = {result: await run((inner.params ?? {}) as Params, user)};
      } catch (e) {
        answer = {error: errorOf(e)};
      }
      return {box: seal(c.keys.result, 'result', p.session as string, n, answer)};
    },
  };

  function errorOf(e: unknown) {
    if (e instanceof Refused) return {code: e.code, message: e.message, data: {...e.data, now: nowS()}};
    const {code = -32602, data} = e as {code?: number; data?: object};
    return {code, message: e instanceof Error ? e.message : String(e), ...(data ? {data} : {})};
  }

  // a call on auth/request or on a session topic: answered to the client's own topic, now in each answer
  function handle(text: string, user: string | null) {
    let req: {id?: unknown; method?: unknown; params?: unknown; client?: unknown};
    try {
      req = JSON.parse(text);
    } catch {
      return;
    }
    const client = req.client;
    if (typeof client !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(client)) return;
    const reply = (body: object) =>
      setTimeout(() => deliver(`${TOPIC.authResponse}/${client}`, JSON.stringify({jsonrpc: '2.0', id: req.id, ...body})), 40);
    const method = typeof req.method === 'string' ? req.method : '';
    const run = user ? session[method] : anteroom[method];
    if (!run) return reply({error: {code: -32601, message: `Method "${method}" not found`}});
    if (user) {
      const acc = accounts.get(user);
      if (acc) acc.last_seen = Math.floor(nowS() / 60) * 60;
    }
    const params = (req.params ?? {}) as Params;
    Promise.resolve()
      .then(() => run(params, user!))
      .then(
        (result) => reply({result: {...(result as object), now: nowS()}}),
        (e) => reply({error: errorOf(e)}),
      );
  }

  // notify.* outside the box: with the login set without the topic, the phones and the SMS numbers
  const outside = () => {
    if (state !== 'set') return notify;
    const {topic, pushes, sms, telegram, ...rest} = notify;
    return {...rest, sealed: undefined, has_topic: !!topic, push_count: pushes.length, sms_count: sms.length, has_telegram: !!telegram};
  };

  admit();
  const hooks: DemoLogin = {
    press() {
      // with the window open it closes it, whoever asked for it
      if (windowOpen()) {
        window = null;
        closed = {reason: 'key', t: nowS()};
        world.note({type: 'AUTH_WINDOW_CLOSED', severity: 'info'});
        publish();
        return false;
      }
      // without a request it lifts the hold on asking
      if (!request || request.until <= nowS()) {
        asked = [];
        return false;
      }
      if (!world.atRest()) return false;
      const w = (window = {until: nowS() + WINDOW_S, proof: 'button', commit: request.commit});
      request = null;
      closed = null;
      world.note({type: 'AUTH_WINDOW_OPENED', severity: 'warning'});
      publish();
      at(w.until, () => {
        if (window !== w) return;
        window = null;
        closed = {reason: 'expired', t: w.until};
        publish();
      });
      return true;
    },
    other(does) {
      try {
        if (does === 'ask') anteroom['auth.request_window']({commit: OTHER_COMMIT});
        else {
          if (!windowOpen() || window!.commit !== OTHER_COMMIT || state === 'open') return 'AUTH_NO_WINDOW';
          setInWindow(newVerifier(DEMO_PASSWORD));
        }
        return null;
      } catch (e) {
        if (e instanceof Refused) return e.reason;
        throw e;
      }
    },
    revoke(name) {
      for (const [user, a] of accounts) if (a.name === name) drop(user);
    },
    fill(n, unseen = 0) {
      for (let i = 0; i < n; i++) {
        const acc = add('device', `Phone ${accounts.size + 1}`, `$7$1$${'A'.repeat(16)}$${'A'.repeat(86)}==`, i < unseen ? null : nowS() - (i + 1) * 86400);
        acc.created = nowS() - (i + 30) * 86400;
      }
    },
    inspect: () => ({
      state,
      accounts: [...accounts.entries()].map(([user, a]) => ({user, name: a.name, kind: a.kind})),
      request: request?.until ?? null,
      window: window?.until ?? null,
    }),
  };

  return {
    hooks,
    retained: (topic: string): [string, string][] | null => (topic === TOPIC.authStatus ? [[topic, said]] : null),
    // true when it was a topic of the login
    published(topic: string, text: string) {
      if (topic === TOPIC.authRequest) {
        // an open broker lets every client read the requests of all (window.mowbiteDemoLoginBroker 'open': also
        // when the status says otherwise)
        if (state === 'open' || demoFlags().mowbiteDemoLoginBroker === 'open') setTimeout(() => deliver(topic, text), 40);
        handle(text, null);
      } else if (topic.startsWith(`${TOPIC.authSession}/`)) {
        const user = topic.slice(TOPIC.authSession.length + 1);
        // (the broker lets an account write only to its own)
        if (user === connected()) handle(text, user);
      } else return false;
      return true;
    },
    // a call on rpc/request: once the login is set, what carries a secret only in the box
    refusal(method: string) {
      if (state !== 'set' || !boxed.includes(method)) return null;
      return errorOf(new Refused('AUTH_CONFIRM_NEEDED', {}, -32001));
    },
    // notify.* on rpc/request, the same as in the box but for what's held back
    methods: {
      'notify.log': () => [],
      'notify.snooze': (p: unknown) => {
        notify = {...notify, snooze: Math.max(0, Number((p as Params).seconds) || 0)};
        return outside();
      },
      ...Object.fromEntries(
        ['notify.get', 'notify.set', 'notify.push_add', 'notify.push_remove', 'notify.sms_add', 'notify.sms_remove', 'notify.telegram_begin', 'notify.telegram_remove', 'notify.test'].map((m) => [
          m,
          (p: unknown) => {
            const answer = inBox[m]((p ?? {}) as Params, '');
            return m === RPC.notifyTelegramBegin || m === RPC.notifyTest ? answer : outside();
          },
        ]),
      ),
    } as Record<string, (p: unknown) => unknown>,
  };
}

// what notify.set takes: the settings as the app sends them, a token when one came, the one there is only for its server
function notifyChange(p: Params, before: {server: string; has_token: boolean}) {
  const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
  return {
    enabled: !!p.enabled,
    server: text(p.server) || DEFAULT_SERVER,
    topic: text(p.topic, 64),
    lang: p.lang === 'de' ? 'de' : 'en',
    name: text(p.name, 40),
    url: text(p.url),
    events: Array.isArray(p.events) ? p.events.filter((e): e is string => typeof e === 'string') : [],
    remind: Math.max(0, Number(p.remind) || 0),
    emergency_wait: Math.max(0, Number(p.emergency_wait) || 0),
    has_token: typeof p.token === 'string' ? !!p.token : before.has_token && (text(p.server) || DEFAULT_SERVER) === before.server,
    stored: true,
  };
}

// the device key against the broker's line of its account
const keyFits = (key: string, line: string) => KEY_HASH.test(line) && keyHash(key, fromBase64(line.split('$')[3])) === line;
