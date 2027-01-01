import {afterEach, describe, expect, it, vi} from 'vitest';

// the demo mower's side of the login (lib/demo/auth) against the app's own half (lib/auth/login), over a stand-in broker
// the login's arithmetic is the real one: a sign-in takes seconds on a busy machine
vi.setConfig({testTimeout: 30_000});

type Handler = (p: Buffer, t?: string, retained?: boolean) => void;

async function load(flags: Record<string, unknown>, rest = true) {
  vi.resetModules();
  vi.stubGlobal('window', flags);
  const handlers = new Map<string, Set<Handler>>();
  const stored = new Map<string, unknown>();
  const onTopic = (t: string, h: Handler) => {
    if (!handlers.has(t)) handlers.set(t, new Set());
    handlers.get(t)!.add(h);
    return () => void handlers.get(t)!.delete(h);
  };
  // what the page subscribed to itself and its listeners for it, like the demo's client
  const subscribed = new Set<string>();
  const heard = new Set<(topic: string, payload: Buffer) => void>();
  const deliver = (topic: string, text: string) => {
    handlers.get(topic)?.forEach((h) => h(Buffer.from(text), topic, false));
    if (subscribed.has(topic)) [...heard].forEach((l) => l(topic, Buffer.from(text)));
  };
  let published: (t: string, p: string) => boolean = () => false;
  const client = {
    connected: true,
    options: {clientId: 'mb_test'},
    publish: (t: string, p: string) => published(t, p),
    on: (event: string, l: (topic: string, payload: Buffer) => void) => void (event === 'message' && heard.add(l)),
    off: (_event: string, l: (topic: string, payload: Buffer) => void) => void heard.delete(l),
    subscribe(t: string, done: () => void) {
      subscribed.add(t);
      setTimeout(done, 0);
    },
    unsubscribe: (t: string) => void subscribed.delete(t),
  };
  vi.doMock('../mqttClient', () => ({
    getMqttClient: () => client,
    withPrefix: (t: string) => t,
    brokerKey: () => 'demo|',
    connectAgain: () => {},
    onTopic,
    topicStore: <T,>(topic: string, init: T, parse: (p: Buffer) => T) => {
      let v = init;
      onTopic(topic, (p) => (v = parse(p)));
      return {get: () => v, start: () => {}, subscribe: () => () => {}};
    },
  }));
  vi.doMock('../mowers', async (orig) => ({
    ...(await orig<typeof import('../mowers')>()),
    readStored: (k: string) => stored.get(k) ?? null,
    writeStored: (k: string, v: unknown) => (v === null ? stored.delete(k) : stored.set(k, v)),
  }));
  const login = await import('../auth/login');
  const access = await import('../auth/access');
  const {demoLogin, DEMO_PASSWORD} = await import('./auth');
  const {DEMO_MOWER_ID} = await import('./flags');
  const notes: {type: string; [k: string]: unknown}[] = [];
  const called: [string, unknown][] = [];
  const world = {atRest: () => rest, note: (...e: {type: string}[]) => void notes.push(...e), call: (m: string, p: unknown) => (called.push([m, p]), {ok: true})};
  const demo = demoLogin(deliver, world);
  published = demo.published;
  deliver('mowbite/auth/status', demo.retained('mowbite/auth/status')![0][1]);
  const status = () => login.authStatus.get()!;
  const mine = () => (stored.get('mowbite.auth.demo|') as {list: {mower_id: string; user: string; key: string}[]} | undefined)?.list.find((a) => a.mower_id === DEMO_MOWER_ID);
  // the mower turned this page's key down, the sign-in page says so
  const refused = () => access.refusedBy('demo|', DEMO_MOWER_ID);
  const why = (p: Promise<unknown>) => p.then(() => 'ok', (e) => login.reason(e) ?? String(e?.code ?? e));
  const resting = (r: boolean) => void (rest = r);
  // a call of the login as any client on the network could send it, the reason it's turned down with or 'ok'
  const raw = (method: string, params: object) =>
    new Promise<string>((resolve) => {
      const off = onTopic('mowbite/auth/response/mb_raw', (p) => {
        off();
        const a = JSON.parse(p.toString());
        resolve(a.error ? a.error.data?.reason : 'ok');
      });
      published('mowbite/auth/request', JSON.stringify({jsonrpc: '2.0', id: 'r', client: 'mb_raw', method, params}));
    });
  return {login, access, demo, notes, called, status, mine, refused, why, world, resting, raw, DEMO_PASSWORD};
}
type Loaded = Awaited<ReturnType<typeof load>>;

