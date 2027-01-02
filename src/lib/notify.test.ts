import {spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {askStore} from './auth/ask';
import {
  accessChange,
  addPush,
  changeNotify,
  defaultNotify,
  fromOs,
  loadNotify,
  notifyOn,
  parseNotify,
  PasswordNeeded,
  randomTopic,
  serialQueue,
  saveNotify,
  serializeNotify,
  ServerMoved,
  signedUp,
  testPush,
  toOs,
  topicLinks,
  turnedOn,
  validServer,
  validToken,
  validTopic,
  withMowerUrl,
  type NotifyConfig,
  type NotifyEvent,
  type OsNotify,
} from './notify';

const anna = {number: '+4915123456789', name: 'Anna', events: ['emergency'], quiet: null, owner: false};
// a mower with MowBite OS, its login set: the confirmation and the calls in and outside the box
let until: number | null = null;
let on = false;
let methods: Set<string> | null = new Set(['notify.get']);
let osKept: boolean | null = null;
const inBox = vi.fn();
const outside = vi.fn();
vi.mock('./auth/login', async (orig) => ({
  ...(await orig<typeof import('./auth/login')>()),
  confirmedUntil: () => until,
  confirmed: (...a: unknown[]) => inBox(...a),
  loginOn: () => on,
  authStatus: {get: () => (on ? {state: 'set', confirm: []} : null)},
}));
vi.mock('./mowers', async (orig) => ({...(await orig<typeof import('./mowers')>()), keptOs: () => osKept}));
vi.mock('./mowerOs', async (orig) => ({...(await orig<typeof import('./mowerOs')>()), systemInfo: async () => null}));
vi.mock('./rpc', async (orig) => ({
  ...(await orig<typeof import('./rpc')>()),
  callRpc: (...a: unknown[]) => outside(...a),
  rpcMethods: async () => methods,
  methodsUnknown: () => methods === null,
}));

const fallback = defaultNotify('de', 'http://openmower:8082', 'Steve');

// docker/notify.awk with the names from openmower.sh, as in the container
const AWK_SH = ['-c', '. ./docker/openmower.sh && exec awk -f docker/notify.awk'];

describe('push message settings', () => {
  it('reads what notify.cgi hands out, the token only as there or not', () => {
    const c = parseNotify('server https://ntfy.sh\ntopic mowbite-abc\nlang en\nevents emergency,done,bogus\nremind 15\nemergency_wait 30\ntoken set\nsnooze 1700000000\n', fallback);
    expect(c.topic).toBe('mowbite-abc');
    expect(c.lang).toBe('en');
    expect(c.events).toEqual(['emergency', 'done']);
    expect(c.remind).toBe(15);
    expect(c.emergencyWait).toBe(30);
    expect(c.enabled).toBe(true);
    expect(parseNotify('enabled 0\ntopic t\n', fallback).enabled).toBe(false);
    expect(parseNotify('topic t\n', fallback).emergencyWait).toBe(10);
    expect(c.hasToken).toBe(true);
    expect(c.token).toBe('');
    expect(c.snooze).toBe(1700000000);
    // not saved yet: the problems and maintenance by default
    expect(parseNotify('', fallback).events).toEqual(['emergency', 'alarm', 'dock_failed', 'undock_failed', 'nav_error', 'spinup', 'standstill', 'refused', 'maintenance', 'data_limit']);
    // saved with none picked
    expect(parseNotify('topic t\n', fallback).events).toEqual([]);
    // taken off the mower, neither comes back from what the page had
    const had = {...fallback, topic: 'mine', name: 'Steve'};
    expect(parseNotify('enabled 1\nevents emergency\n', had)).toMatchObject({topic: '', name: ''});
    expect(parseNotify('', had).name).toBe('Steve');
  });

  it('counts as off only without a topic, a phone and an SMS number, also held back', () => {
    const off = {...fallback, stored: true};
    expect(notifyOn(off)).toBe(false);
    expect(notifyOn({...off, topic: 'mine'})).toBe(true);
    expect(notifyOn({...off, pushes: ['0123456789abcdef']})).toBe(true);
    expect(notifyOn({...off, hidden: {topic: true, pushes: 0}})).toBe(true);
    expect(notifyOn({...off, hidden: {topic: false, pushes: 1}})).toBe(true);
    expect(notifyOn({...off, hidden: {topic: false, pushes: 0}})).toBe(false);
    expect(notifyOn({...off, sms: [anna]})).toBe(true);
    expect(notifyOn({...off, sms: []})).toBe(false);
    expect(notifyOn({...off, hidden: {topic: false, pushes: 0, sms: 1}})).toBe(true);
    expect(notifyOn({...off, hidden: {topic: false, pushes: 0, sms: 0}})).toBe(false);
    expect(notifyOn({...off, topic: 'mine', sms: [anna], enabled: false})).toBe(false);
    // the container knows no SMS
    expect(notifyOn(parseNotify('enabled 1\nevents emergency\nsms +4915123456789\n', fallback))).toBe(false);
  });

  it("opens a topic in ntfy's app and a browser, not one of a server with a path", () => {
    expect(topicLinks('https://ntfy.sh/', 'mine')).toEqual({app: 'ntfy://ntfy.sh/mine', web: 'https://ntfy.sh/mine'});
    expect(topicLinks('http://nas:8090', 'mine')).toEqual({app: 'ntfy://nas:8090/mine?secure=false', web: 'http://nas:8090/mine'});
    expect(topicLinks('https://example.org/ntfy', 'mine')).toBeNull();
    expect(topicLinks('https://ntfy.sh', '')).toBeNull();
  });

  it('saves server and token together, a token only for the server shown beside it', () => {
    const shown = {...fallback, server: 'https://ntfy.sh', hasToken: true};
    const changed = (typed: {server?: string; token?: string}, there: NotifyConfig = shown) => {
      const a = accessChange(shown, typed);
      return a && 'change' in a ? a.change(there) : a;
    };
    expect(changed({})).toBeNull();
    expect(changed({server: ' https://ntfy.sh/ ', token: ' '})).toBeNull();
    expect(changed({server: 'https://push.example'})).toEqual({server: 'https://push.example'});
    expect(changed({token: 'tk_new'})).toEqual({token: 'tk_new'});
    expect(changed({server: 'https://push.example', token: 'tk_new'})).toEqual({server: 'https://push.example', token: 'tk_new'});
    // neither goes while the other one is wrong
    expect(changed({server: 'push.example', token: 'tk_new'})).toEqual({wrong: 'server'});
    expect(changed({server: '', token: 'tk_new'})).toEqual({wrong: 'server'});
    expect(changed({server: 'https://push.example', token: 'two words'})).toEqual({wrong: 'token'});
    // another device changed the server meanwhile
    const moved = {...shown, server: 'https://other.example'};
    expect(() => changed({token: 'tk_new'}, moved)).toThrow(ServerMoved);
    expect(changed({server: 'https://push.example', token: 'tk_new'}, moved)).toEqual({server: 'https://push.example', token: 'tk_new'});
  });

  it("reads MowBite OS's settings, never saved: the defaults with what it keeps apart", () => {
    const os: OsNotify = {
      enabled: false,
      server: 'https://push.example',
      topic: 'mine',
      lang: 'en',
      name: 'Tron',
      url: 'http://tron',
      events: ['emergency', 'schedule_skipped', 'bogus'],
      remind: 15,
      emergency_wait: 30,
      has_token: true,
      pushes: ['https://up.example/a'],
      snooze: 1700000000,
      stored: true,
    };
    const c = fromOs(os, fallback);
    expect(c).toMatchObject({enabled: false, server: 'https://push.example', topic: 'mine', lang: 'en', name: 'Tron', remind: 15, emergencyWait: 30});
    expect(c).toMatchObject({hasToken: true, token: '', pushes: ['https://up.example/a'], snooze: 1700000000, stored: true});
    expect(c.events).toEqual(['emergency', 'schedule_skipped']);
    // one the app doesn't know goes back with a save, also before anything was saved
    expect(toOs(c).events).toEqual(['emergency', 'schedule_skipped', 'bogus']);
    const never = fromOs({...os, stored: false}, fallback);
    expect(never).toEqual({...fallback, hasToken: true, pushes: ['https://up.example/a'], snooze: 1700000000, stored: false, more: ['bogus']});
    expect(toOs(never).events).toEqual([...fallback.events, 'bogus']);
  });

  it('shows what MowBite OS with its login set holds back as there, without it', () => {
    const rest = {enabled: true, server: 'https://ntfy.sh', lang: 'de' as const, name: '', url: '', events: [], remind: 0, emergency_wait: 0, has_token: false, snooze: 0, stored: true};
    const c = fromOs({...rest, has_topic: true, push_count: 2}, fallback);
    expect(c).toMatchObject({topic: '', pushes: [], hidden: {topic: true, pushes: 2}});
    expect(fromOs({...rest, topic: 'x', pushes: ['y']}, fallback).hidden).toBeUndefined();
    // an empty topic with the word that there is one is held back too
    expect(fromOs({...rest, topic: '', pushes: [], has_topic: true}, fallback).hidden).toEqual({topic: true, pushes: 0});
    // never saved, shown from what the page had: not held back any more once the answer has it all
    expect(fromOs({...rest, topic: 'x', pushes: ['y'], stored: false}, c).hidden).toBeUndefined();
    // the SMS numbers too from api 98, only how many
    const sms = fromOs({...rest, has_topic: false, push_count: 0, sms_count: 2}, fallback);
    expect(sms.hidden).toEqual({topic: false, pushes: 0, sms: 2});
    expect(sms.sms).toBeUndefined();
    // and from api 158 whether there's a chat at Telegram
    expect(fromOs({...rest, has_topic: false, push_count: 0, sms_count: 0, has_telegram: true}, fallback).hidden).toEqual({topic: false, pushes: 0, sms: 0, telegram: true});
    const telegram = {bot: 'b', chat: null, until: 5};
    expect(fromOs({...rest, topic: '', pushes: ['y'], sealed: ['y'], telegram}, fallback)).toMatchObject({sealed: ['y'], telegram});
  });

  it('counts a chat at Telegram as somewhere to send to once it is connected', () => {
    const bot = {bot: 'b', until: null};
    expect(notifyOn({...fallback, telegram: {...bot, chat: null}})).toBe(false);
    expect(notifyOn({...fallback, telegram: {...bot, chat: 'Anna'}})).toBe(true);
  });

  describe('with the login set', () => {
    const rest = {enabled: true, server: 'https://ntfy.sh', lang: 'de' as const, name: '', url: '', events: [], remind: 0, emergency_wait: 0, has_token: false, snooze: 0, stored: true};
    afterEach(() => {
      until = null;
      inBox.mockReset();
      outside.mockReset();
    });

    it('reads topic and phones in the box while a confirmation runs, else only whether there are', async () => {
      outside.mockResolvedValue({...rest, has_topic: true, push_count: 1});
      inBox.mockResolvedValue({...rest, topic: 'mine', pushes: ['https://up.example/a']});
      expect(await loadNotify(fallback)).toMatchObject({topic: '', pushes: [], hidden: {topic: true, pushes: 1}});
      expect(inBox).not.toHaveBeenCalled();
      until = 1e12;
      const c = await loadNotify(fallback);
      expect(c).toMatchObject({topic: 'mine', pushes: ['https://up.example/a']});
      expect(c!.hidden).toBeUndefined();
      expect(inBox).toHaveBeenCalledWith('notify.get', {});
      // ran out on the way: held back again, not a mower that didn't answer
      inBox.mockRejectedValue(new Error('AUTH_CONFIRM_NEEDED'));
      expect(await loadNotify(fallback)).toMatchObject({hidden: {topic: true, pushes: 1}});
    });

    it("sends a test to this phone with its address only in the box", async () => {
      on = true;
      until = 1e12;
      inBox.mockResolvedValue({result: 'sent'});
      expect(await testPush('https://up.example/a')).toBe('sent');
      expect(inBox).toHaveBeenCalledWith('notify.test', {address: 'https://up.example/a'});
      expect(outside).not.toHaveBeenCalled();
      on = false;
    });

    it("sends nothing with a secret the container's way to a mower known to run MowBite OS whose methods lack notify.get", async () => {
      methods = new Set(['rpc.methods']);
      osKept = true;
      const sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
      for (const call of [() => saveNotify({...fallback, topic: 'mine'}), () => addPush('https://up.example/a'), () => testPush('https://up.example/a')])
        await call().then(
          () => expect.unreachable(),
          (e) => expect(e.code).toBe(-32601),
        );
      expect(sent).not.toHaveBeenCalled();
      sent.mockRestore();
      osKept = null;
      methods = new Set(['notify.get']);
    });

    it("sends nothing with a secret the container's way before rpc.methods answered", async () => {
      methods = null;
      const sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
      for (const call of [() => saveNotify({...fallback, topic: 'mine'}), () => addPush('https://up.example/a'), () => testPush('https://up.example/a')])
        await call().then(
          () => expect.unreachable(),
          (e) => expect(e.code).toBe('timeout'),
        );
      expect(sent).not.toHaveBeenCalled();
      sent.mockRestore();
      methods = new Set(['notify.get']);
    });
  });

  it('changes MowBite OS\'s settings, the token only when one was typed', () => {
    const c = {...fallback, server: 'https://ntfy.sh/', topic: ' t ', name: 'a "b"\\', url: 'http://openmower:8082/', remind: 14.6};
    expect(toOs(c)).toEqual({
      enabled: true,
      server: 'https://ntfy.sh',
      topic: 't',
      lang: 'de',
      name: 'a b',
      url: 'http://openmower:8082',
      events: fallback.events,
      remind: 15,
      emergency_wait: 10,
    });
    expect(toOs({...c, token: ' new '}).token).toBe('new');
    expect(toOs({...c, token: '-'}).token).toBe('');
    // from api 95 with the events the app offers, the others keep their choice on the mower
    expect(toOs(c, 98).offered).toContain('data_limit');
    expect(toOs(c)).not.toHaveProperty('offered');
    // an older OS gets only the events it has: the alarm from api 94, the data limit from 98
    const all = {...c, events: ['emergency', 'alarm', 'data_limit'] as NotifyEvent[]};
    expect([toOs(all, 97).events, toOs(all, 97).offered]).toEqual([['emergency', 'alarm'], expect.not.arrayContaining(['data_limit'])]);
    expect(toOs(all, 93)).toMatchObject({events: ['emergency']});
    expect(toOs(all, 93)).not.toHaveProperty('offered');
  });

  it('writes lines the cgi keeps, a token only when one was typed or is to go', () => {
    const c = {...fallback, topic: 'mowbite-abc', name: 'Ste"ve\\', server: 'https://ntfy.example.org/'};
    expect(serializeNotify(c)).toBe(
      'enabled 1\nserver https://ntfy.example.org\ntopic mowbite-abc\nlang de\nname Steve\nurl http://openmower:8082\nevents emergency,alarm,dock_failed,undock_failed,nav_error,spinup,standstill,refused,maintenance,data_limit\nremind 30\nemergency_wait 10',
    );
    expect(serializeNotify({...c, token: 'tk_secret'})).toContain('\ntoken tk_secret\n');
    expect(serializeNotify({...c, token: '-'})).toContain('\ntoken -\n');
  });

  it('makes topics that are hard to guess and checks addresses', () => {
    const t = randomTopic();
    expect(t).toMatch(/^mowbite-[a-z0-9]{18}$/);
    expect(randomTopic()).not.toBe(t);
    expect(validTopic(t)).toBe(true);
    expect(validTopic('my topic')).toBe(false);
    expect(validServer('https://ntfy.sh')).toBe(true);
    expect(validServer('ntfy.sh')).toBe(false);
    expect(validToken('tk_AgQdq7mVBoFD37zQVN29RhuMzNIz2')).toBe(true);
    expect(validToken('a.b-c~d+e/f==')).toBe(true);
    expect(validToken('two words')).toBe(false);
    expect(validToken('a"b')).toBe(false);
  });
});

// what the mower was sent is told without the topics in it: a red test prints it
describe('a change on top of what the mower has', () => {
  const read = () => loadNotify(fallback);

  describe('in the container', () => {
    let conf = '';
    let posts: string[] = [];
    const answers = (get: () => Response) =>
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
        if (init?.method !== 'POST') return get();
        posts.push(String(init.body));
        return new Response(`${init.body}\n`, {headers: {'content-type': 'text/plain'}});
      });
    const there = () => new Response(conf, {headers: {'content-type': 'text/plain'}});
    beforeEach(() => {
      methods = new Set(['rpc.methods']);
      posts = [];
    });
    afterEach(() => {
      methods = new Set(['notify.get']);
      vi.restoreAllMocks();
    });

    it('makes a topic only when it is turned on by hand, and never by reading', async () => {
      conf = '';
      answers(there);
      expect((await read())!.topic).toBe('');
      await changeNotify(read, () => ({remind: 15}));
      expect(posts[0]).not.toMatch(/^topic /m);
      const {now} = await changeNotify(read, turnedOn);
      expect(/^mowbite-[a-z0-9]{18}$/.test(now.topic)).toBe(true);
      expect(notifyOn(now)).toBe(true);
      expect(posts).toHaveLength(2);
    });

    it('leaves the topic that is there, also one another device saved since the page was opened', async () => {
      conf = '';
      answers(there);
      expect((await read())!.topic).toBe('');
      conf = 'enabled 0\ntopic mine\nevents emergency\n';
      const {now} = await changeNotify(read, turnedOn);
      expect(now).toMatchObject({enabled: true, topic: 'mine'});
      expect(posts[0]).toMatch(/^topic mine$/m);
    });

    it('makes none and saves nothing while the mower does not answer', async () => {
      for (const get of [
        () => new Response('', {status: 502}),
        () => new Response('<html>', {headers: {'content-type': 'text/html'}}),
        () => {
          throw new TypeError('Failed to fetch');
        },
      ]) {
        answers(get);
        await expect(changeNotify(read, turnedOn)).rejects.toThrow('no answer');
        vi.restoreAllMocks();
      }
      expect(posts).toEqual([]);
    });

    it('changes its own setting only, what another device changed stays', async () => {
      conf = 'enabled 1\nserver https://ntfy.sh\ntopic mine\nlang de\nname Steve\nevents emergency\nremind 30\nemergency_wait 10\n';
      answers(there);
      await read();
      conf = 'enabled 1\nserver https://push.example\ntopic theirs\nlang en\nevents emergency,done\nremind 60\nemergency_wait 30\ntoken set\n';
      await changeNotify(read, (c) => ({events: [...c.events, 'rain']}));
      expect(posts).toEqual([
        'enabled 1\nserver https://push.example\ntopic theirs\nlang en\nurl http://openmower:8082\nevents emergency,done,rain\nremind 60\nemergency_wait 30',
      ]);
    });
  });

  describe('with SMS numbers only', () => {
    const conf = {enabled: true, server: 'https://ntfy.sh', topic: '', lang: 'de' as const, name: '', url: '', events: ['emergency'], remind: 0, emergency_wait: 0, has_token: false, pushes: [], sms: [anna], snooze: 0, stored: true};
    let there: typeof conf;
    const saves: Partial<typeof conf>[] = [];
    beforeEach(() => {
      there = conf;
      saves.length = 0;
      outside.mockReset();
      outside.mockImplementation(async (method: string, p: Partial<typeof conf>) => {
        if (method === 'notify.set') {
          saves.push(p);
          there = {...there, ...p};
        }
        return there;
      });
    });

    it('is on without a topic, and none is made by reading or by another change', async () => {
      expect(notifyOn((await read())!)).toBe(true);
      expect(saves).toEqual([]);
      const {now} = await changeNotify(read, () => ({remind: 15}));
      expect(now).toMatchObject({topic: '', remind: 15});
      expect(notifyOn(now)).toBe(true);
    });

    it('stops with the switch, the numbers stay, and is back with it and a topic', async () => {
      const {there: before, now: off} = await changeNotify(read, () => ({enabled: false}));
      expect([before, off].map(notifyOn)).toEqual([true, false]);
      expect(saves).toEqual([expect.objectContaining({enabled: false, topic: ''})]);
      expect(saves[0]).not.toHaveProperty('sms');
      const {now} = await changeNotify(read, turnedOn);
      expect(now).toMatchObject({enabled: true, sms: [anna]});
      expect(/^mowbite-[a-z0-9]{18}$/.test(now.topic)).toBe(true);
    });
  });

  describe('with the login set', () => {
    const rest = {enabled: false, server: 'https://ntfy.sh', lang: 'de' as const, name: '', url: '', events: [], remind: 0, emergency_wait: 0, has_token: false, snooze: 0, stored: true};
    const did: string[] = [];
    let drop = () => {};
    // the password: right, or its sheet closed
    const answer = (ok: boolean) => {
      drop = askStore.subscribe(() => {
        const ask = askStore.get();
        if (!ask) return;
        did.push('password');
        if (ok) until = 1e12;
        ask.done(ok);
      });
    };
    const mowerHas = (topic: string) => {
      outside.mockImplementation(async (method: string, p: object) => {
        did.push(method);
        return method === 'notify.set' ? {...rest, ...p, pushes: []} : {...rest, has_topic: !!topic, push_count: 0};
      });
      inBox.mockImplementation(async (method: string) => {
        did.push(`box ${method}`);
        return {...rest, topic, pushes: []};
      });
    };
    const sent = () => outside.mock.calls.filter(([m]) => m === 'notify.set').map(([, p]) => p as {topic: string; enabled: boolean});
    beforeEach(() => {
      on = true;
      until = null;
      did.length = 0;
      outside.mockReset();
      inBox.mockReset();
    });
    afterEach(() => {
      drop();
      on = false;
      until = null;
    });

    it('makes a topic only after the password, once the box says there is none', async () => {
      mowerHas('');
      answer(true);
      const {now} = await changeNotify(read, turnedOn);
      expect(did.filter((d) => /password|notify/.test(d))).toEqual(['notify.get', 'password', 'box notify.get', 'notify.set']);
      expect(validTopic(now.topic) && now.topic.startsWith('mowbite-')).toBe(true);
    });

    it('leaves the one held back', async () => {
      mowerHas('mine');
      answer(true);
      await changeNotify(read, turnedOn);
      expect(sent()).toEqual([expect.objectContaining({enabled: true, topic: 'mine'})]);
    });

    it('changes nothing when the password is not given, or the box does not answer', async () => {
      mowerHas('');
      answer(false);
      await expect(changeNotify(read, turnedOn)).rejects.toMatchObject({data: {reason: 'AUTH_CONFIRM_NEEDED'}});
      drop();
      answer(true);
      inBox.mockRejectedValue(new Error('no answer'));
      await expect(changeNotify(read, turnedOn)).rejects.toThrow('no answer');
      expect(sent()).toEqual([]);
    });

    it('not to ask for the password, it changes something only while a confirmation runs', async () => {
      mowerHas('mine');
      answer(true);
      await expect(changeNotify(read, () => ({name: 'Bob'}), false)).rejects.toBeInstanceOf(PasswordNeeded);
      expect(did).toEqual([]);
      until = 1e12;
      await changeNotify(read, () => ({name: 'Bob'}), false);
      expect(did).not.toContain('password');
      expect(sent()).toEqual([expect.objectContaining({name: 'Bob', topic: 'mine'})]);
    });
  });
});