// signed in on a mower that starts with the demo's password
async function signedIn(name = 'Test phone', flags: Record<string, unknown> = {}) {
  const t = await load({mowbiteDemoLogin: 'set', ...flags});
  expect(await t.login.logIn(t.status(), t.DEMO_PASSWORD, name)).toBeNull();
  return t;
}
const windowOpened = async (t: Loaded) => {
  await t.login.requestWindow();
  expect(t.demo.hooks.press()).toBe(true);
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../mqttClient');
  vi.doUnmock('../mowers');
});

describe('the demo mower with a login', () => {
  it('takes the app through turning the login on and signing in', async () => {
    const t = await load({mowbiteDemoLogin: true});
    expect(t.status()).toMatchObject({state: 'open', busy: null, request: null, window: null, clients: 0});
    expect(t.demo.hooks.press()).toBe(false);
    const {request} = await t.login.requestWindow();
    expect(request!.until).toBeGreaterThan(Date.now() / 1000 + 100);
    expect(request).toMatchObject({commit: t.login.windowCommit()});
    expect(t.status().request).toEqual(request);
    expect(await t.login.requestWindow()).toMatchObject({request});
    expect(t.demo.hooks.press()).toBe(true);
    expect(t.status()).toMatchObject({request: null, window: {proof: 'button', commit: t.login.windowCommit()}});
    expect(await t.login.requestWindow()).toMatchObject({request: null, window: t.status().window});
    t.resting(false);
    expect(await t.why(t.login.arm())).toBe('AUTH_NOT_AT_REST');
    t.resting(true);
    expect(await t.login.arm()).toEqual({state: 'open', busy: 'arming', now: expect.any(Number)});
    expect(t.status().busy).toBe('arming');
    await vi.waitFor(() => expect(t.status()).toMatchObject({state: 'unset', busy: null}), {timeout: 3000});
    expect(t.status().window).not.toBeNull();
    await t.login.setPassword('long enough password');
    expect(t.status()).toMatchObject({state: 'set', window: null});
    expect(t.login.authView(t.status())).toBe('login');
    expect(await t.login.logIn(t.status(), 'long enough password', 'Test phone')).toBeNull();
    expect(t.mine()?.user).toMatch(/^d-[a-z0-9]{10}$/);
    expect(t.login.authView(t.status())).toBe('in');
    expect(await t.login.devices()).toEqual([expect.objectContaining({kind: 'device', name: 'Test phone', self: true, last_seen: expect.any(Number)})]);
    expect(t.notes.map((n) => n.type)).toEqual(['AUTH_WINDOW_REQUESTED', 'AUTH_WINDOW_OPENED', 'AUTH_PASSWORD_SET', 'AUTH_DEVICE_ADDED']);
    expect(t.notes[3]).toMatchObject({device_id: t.mine()!.user.slice(2), kind: 'device', name: 'Test phone'});
  });

  it('opens the window only at rest, outside the quiet hours and three times an hour; arms and sets only in it', async () => {
    const t = await load({mowbiteDemoLogin: true}, false);
    expect(await t.why(t.login.requestWindow())).toBe('AUTH_NOT_AT_REST');
    t.resting(true);
    expect(await t.why(t.login.arm())).toBe('AUTH_NO_WINDOW');
    await t.login.requestWindow();
    t.resting(false);
    expect(t.demo.hooks.press()).toBe(false);
    t.resting(true);
    expect(t.demo.hooks.press()).toBe(true);
    expect(await t.why(t.login.setPassword('long enough password'))).toBe('AUTH_NOT_ARMED');
    expect(await t.raw('auth.set_password', {})).toBe('AUTH_NOT_ARMED');
    (window as unknown as Record<string, unknown>).mowbiteDemoLoginQuiet = true;
    expect(await t.why(t.login.requestWindow())).toBe('AUTH_QUIET_HOURS');
  });

  it('gives the window to the device that asked: two asking lets both lapse, another one waits while it is open', async () => {
    const t = await load({mowbiteDemoLogin: 'unset'});
    expect(await t.raw('auth.request_window', {})).toBe('INVALID');
    expect(await t.raw('auth.request_window', {commit: 'short'})).toBe('INVALID');
    await t.login.requestWindow();
    const commit = t.login.windowCommit();
    expect(t.demo.hooks.other('ask')).toBe('AUTH_REQUEST_CONFLICT');
    expect(t.status().request).toBeNull();
    expect(t.demo.hooks.press()).toBe(false);
    expect(t.notes.map((n) => n.type)).toEqual(['AUTH_WINDOW_REQUESTED', 'AUTH_REQUEST_EXPIRED']);
    // the other one gets the press: this device can neither ask nor set
    expect(t.demo.hooks.other('ask')).toBeNull();
    expect(t.status().request?.commit).not.toBe(commit);
    expect(t.demo.hooks.press()).toBe(true);
    expect(t.status().window?.commit).not.toBe(commit);
    expect(await t.why(t.login.requestWindow())).toBe('BUSY');
    expect(await t.why(t.login.setPassword('long enough password'))).toBe('AUTH_NOT_YOURS');
    expect(await t.raw('auth.set_password', {})).toBe('AUTH_NOT_YOURS');
    expect(await t.raw('auth.set_password', {s: 'A'.repeat(43)})).toBe('AUTH_NOT_YOURS');
    expect(t.status()).toMatchObject({state: 'unset', window: {proof: 'button'}});
    expect(t.demo.hooks.other('set')).toBeNull();
    expect(t.status()).toMatchObject({state: 'set', window: null});
  });

  it('a press with the window open closes it: said in the status and as an event, nothing goes into it any more', async () => {
    const t = await load({mowbiteDemoLogin: 'unset'});
    expect(t.status().closed).toBeNull();
    await windowOpened(t);
    expect(t.status().closed).toBeNull();
    expect(t.demo.hooks.press()).toBe(false);
    expect(t.status().window).toBeNull();
    expect(t.status().closed?.reason).toBe('key');
    expect(t.notes.map((n) => n.type)).toEqual(['AUTH_WINDOW_REQUESTED', 'AUTH_WINDOW_OPENED', 'AUTH_WINDOW_CLOSED']);
    expect(t.notes[2]).toMatchObject({severity: 'info'});
    expect(await t.raw('auth.set_password', {})).toBe('AUTH_NO_WINDOW');
    expect(await t.raw('auth.arm', {})).toBe('AUTH_NO_WINDOW');
    // asked and pressed again: a new window, the old end is gone from the status, the password goes in
    await windowOpened(t);
    expect(t.status().closed).toBeNull();
    expect(await t.why(t.login.setPassword('long enough password'))).toBe('ok');
    expect(t.status().closed?.reason).toBe('used');
  });

  it('asks three times an hour, the one that makes two lapse counts too; a press without a request lifts the hold', async () => {
    const t = await load({mowbiteDemoLogin: 'unset'});
    await t.login.requestWindow();
    expect(t.demo.hooks.other('ask')).toBe('AUTH_REQUEST_CONFLICT');
    expect(t.demo.hooks.other('ask')).toBeNull();
    const pending = t.status().request;
    // held back: the request there stays
    expect(await t.why(t.login.requestWindow())).toBe('AUTH_THROTTLED');
    expect(t.status().request).toEqual(pending);
    expect(t.demo.hooks.press()).toBe(true);
    expect(t.demo.hooks.other('set')).toBeNull();
    expect(await t.why(t.login.requestWindow())).toBe('AUTH_THROTTLED');
    expect(t.demo.hooks.press()).toBe(false);
    expect(await t.why(t.login.requestWindow())).toBe('ok');
  });

  it('takes the first password only with the secret of the request, and lets nobody read along once on', async () => {
    const t = await load({mowbiteDemoLogin: 'unset'});
    await windowOpened(t);
    await t.login.setPassword('long enough password');
    expect(t.status()).toMatchObject({state: 'set', window: null});
    expect(t.login.windowCommit()).toBeNull();
  });

  it('an open broker gives the requests back to who listens: the app sends no password then, whatever the status says', async () => {
    const t = await load({mowbiteDemoLogin: 'unset', mowbiteDemoLoginBroker: 'open'});
    await windowOpened(t);
    expect(await t.why(t.login.setPassword('long enough password'))).toBe(t.login.BROKER_OPEN);
    expect(t.status()).toMatchObject({state: 'unset', window: {proof: 'button'}});
    expect(t.notes.map((n) => n.type)).not.toContain('AUTH_PASSWORD_SET');
  });

  it('says when arming fails and stays open', async () => {
    const t = await load({mowbiteDemoLogin: true, mowbiteDemoLoginFails: 'arm'});
    await windowOpened(t);
    await t.login.arm();
    await vi.waitFor(() => expect(t.status().failure).toMatchObject({reason: 'ARMING_FAILED', message: expect.any(String), t: expect.any(Number)}), {timeout: 3000});
    expect(t.status()).toMatchObject({state: 'open', busy: null});
  });

  it('turns a wrong password down and holds the next tries back after five', async () => {
    const t = await load({mowbiteDemoLogin: 'set'});
    for (let i = 0; i < 4; i++) expect(await t.why(t.login.logIn(t.status(), 'not the password', 'P'))).toBe('AUTH_FAILED');
    expect(t.status().retry_at).toBeNull();
    expect(await t.why(t.login.logIn(t.status(), 'not the password', 'P'))).toBe('AUTH_FAILED');
    const e = await t.login.logIn(t.status(), t.DEMO_PASSWORD, 'P').catch((x) => x);
    expect(t.login.reason(e)).toBe('AUTH_THROTTLED');
    expect(e.data.retry_at).toBeGreaterThan(Date.now() / 1000);
    expect(t.status().retry_at).toBe(e.data.retry_at);
    expect(t.mine()).toBeUndefined();
  });

  it('holds back again after every further wrong try, and the right password ends it', async () => {
    const t = await load({mowbiteDemoLogin: 'set'});
    for (let i = 0; i < 5; i++) await t.why(t.login.logIn(t.status(), 'not the password', 'P'));
    const real = Date.now;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => real() + 31_000);
    try {
      expect(await t.why(t.login.logIn(t.status(), 'not the password', 'P'))).toBe('AUTH_FAILED');
      expect(await t.why(t.login.logIn(t.status(), t.DEMO_PASSWORD, 'P'))).toBe('AUTH_THROTTLED');
      now.mockImplementation(() => real() + 62_000);
      expect(await t.why(t.login.logIn(t.status(), t.DEMO_PASSWORD, 'P'))).toBe('ok');
      expect(t.mine()).toBeDefined();
      for (let i = 0; i < 4; i++) expect(await t.why(t.login.logIn(t.status(), 'not the password', 'P'))).toBe('AUTH_FAILED');
      expect(await t.why(t.login.logIn(t.status(), t.DEMO_PASSWORD, 'P'))).toBe('ok');
    } finally {
      now.mockRestore();
    }
  });

  it('with 32 accounts names them with m2, and the next try takes the place of one', async () => {
    const t = await load({mowbiteDemoLogin: 'set'});
    t.demo.hooks.fill(32);
    const r = await t.login.logIn(t.status(), t.DEMO_PASSWORD, 'New phone');
    expect(r?.full).toHaveLength(32);
    const oldest = r!.full.reduce((a, b) => ((a.last_seen ?? 0) < (b.last_seen ?? 0) ? a : b));
    expect(await t.login.logIn(t.status(), t.DEMO_PASSWORD, 'New phone', oldest.id)).toBeNull();
    const names = t.demo.hooks.inspect().accounts.map((a) => a.name);
    expect(names).toHaveLength(32);
    expect(names).toContain('New phone');
    expect(names).not.toContain(oldest.name);
    expect(t.notes.filter((n) => n.type === 'AUTH_DEVICE_REVOKED')).toEqual([expect.objectContaining({name: oldest.name, device_id: oldest.id})]);
  });

  it("turns this page's key down once its account is taken back, not when it signs out itself", async () => {
    const t = await signedIn();
    const key = t.mine()!.key;
    t.demo.hooks.revoke('Test phone');
    expect(t.refused()).toBe(true);
    expect(t.login.authView(t.status())).toBe('login');
    // kept for its one more try
    expect(t.mine()?.key).toBe(key);

    const u = await signedIn();
    await u.login.logOut();
    expect(u.refused()).toBe(false);
    expect(u.mine()).toBeUndefined();
    expect(u.demo.hooks.inspect().accounts).toEqual([]);
  });

  it('takes the calls with a secret only in the box once set, and holds the topic back outside', async () => {
    const t = await signedIn();
    expect(t.demo.refusal('host.ssh')).toMatchObject({code: -32001, data: {reason: 'AUTH_CONFIRM_NEEDED'}});
    expect(t.demo.refusal('notify.get')).toBeNull();
    expect(t.demo.refusal('light.get')).toBeNull();
    const outside = t.demo.methods['notify.get']({}) as Record<string, unknown>;
    expect(outside).toMatchObject({has_topic: true, push_count: 0});
    expect(outside).not.toHaveProperty('topic');
    expect(outside).not.toHaveProperty('pushes');
    expect(await t.why(t.login.confirm('not the password'))).toBe('AUTH_FAILED');
    expect(await t.why(t.login.confirmed('notify.get', {}))).toBe('AUTH_CONFIRM_NEEDED');
    await t.login.confirm(t.DEMO_PASSWORD);
    expect(t.login.confirmedUntil()).toBeGreaterThan(Date.now() / 1000 + 200);
    expect(await t.login.confirmed('notify.get', {})).toMatchObject({topic: 'mowbite-demo-k3v8q2', pushes: []});
    expect(await t.login.confirmed('host.ssh', {enabled: true})).toEqual({ok: true});
    expect(t.called).toEqual([['host.ssh', {enabled: true}]]);
    expect(await t.why(t.login.confirmed('light.get', {}))).toBe('INVALID');
  });

  it("takes the phone's key, the alarm's code and Telegram's token in the box, and holds all of it back outside", async () => {
    const t = await signedIn();
    for (const m of ['alarm.code.set', 'notify.telegram_begin', 'notify.telegram_remove']) {
      expect(t.demo.refusal(m), m).toMatchObject({data: {reason: 'AUTH_CONFIRM_NEEDED'}});
      expect(t.login.boxNeeded(m), m).toBe(true);
    }
    await t.login.confirm(t.DEMO_PASSWORD);
    const address = 'https://up.example/a';
    expect(await t.login.confirmed('notify.push_add', {address})).toMatchObject({pushes: [address], sealed: []});
    expect(await t.why(t.login.confirmed('notify.push_add', {address, key: 'short'}))).toBe('INVALID');
    expect(await t.login.confirmed('notify.push_add', {address, key: `${'A'.repeat(43)}=`})).toMatchObject({pushes: [address], sealed: [address]});
    expect(await t.why(t.login.confirmed('notify.telegram_begin', {token: 'no token'}))).toBe('TELEGRAM_TOKEN');
    expect(await t.login.confirmed('notify.telegram_begin', {token: `1234567:${'a'.repeat(35)}`})).toMatchObject({link: expect.stringMatching(/^https:\/\/t\.me\//)});
    expect(await t.login.confirmed('notify.get', {})).toMatchObject({telegram: {chat: null, until: expect.any(Number)}});
    const outside = JSON.parse(JSON.stringify(t.demo.methods['notify.get']({})));
    expect(outside).toMatchObject({push_count: 1, has_telegram: true});
    for (const k of ['sealed', 'telegram', 'pushes']) expect(outside).not.toHaveProperty(k);
  });

  it('with an older MowBite Host these are not in the box, the app holds them back', async () => {
    const t = await signedIn('Test phone', {mowbiteDemoOldHost: true});
    expect(t.login.boxMissing('alarm.code.set')).toBe(true);
    expect(t.login.boxMissing('notify.telegram_begin')).toBe(true);
    expect(t.login.boxNeeded('notify.push_add')).toBe(true);
  });

  it('a new password at the mower signs out every device and keeps Home Assistant', async () => {
    const t = await signedIn();
    await t.login.confirm(t.DEMO_PASSWORD);
    const ha = await t.login.grantHa('Home Assistant');
    expect(ha.user).toMatch(/^ha-[a-z0-9]{10}$/);
    expect(ha.password).toMatch(/^[a-z2-7]{24}$/);
    const key = t.mine()!.key;
    await windowOpened(t);
    await t.login.setPassword('another long password');
    expect(t.refused()).toBe(true);
    expect(t.mine()?.key).toBe(key);
    expect(t.demo.hooks.inspect().accounts).toEqual([expect.objectContaining({user: ha.user, kind: 'ha'})]);
    expect(await t.why(t.login.logIn(t.status(), t.DEMO_PASSWORD, 'P'))).toBe('AUTH_FAILED');
    expect(await t.login.logIn(t.status(), 'another long password', 'Test phone')).toBeNull();
    expect(t.refused()).toBe(false);
    expect(t.mine()?.key).not.toBe(key);
  });

  it('changes the password and keeps the other devices only when asked', async () => {
    const t = await signedIn();
    t.demo.hooks.fill(2);
    await t.login.confirm(t.DEMO_PASSWORD);
    await t.login.changePassword('another long password', false);
    expect(t.demo.hooks.inspect().accounts.map((a) => a.name)).toEqual(['Test phone']);
    expect(t.refused()).toBe(false);
    expect(await t.login.devices()).toHaveLength(1);
  });

  it('turns the login off at rest: busy, then open with every account gone', async () => {
    const t = await signedIn();
    await t.login.confirm(t.DEMO_PASSWORD);
    t.resting(false);
    expect(await t.why(t.login.disarm())).toBe('AUTH_NOT_AT_REST');
    t.resting(true);
    expect(await t.login.disarm()).toEqual({state: 'set', busy: 'disarming'});
    expect(t.status().busy).toBe('disarming');
    await vi.waitFor(() => expect(t.status()).toMatchObject({state: 'open', busy: null, failure: null}), {timeout: 3000});
    expect(t.demo.hooks.inspect().accounts).toEqual([]);
    expect(t.notes.at(-1)?.type).toBe('AUTH_DISARMED');
    expect(t.demo.refusal('host.ssh')).toBeNull();

    const u = await signedIn('Test phone', {mowbiteDemoLoginFails: 'disarm'});
    await u.login.confirm(u.DEMO_PASSWORD);
    await u.login.disarm();
    await vi.waitFor(() => expect(u.status().failure?.reason).toBe('DISARMING_FAILED'), {timeout: 3000});
    expect(u.status()).toMatchObject({state: 'set', busy: null});
  });

  it('answers only on the session topic of the account this page is connected with', async () => {
    const t = await signedIn();
    const other = JSON.stringify({jsonrpc: '2.0', method: 'auth.devices', params: {}, id: 'x', client: 'mb_test'});
    expect(t.demo.published('mowbite/auth/session/d-0000000000', other)).toBe(true);
    expect(t.demo.published('rpc/request', other)).toBe(false);
    t.demo.hooks.revoke('Test phone');
    expect(await t.why(t.login.devices())).toBe('held');
  });
});