describe('a phone signed up', () => {
  it('is found by the start of its address\'s sha256 the container tells, or by the address itself', () => {
    const a = 'https://ntfy.sh/upAbC1?up=1';
    // (printf %s <address> | sha256sum | cut -c1-16, as notify.cgi tells it)
    expect(signedUp(['19e6debdfae7bad8'], a)).toBe(true);
    expect(signedUp([a], a)).toBe(true);
    expect(signedUp(['19e6debdfae7bad9', 'https://ntfy.sh/upAbC2?up=1'], a)).toBe(false);
  });
});

// docker/notify.awk with the awk on the path, in the CI the container's busybox one (several times slower than mawk)
describe("a mower's address in its push message settings", () => {
  it("takes the mower's own where the page's was saved, keeps any other", () => {
    const page = 'http://openmower:8082';
    const saved = defaultNotify('en', page + '/', 'B');
    expect(withMowerUrl(saved, 'http://b:8082', page).url).toBe('http://b:8082');
    expect(withMowerUrl({...saved, url: 'http://mower.example'}, 'http://b:8082', page).url).toBe('http://mower.example');
    expect(withMowerUrl(saved, page, page)).toBe(saved);
  });
});

describe('what the container sends', {timeout: 30_000}, () => {
  // what it puts out for the topic (ntfy) or for the phones signed up in the app (push)
  const lines = (input: string, conf: string, snooze?: number, to: 'ntfy' | 'push' = 'ntfy', prefix = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'notify-'));
    writeFileSync(join(dir, 'conf'), conf);
    if (snooze !== undefined) writeFileSync(join(dir, 'snooze'), `${snooze}\n`);
    const r = spawnSync('sh', AWK_SH, {
      input,
      env: {...process.env, CONF: join(dir, 'conf'), SNOOZE: snooze === undefined ? '' : join(dir, 'snooze'), MOWER_MQTT_PREFIX: prefix},
    });
    return r.stdout
      .toString()
      .split('\n')
      .filter((l) => l.startsWith(to + ' '))
      .map((l) => JSON.parse(l.slice(to.length + 1)));
  };
  const run = (input: string, conf: string, snooze?: number) =>
    lines(input, conf, snooze) as {title: string; message: string; priority: number; actions?: unknown[]}[];
  type Push = {title: string; kind: string; phase: string; problem: boolean; snooze?: string; api?: string; path: string; t: number};
  const push = (input: string, conf: string) => lines(input, conf, undefined, 'push') as Push[];
  const conf = 'topic t\nlang en\nname Steve\nurl http://openmower:8082\nevents emergency,dock_failed,nav_error,spinup\nremind 1\n';
  const state = (t: number, emergency: number, charging = 0) =>
    `${t} robot_state/json {"emergency":${emergency},"is_charging":${charging},"current_state":"IDLE"}\n`;
  const event = (t: number, json: string) => `${t} events/json ${json}\n`;

  it('tells about an emergency stop, reminds while it lasts and says when it is over', () => {
    const out = run(
      state(100, 0) + event(110, '{"type":"MOW_MOTOR_SPINUP_FAILED"}') + state(111, 1) + state(125, 1) + state(150, 1) + state(190, 1) + state(300, 0),
      conf,
    );
    expect(out.map((m) => m.title)).toEqual(['Emergency stop', 'Emergency stop', 'Emergency stop cleared']);
    expect(out[0].message).toBe("Steve is in emergency stop. The mow motor didn't start.");
    expect(out[1].message).toBe('Steve is still in emergency stop (for 1 min).');
    expect(out[0].actions).toHaveLength(2);
  });

  it('offers snooze only on what it reminds of', () => {
    const told = 'topic t\nlang en\nname Steve\nurl http://openmower:8082\nevents nav_error,spinup,refused\nremind 1\npush https://ntfy.sh/upAbc?up=1\n';
    const input =
      event(100, '{"type":"NAVIGATION_ERROR"}') + state(102, 0) + state(104, 0) + event(110, '{"type":"MOW_MOTOR_SPINUP_FAILED"}') +
      event(120, '{"type":"MOWING_REFUSED","reason":"RAIN"}') + event(130, '{"type":"STATE","state":"PAUSED","reason":"CROSS_TRACK","resume":"user"}');
    const out = run(input, told);
    expect(out.map((m) => m.title)).toEqual(['Navigation error', "Mow motor didn't start", 'Mowing not started', 'Paused, waiting']);
    expect(out.map((m) => m.actions)).toEqual(out.map(() => [expect.objectContaining({action: 'view'})]));
    expect(push(input, told).map((m) => [m.kind, m.snooze])).toEqual([
      ['nav_error', undefined],
      ['spinup', undefined],
      ['refused', undefined],
      ['nav_error', undefined],
    ]);
  });

  it('knows its topics behind the prefix the mower was given', () => {
    const input = (state(100, 0) + state(111, 1) + state(150, 1)).replace(/^(\S+) /gm, '$1 garden/');
    expect(lines(input, conf, undefined, 'ntfy', 'garden/').map((m) => m.title)).toEqual(['Emergency stop']);
  });

  it("doesn't tell about an emergency stop that clears itself within seconds, as long as set", () => {
    expect(run(state(100, 1) + state(104, 0) + state(130, 0), conf)).toEqual([]);
    // right away: told and cleared
    expect(run(state(100, 1) + state(104, 0), conf + 'emergency_wait 0\n').map((m) => m.title)).toEqual(['Emergency stop', 'Emergency stop cleared']);
    // a minute: 30 s isn't enough
    expect(run(state(100, 1) + state(130, 1) + state(140, 0), conf + 'emergency_wait 60\n')).toEqual([]);
    expect(run(state(100, 1) + state(130, 1) + state(161, 1), conf + 'emergency_wait 60\n').map((m) => m.title)).toEqual(['Emergency stop']);
  });

  it('leaves out the navigation error that only came with being sent home', () => {
    const sentHome = run(event(100, '{"type":"NAVIGATION_ERROR"}') + event(100.2, '{"type":"STATE","state":"DOCKING"}') + state(110, 0), conf);
    expect(sentHome).toEqual([]);
    const real = run(event(100, '{"type":"NAVIGATION_ERROR"}') + state(102, 0) + state(104, 0), conf);
    expect(real.map((m) => m.title)).toEqual(['Navigation error']);
  });

  it('reminds of a docking given up until it is back, not while snoozed', () => {
    const input = event(100, '{"type":"DOCKING_FAILED","reason":"dock_failed"}') + state(170, 0) + event(200, '{"type":"DOCKED"}');
    expect(run(input, conf).map((m) => m.title)).toEqual(['Docking failed', 'Docking failed', 'Back in the dock']);
    expect(run(input, conf, 99999).map((m) => m.title)).toEqual(['Docking failed', 'Back in the dock']);
    // an emergency stop that isn't picked doesn't take its place
    const bumped = event(100, '{"type":"DOCKING_FAILED"}') + state(105, 1) + state(120, 1) + state(130, 0) + event(200, '{"type":"DOCKED"}');
    expect(run(bumped, conf.replace('emergency,', '')).map((m) => m.title)).toEqual(['Docking failed', 'Back in the dock']);
  });

  it("doesn't remind of an undocking that failed while the mower charges in the dock, says when it has no gps outside", () => {
    const undock = conf.replace('spinup', 'spinup,undock_failed');
    const inDock = event(100, '{"type":"UNDOCKING_FAILED","reason":"path_failed"}') + state(110, 0, 1) + state(200, 0, 1) + state(400, 0, 1);
    expect(run(inDock, undock).map((m) => m.title)).toEqual(['Undocking failed']);
    const outside = event(100, '{"type":"UNDOCKING_FAILED","reason":"no_gps"}') + state(110, 0) + state(200, 0);
    const out = run(outside, undock);
    expect(out.map((m) => m.title)).toEqual(['No GPS after undocking', 'No GPS after undocking']);
    expect(out[0].message).toBe('Steve got out of the dock but has no GPS, it stands in front of the dock.');
  });

  it('sends only what was picked, nothing without a topic', () => {
    const input = event(100, '{"type":"JOB_COMPLETE"}') + event(200, '{"type":"DOCKING","reason":"Rain detected"}');
    expect(run(input, conf)).toEqual([]);
    expect(run(input, conf.replace('spinup', 'spinup,done,rain')).map((m) => m.title)).toEqual(['Done mowing', 'Rain']);
    expect(run(state(100, 1), 'lang en\n')).toEqual([]);
    // switched off, the rest kept
    expect(run(input, 'enabled 0\n' + conf.replace('spinup', 'spinup,done,rain'))).toEqual([]);
  });

  it('says nothing was mowed when no plan came in time', () => {
    const done = conf.replace('spinup', 'done');
    const undocks = event(100, '{"type":"STATE","state":"UNDOCKING"}');
    const late = event(200, '{"type":"AREA_SKIPPED","job_id":"a","area_name":"Front","reason":"PLAN_TIMEOUT","severity":"warning"}');
    const blade = event(300, '{"type":"BLADES","enabled":true,"job_id":"a"}') + event(400, '{"type":"BLADES","enabled":false,"job_id":"a"}');
    const complete = event(500, '{"type":"JOB_COMPLETE","job_id":"a"}');
    expect(run(undocks + late + complete, done)).toMatchObject([{title: 'Nothing mowed', message: "Steve didn't mow: the planner took too long."}]);
    expect(run(undocks + late + complete, done.replace('lang en', 'lang de'))).toMatchObject([
      {title: 'Nichts gemäht', message: 'Steve hat nicht gemäht: Der Planer hat zu lange gebraucht.'},
    ]);
    // another area was mowed, before or after
    for (const mowed of [late + blade, blade + late]) expect(run(undocks + mowed + complete, done).map((m) => m.title)).toEqual(['Done mowing']);
    // mowed before a break for charging
    const idle = event(450, '{"type":"STATE","state":"IDLE","job_id":"a"}');
    expect(run(undocks + blade + idle + undocks + late + complete, done).map((m) => m.title)).toEqual(['Done mowing']);
    // the next job is one of its own, and how one began before a restart of the container isn't known
    const next = (blade + complete).replaceAll('"a"', '"b"');
    expect(run(undocks + late + complete + undocks + next, done).map((m) => m.title)).toEqual(['Nothing mowed', 'Done mowing']);
    expect(run(late + complete, done).map((m) => m.title)).toEqual(['Done mowing']);
  });

  it('says how much MowBite OS left unmowed when it is done', () => {
    const done = conf.replace('spinup', 'done');
    const one = event(100, '{"type":"JOB_COMPLETE","left_out_pieces":1,"left_out":3.4}');
    const two = event(100, '{"type":"JOB_COMPLETE","left_out_pieces":2,"left_out":7.6}');
    expect(run(one, done)[0].message).toBe('Steve has finished the job. 1 piece (3 m) stayed unmowed.');
    expect(run(two, done.replace('lang en', 'lang de'))[0].message).toBe('Steve hat den Mähvorgang abgeschlossen. 2 Stücke (8 m) blieben ungemäht.');
    expect(run(event(100, '{"type":"JOB_COMPLETE","left_out_pieces":0,"left_out":0}'), done)[0].message).toBe('Steve has finished the job.');
  });

  it('tells once when a part is due by its blade hours, again only after it was done', () => {
    const dir = mkdtempSync(join(tmpdir(), 'notify-'));
    writeFileSync(join(dir, 'conf'), conf.replace('spinup', 'spinup,maintenance'));
    writeFileSync(join(dir, 'state'), '100 300000.0 1.0 1.0 3 0 0 0 0 0\n');
    writeFileSync(join(dir, 'maint'), 'blade 80 0 0\nclean 200 0 0\n');
    const told = (c = 'conf') =>
      spawnSync('sh', AWK_SH, {
        input: state(1000, 0) + state(1400, 0),
        env: {...process.env, CONF: join(dir, c), SNOOZE: '', STATS: dir},
      })
        .stdout.toString()
        .split('\n')
        .filter((l) => l.startsWith('ntfy '))
        .map((l) => JSON.parse(l.slice(5)).message);
    expect(told()).toEqual(['Steve has mowed 83 h since the blades were last changed.']);
    // once, also after a restart
    expect(told()).toEqual([]);
    // changed: due again after another 80 h
    writeFileSync(join(dir, 'maint'), 'blade 80 300000.0 2000\nclean 200 0 0\n');
    expect(told()).toEqual([]);
    writeFileSync(join(dir, 'state'), '100 600000.0 1.0 1.0 3 0 0 0 0 0\n');
    writeFileSync(join(dir, 'off'), conf);
    expect(told('off')).toEqual([]);
    expect(told()).toEqual(['Steve has mowed 83 h since the blades were last changed.']);
  });

  it('tells again once due by hours changed while it runs (stats.cgi drops the part from reminded)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notify-'));
    writeFileSync(join(dir, 'conf'), conf.replace('spinup', 'spinup,maintenance'));
    writeFileSync(join(dir, 'state'), '100 300000.0 1.0 1.0 3 0 0 0 0 0\n');
    writeFileSync(join(dir, 'maint'), 'blade 80 0 0\nclean 200 0 0\n');
    const awk = spawn('awk', ['-f', 'docker/notify.awk'], {env: {...process.env, CONF: join(dir, 'conf'), SNOOZE: '', STATS: dir}});
    let out = '';
    awk.stdout.on('data', (d) => (out += d));
    const closed = new Promise((done) => awk.on('close', done));
    awk.stdin.write(state(1000, 0));
    await vi.waitFor(() => expect(out).toContain('blades'));
    // it marks the part told only after sending
    await vi.waitFor(() => expect(readFileSync(join(dir, 'reminded'), 'utf8')).toContain('blade 0'));
    writeFileSync(join(dir, 'state'), '100 400000.0 1.0 1.0 3 0 0 0 0 0\n');
    writeFileSync(join(dir, 'maint'), 'blade 100 0 0\nclean 200 0 0\n');
    writeFileSync(join(dir, 'reminded'), '');
    awk.stdin.end(state(1400, 0));
    await closed;
    const messages = out.split('\n').filter((l) => l.startsWith('ntfy ')).map((l) => JSON.parse(l.slice(5)).message);
    expect(messages).toEqual(['Steve has mowed 83 h since the blades were last changed.', 'Steve has mowed 111 h since the blades were last changed.']);
  });

  it("keeps a part stats.cgi dropped while it waited for the lock to mark one told", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notify-'));
    writeFileSync(join(dir, 'conf'), conf.replace('spinup', 'spinup,maintenance'));
    writeFileSync(join(dir, 'state'), '100 300000.0 1.0 1.0 3 0 0 0 0 0\n');
    writeFileSync(join(dir, 'maint'), 'blade 80 0 0\nclean 200 0 0\n');
    writeFileSync(join(dir, 'reminded'), 'clean 0\n');
    // stats.cgi holding the lock while it drops clean
    const cgi = spawn('flock', ['/tmp/stats.lock', 'sh', '-c', 'touch "$1.held"; sleep 1; : > "$1"', '-', join(dir, 'reminded')]);
    const done = new Promise((ok) => cgi.on('close', ok));
    await vi.waitFor(() => expect(existsSync(join(dir, 'reminded.held'))).toBe(true), {timeout: 10000});
    spawnSync('sh', AWK_SH, {input: state(1000, 0), env: {...process.env, CONF: join(dir, 'conf'), SNOOZE: '', STATS: dir}});
    await done;
    expect(readFileSync(join(dir, 'reminded'), 'utf8')).toBe('blade 0\n');
  });

  it('tells once when it stands still for ten minutes and is not charging, until it moves or charges again', () => {
    const at = (t: number, st: string, x: number, charging = 0) =>
      `${t} robot_state/json {"emergency":0,"is_charging":${charging},"current_state":"${st}","pose":{"x":${x},"y":2.5,"heading":0.1}}\n`;
    const volts = (t: number, v: number) => `${t} sensors/om_v_charge/data ${v}\n`;
    // what the mower offers, continue only while paused by hand
    const actions = (t: number, cont: number) =>
      `${t} actions/json [{"action_id":"mower_logic:mowing/pause","action_name":"Pause Mowing","enabled":${1 - cont}},{"action_id":"mower_logic:mowing/continue","action_name":"Continue Mowing","enabled":${cont}},{"action_id":"mower_logic:mowing/abort_mowing","action_name":"Stop Mowing","enabled":1}]\n`;
    const still = conf.replace('spinup', 'spinup,standstill');
    // waiting for gps in the middle of the lawn, then on again. no reminders and no snooze
    const gps = at(100, 'MOWING', 3) + at(200, 'PAUSED', 3.2) + at(699, 'PAUSED', 3.3) + at(700, 'PAUSED', 3.3) + at(770, 'PAUSED', 3.3) + at(800, 'MOWING', 4);
    const out = run(gps, still);
    expect(out.map((m) => m.title)).toEqual(['Standing still', 'On its way again']);
    expect(out[0].message).toBe("Steve has been standing still for 10 min and isn't charging. Paused, waiting for GPS.");
    expect(out[0].actions).toHaveLength(1);
    expect(push(gps, still + 'push https://ntfy.sh/upAbc?up=1\n')[0].snooze).toBeUndefined();
    // paused by hand: nothing, until it's asked to go on and waits for gps
    const byHand = at(100, 'MOWING', 3) + actions(150, 1) + at(200, 'PAUSED', 3) + at(900, 'PAUSED', 3);
    expect(run(byHand, still)).toEqual([]);
    expect(run(byHand + actions(950, 0) + at(960, 'PAUSED', 3) + at(1559, 'PAUSED', 3) + at(1560, 'PAUSED', 3), still).map((m) => m.title)).toEqual(['Standing still']);
    // continue is on as well from the start of a mow until its first pause, stuck while mowing still counts
    expect(run(actions(90, 1) + at(100, 'MOWING', 3) + at(700, 'MOWING', 3), still).map((m) => m.title)).toEqual(['Standing still']);
    // not picked: nothing, and it doesn't keep a docking given up from being told
    expect(run(gps, conf)).toEqual([]);
    expect(run(at(100, 'DOCKING', 3) + at(800, 'DOCKING', 3) + event(810, '{"type":"DOCKING_FAILED"}'), conf).map((m) => m.title)).toEqual(['Docking failed']);
    // a docking given up says more than standing still
    expect(run(at(100, 'DOCKING', 3) + at(800, 'DOCKING', 3) + event(810, '{"type":"DOCKING_FAILED"}'), still).map((m) => m.title)).toEqual([
      'Standing still',
      'Docking failed',
    ]);
    // idle in the dock with a full battery: is_charging is off, the contacts have voltage
    expect(run(volts(90, 31.5) + at(100, 'IDLE', 0) + at(900, 'IDLE', 0), still)).toEqual([]);
    // the dock without power, or left on the lawn: once for the whole night
    const dead = run(volts(90, 0.2) + at(100, 'IDLE', 0) + at(900, 'IDLE', 0) + at(4500, 'IDLE', 0) + at(30000, 'IDLE', 0) + volts(30050, 30.8) + at(30060, 'IDLE', 0), still);
    expect(dead.map((m) => m.title)).toEqual(['Standing still', 'Charging again']);
    expect(dead[0].message).toContain('Waiting on the lawn, or in the dock and that has no power.');
    // docking given up not picked: standing still is told all the same, and stays until it's charging again
    const offDock = still.replace('dock_failed,', '');
    const failed = volts(90, 0.2) + at(100, 'DOCKING', 3) + event(110, '{"type":"DOCKING_FAILED"}') + at(120, 'IDLE', 3) + at(800, 'IDLE', 3);
    expect(run(failed, offDock).map((m) => m.title)).toEqual(['Standing still']);
    const after = volts(90, 0.2) + at(100, 'DOCKING', 3) + at(800, 'DOCKING', 3) + event(810, '{"type":"DOCKING_FAILED"}') + at(820, 'IDLE', 3) + volts(900, 30.5) + at(910, 'IDLE', 3);
    expect(run(after, offDock).map((m) => m.title)).toEqual(['Standing still', 'Charging again']);
    // idle without a charge voltage isn't watched, recording isn't either
    expect(run(at(100, 'IDLE', 0) + at(900, 'IDLE', 0), still)).toEqual([]);
    expect(run(at(100, 'AREA_RECORDING', 0) + at(900, 'AREA_RECORDING', 0), still)).toEqual([]);
  });

  it('sends the same to the phones signed up in the app, also without a topic', () => {
    const input = state(100, 1) + state(111, 1) + state(175, 1) + state(300, 0) + event(310, '{"type":"JOB_COMPLETE"}');
    const phones = conf.replace('topic t\n', '').replace('spinup', 'spinup,done') + 'push https://ntfy.sh/upAbc?up=1\n';
    const out = push(input, phones);
    expect(out.map((m) => [m.title, m.kind, m.phase, m.problem])).toEqual([
      ['Emergency stop', 'emergency', 'new', true],
      ['Emergency stop', 'emergency', 'again', true],
      ['Emergency stop cleared', 'emergency', 'clear', true],
      ['Done mowing', 'done', 'new', false],
    ]);
    // snoozing only while a problem lasts
    expect(out.map((m) => m.snooze ?? null)).toEqual(['Snooze 1 h', 'Snooze 1 h', null, null]);
    expect(out[0]).toMatchObject({api: 'http://openmower:8082', path: '/activity/', t: 111});
    expect(run(input, phones)).toEqual([]);
    // with a topic as well: both
    expect(run(input, phones + 'topic t\n')).toHaveLength(4);
    expect(push(input, phones + 'topic t\n')).toHaveLength(4);
    expect(push(input, 'enabled 0\n' + phones)).toEqual([]);
  });

  // MowBite OS: the reason a fixed name with the english text, how bad it is and whether it goes on by itself
  it('tells why MowBite OS turned a start down or paused, by the fixed name', () => {
    const os = 'topic t\nlang en\nname Steve\nevents refused,nav_error,spinup,battery\n';
    const out = run(
      event(100, '{"type":"MOWING_REFUSED","reason":"BATTERY_LOW","battery_voltage":22.44,"limit":23,"severity":"warning","resume":"user","message":"Battery low"}') +
        event(110, '{"type":"MOWING_REFUSED","reason":"POSITION_ACCURACY","accuracy":0.351,"limit":0.1}') +
        event(120, '{"type":"STATE","state":"PAUSED","reason":"CROSS_TRACK","severity":"error","resume":"user"}') +
        event(130, '{"type":"STATE","state":"PAUSED","reason":"BLADE_REFUSED","severity":"error","resume":"user"}') +
        event(140, '{"type":"MAP_DATUM","state":"unbound","reason":"MAP_MISMATCH","datum_state":"unbound","severity":"error","resume":"user"}') +
        event(150, '{"type":"MOWING_REFUSED","reason":"SOMETHING_NEW","message":"Something, new"}') +
        event(160, '{"type":"BATTERY_LOW","battery_voltage":22.44,"limit":23}'),
      os,
    );
    expect(out.map((m) => [m.title, m.message])).toEqual([
      ['Mowing not started', "Steve didn't start mowing: battery low (22.4 V)."],
      ['Mowing not started', "Steve didn't start mowing: position accurate to 0.35 m, 0.10 m or better needed."],
      ['Paused, waiting', 'Steve paused: too far off its path. It waits until you continue it.'],
      ["Mow motor didn't start", "Steve paused: the blade didn't switch on. It waits until you continue it."],
      ["Map doesn't fit", "Steve won't mow: the map has no reference point recorded."],
      ['Mowing not started', "Steve didn't start mowing: Something, new."],
      ['Battery low', "Steve is low on battery (22.4 V) and can't go home, it stays where it is."],
    ]);
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"RAIN"}'), os.replace('lang en', 'lang de'))[0].message).toBe(
      'Steve hat nicht mit dem Mähen begonnen: Regen.',
    );
    expect(
      run(event(100, '{"type":"MOWING_REFUSED","reason":"POSITION_ACCURACY","accuracy":0.124,"limit":0.1}'), os.replace('lang en', 'lang de'))[0].message,
    ).toBe('Steve hat nicht mit dem Mähen begonnen: Position auf 0,12 m genau, nötig sind 0,10 m oder besser.');
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"POSITION_ACCURACY","accuracy":0.124}'), os)[0].message).toBe(
      "Steve didn't start mowing: position accurate to 0.12 m.",
    );
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"NO_HEADING"}'), os)[0].message).toBe("Steve didn't start mowing: heading not known yet.");
    // api 79
    const de = os.replace('lang en', 'lang de');
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"BLADE_NOT_RELEASED","message":"Blade not released"}'), de)[0].message).toBe(
      'Steve hat nicht mit dem Mähen begonnen: das Messer ist an diesem Mäher noch nicht freigegeben, schließe in der Einrichtung den Schritt Messer ab.',
    );
    expect(run(event(100, '{"type":"STATE","state":"PAUSED","reason":"NO_WAY_AROUND","resume":"user","message":"No way around"}'), de)[0].message).toBe(
      'Steve hat pausiert: kein Weg an dem Hindernis vorbei, gegen das er gestoßen ist. Wartet, bis du fortsetzt.',
    );
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"NO_SAFETY_MEASUREMENT"}'), os)[0].message).toBe(
      "Steve didn't start mowing: safety not yet verified on this platform, mowing and driving are blocked.",
    );
    const hold = event(100, '{"type":"MOWING_REFUSED","reason":"HOLD","until":1793754213,"severity":"info","resume":"user","message":"Updating"}');
    expect(run(hold, os)[0].message).toBe("Steve didn't start mowing: update running.");
    expect(run(hold, os.replace('lang en', 'lang de'))[0].message).toBe('Steve hat nicht mit dem Mähen begonnen: Update läuft.');
  });

  // MowBite OS: is_charging is only the contacts there, DOCKED says it charges
  it('tells when MowBite OS is in the dock without charging, once, until DOCKED', () => {
    const failed = event(100, '{"type":"DOCKING_FAILED","reason":"NO_CHARGE_CURRENT","current":0.01,"limit":0.3,"attempts":3,"severity":"error","resume":"user"}');
    const out = run(failed + state(110, 0, 1) + state(200, 0, 1) + state(400, 0, 1) + event(500, '{"type":"DOCKED"}'), conf);
    expect(out.map((m) => [m.title, m.message])).toEqual([
      ['Not charging', 'Steve is in the dock but not charging. Does the docking station have power?'],
      ['Charging again', 'Steve is charging again.'],
    ]);
    // no snooze button, it isn't reminded of
    expect(out[0].actions).toHaveLength(1);
    const lost = (reason: string) => event(100, `{"type":"CHARGING_LOST","reason":"${reason}","battery_percentage":64,"severity":"warning","resume":"user"}`);
    expect(run(lost('NO_CHARGE_CURRENT') + state(200, 0, 1) + state(400, 0, 1), conf).map((m) => m.message)).toEqual([
      'Steve is in the dock but not charging (64 %). Does the docking station have power?',
    ]);
    const off = run(lost('NO_DOCK_CONTACT') + state(200, 0) + event(300, '{"type":"STATE","state":"UNDOCKING"}'), conf);
    expect(off.map((m) => m.message)).toEqual(["Steve lost contact with the docking station and isn't charging (64 %)."]);
    expect(run(lost('NO_DOCK_CONTACT'), conf.replace('lang en', 'lang de'))[0].message).toBe(
      'Steve hat keinen Kontakt mehr zur Ladestation und lädt nicht (64 %).',
    );
    // it didn't set off for the dock, no tries
    const out2 = run(event(100, '{"type":"DOCKING_FAILED","reason":"POSITION_ACCURACY","accuracy":999,"limit":0.1,"severity":"error","resume":"user"}'), conf);
    expect(out2.map((m) => [m.title, m.message])).toEqual([["Can't go home", "Steve couldn't set off for the dock (no position) and is waiting outside."]]);
  });

  it('tells a hold at an obstacle after a minute, five for a person, and a pause by hand by its reason from api 51', () => {
    const at = (t: number, st: string, reason = '', kind = '') =>
      `${t} robot_state/json {"emergency":0,"is_charging":0,"current_state":"${st}","pause_reason":"${reason}","pause_kind":"${kind}","pose":{"x":3,"y":2.5,"heading":0.1}}\n`;
    // continue is offered in the hold too, it doesn't count as paused by hand there
    const cont = `90 actions/json [{"action_id":"mower_logic:mowing/continue","action_name":"Continue Mowing","enabled":1}]\n`;
    const still = 'topic t\nlang en\nname Steve\nevents standstill\n';
    const object = run(cont + at(100, 'PAUSED', 'OBSTACLE', 'OBJECT') + at(159, 'PAUSED', 'OBSTACLE', 'OBJECT') + at(160, 'PAUSED', 'OBSTACLE', 'OBJECT'), still);
    expect(object.map((m) => [m.title, m.message])).toEqual([
      ['Stopped at an obstacle', 'Steve has been waiting for 1 min because the camera sees an obstacle in the way. It will resume mowing with the blade running once the path clears or it finds a way around.'],
    ]);
    const person = (until: number, conf = still) => run(at(100, 'PAUSED', 'OBSTACLE', 'PERSON') + at(until, 'PAUSED', 'OBSTACLE', 'PERSON'), conf);
    expect(person(399)).toEqual([]);
    expect(person(400).map((m) => m.message)).toEqual(['Steve has been waiting for 5 min because the camera sees a person in the way. It will resume mowing with the blade running once the path clears or it finds a way around.']);
    expect(person(400, still.replace('lang en', 'lang de')).map((m) => [m.title, m.message])).toEqual([
      ['Hält vor Hindernis', 'Steve wartet seit 5 min, weil die Kamera eine Person im Weg sieht. Mäht mit laufendem Messer weiter, sobald der Weg frei ist oder er am Hindernis vorbeikommt.'],
    ]);
    // by hand: nothing even with continue off, any other pause after ten minutes even with continue on
    expect(run(at(100, 'PAUSED', 'MANUAL') + at(900, 'PAUSED', 'MANUAL'), still)).toEqual([]);
    expect(run(cont + at(100, 'PAUSED', 'NO_POSITION') + at(700, 'PAUSED', 'NO_POSITION'), still).map((m) => m.title)).toEqual(['Standing still']);
    // a start turned down while it still sees it
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"OBSTACLE","kind":"ANIMAL"}'), 'topic t\nlang de\nname Steve\nevents refused\n')[0].message).toBe(
      'Steve hat nicht mit dem Mähen begonnen: die Kamera sieht noch ein Tier im Weg.',
    );
  });

  it('tells why MowBite OS goes home, or stays out without a way home', () => {
    const os = 'topic t\nlang en\nname Steve\nevents nav_error,rain,battery,dark\n';
    const out = run(
      event(100, '{"type":"DOCKING","reason":"RAIN","severity":"info","resume":"user"}') +
        event(110, '{"type":"DOCKING","reason":"BATTERY_CRITICAL","battery_voltage":20.9,"limit":21,"severity":"warning","resume":"user"}') +
        event(120, '{"type":"DOCKING","reason":"DARK","sun_elevation":-1.2,"limit":-0.833,"severity":"info","resume":"user"}') +
        event(130, '{"type":"DOCKING","reason":"MANUAL","severity":"info","resume":"user"}') +
        event(140, '{"type":"DOCKING","reason":"MOTOR_HOT","temperature":71,"limit":70,"severity":"warning","resume":"user"}') +
        event(150, '{"type":"STATE","state":"PAUSED","reason":"RAIN","severity":"info","resume":"user"}') +
        event(160, '{"type":"STATE","state":"PAUSED","reason":"BATTERY_HOT","temperature":57,"limit":55,"severity":"warning","resume":"user"}'),
      os,
    );
    expect(out.map((m) => [m.title, m.message])).toEqual([
      ['Rain', "Steve is going home, it's raining."],
      ['Battery low', 'Steve is going home to charge.'],
      ['Sunset', 'Steve is going home, the sun has set.'],
      ['Rain', "Steve stopped for rain and waits where it is, it can't go home by itself."],
      ['Paused, waiting', 'Steve paused: battery too hot (57 °C). It waits until you continue it.'],
    ]);
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"MOTOR_HOT","temperature":52,"limit":40}'), 'topic t\nlang de\nname Steve\nevents refused\n')[0].message).toBe(
      'Steve hat nicht mit dem Mähen begonnen: Mähmotor noch zu heiß (52 °C).',
    );
  });

  it("leaves out what goes on by itself, what was asked for and MowBite OS's free text from before", () => {
    const os = 'topic t\nlang en\nname Steve\nevents refused,nav_error,spinup,battery\n';
    const out = run(
      event(100, '{"type":"STATE","state":"PAUSED","reason":"POSE_LOST","severity":"warning","resume":"auto"}') +
        event(110, '{"type":"STATE","state":"PAUSED","reason":"MANUAL","severity":"info","resume":"user"}') +
        event(120, '{"type":"MOWING_REFUSED","reason":"BUSY","state":"MOWING"}') +
        event(130, '{"type":"MOWING_REFUSED","reason":"No position from the localization"}') +
        event(140, '{"type":"STATE","state":"PAUSED"}') +
        event(150, '{"type":"DRIVE","phase":"end","arrived":false,"reason":"TRANSIT_FAILED"}') +
        event(160, '{"type":"RECORDING_REFUSED","action":"point","reason":"POSITION_ACCURACY"}') +
        event(170, '{"type":"EMERGENCY_RESET_REFUSED","reason":"STILL_TILTED","angle":34.4,"limit":26,"severity":"warning","resume":"user"}'),
      os,
    );
    expect(out).toEqual([]);
    // a reset turned down: whoever reset it sees why in the app, the emergency stop's own message goes on
    const stays = state(100, 1) + state(111, 1) + event(120, '{"type":"EMERGENCY_RESET_REFUSED","reason":"FOREIGN_HOST","severity":"error"}') + state(175, 1);
    expect(run(stays, conf).map((m) => m.title)).toEqual(['Emergency stop', 'Emergency stop']);
    // not picked
    expect(run(event(100, '{"type":"MOWING_REFUSED","reason":"RAIN"}'), conf)).toEqual([]);
  });

  it("tells a start of the schedule that didn't go, as an info and only when picked", () => {
    const told = 'topic t\nlang en\nname Steve\nevents schedule_skipped\npush https://ntfy.sh/upAbc?up=1\n';
    const log = (t: number, line: string) => `${t} schedule ${line}\n`;
    const input =
      log(100, 'skip_battery 40 at=10:00') + log(110, 'skip_rain at=10:00') + log(120, 'start_failed undock no_gps at=11:30') +
      log(130, 'start_failed at=12:00') + log(140, 'start_failed') + log(150, 'skip_busy MOWING at=13:00') + log(160, 'skip_offline at=14:00');
    const out = run(input, told);
    expect(out.map((m) => m.message)).toEqual([
      "Steve didn't set off at 10:00: the battery stayed too low for 2 h (40 %).",
      "Steve didn't set off at 11:30: undocking failed, no GPS fix.",
      "Steve didn't set off at 12:00: it didn't react to the start.",
      "Steve didn't set off at 14:00: its control didn't answer.",
    ]);
    expect(out.map((m) => [m.title, m.priority])).toEqual(out.map(() => ['Planned start skipped', 3]));
    expect(push(input, told).map((m) => [m.kind, m.problem])).toEqual(out.map(() => ['schedule_skipped', false]));
    expect(run(log(100, 'skip_emergency at=09:15'), told.replace('lang en', 'lang de'))[0]).toMatchObject({
      title: 'Geplanter Start ausgefallen',
      message: 'Steve ist um 09:15 nicht losgefahren: Notaus.',
    });
    expect(run(input, conf)).toEqual([]);
  });
});

describe('serialQueue', () => {
  it('runs the jobs one after another, also after one failed', async () => {
    const run = serialQueue();
    const log: string[] = [];
    let release = () => {};
    const first = run(async () => {
      log.push('first start');
      await new Promise<void>((r) => (release = r));
      log.push('first end');
      throw new Error('no answer');
    });
    const second = run(async () => void log.push('second'));
    await Promise.resolve();
    expect(log).toEqual(['first start']);
    release();
    await expect(first).rejects.toThrow('no answer');
    await second;
    expect(log).toEqual(['first start', 'first end', 'second']);
  });
});
