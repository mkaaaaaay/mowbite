import {describe, expect, it, vi} from 'vitest';
import {THINGS} from './mapThings';
import {addressPortBad, mowerByAddress, parseAddress, portOf, sameMowBite} from './mowers';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => stored.set(k, v),
  removeItem: (k: string) => stored.delete(k),
  key: (i: number) => [...stored.keys()][i] ?? null,
  get length() {
    return stored.size;
  },
});
let reloads = 0;
// what's asked before something unsaved would be lost, and the answer
const asked = {times: 0, answer: true};
// (Capacitor only in the android app)
const win: {location: {reload: () => void}; Capacitor?: {isNativePlatform: () => boolean}; [k: string]: unknown} = {
  location: {reload: () => reloads++},
  addEventListener: () => {},
  removeEventListener: () => {},
  confirm: () => (asked.times++, asked.answer),
};
vi.stubGlobal('window', win);
vi.stubGlobal('document', {documentElement: {style: {setProperty: () => {}}}});
// what goes out to a mower's MowBite, the demo answers itself
const fetched: string[] = [];
// what a host answers by the address asked, an Error is one out of reach. anything else answers empty
const answers = new Map<string, Response | Error>();
vi.stubGlobal('fetch', async (url: string) => {
  fetched.push(url);
  const a = answers.get(url);
  if (a instanceof Error) throw a;
  return a ?? new Response('');
});

// a page loaded with what's in this device's storage now
async function open() {
  vi.resetModules();
  return {...(await import('./mowers')), ...(await import('./mqttClient')), ...(await import('./settings'))};
}
type Page = Awaited<ReturnType<typeof open>>;
// where it sends, what it keeps by, its topics and whether it's the demo
const at = (m: Page) => [m.apiBase(), m.mowerKey('mowRate'), m.withPrefix('state'), m.isDemo()];

const A = {id: 'a', name: 'A', host: 'a'};
const B = {id: 'b', name: 'B', host: 'b', prefix: 'b/'};
const ON_A = ['http://a:8082', 'mowRate a', 'state', false];
const ON_B = ['http://b:8082', 'mowRate b', 'b/state', false];
const HOME = ['', 'mowRate', 'state', false];
const DEMO = ['', 'mowRate demo', 'state', true];

describe('parseAddress', () => {
  it('takes a port typed after the host', () => {
    expect(parseAddress('192.168.2.170:8090')).toEqual({host: '192.168.2.170', port: 8090});
    expect(parseAddress(' http://Mower.local:8082/settings ')).toEqual({host: 'mower.local', port: 8082});
  });

  it('has no port without one or with one out of range', () => {
    expect(parseAddress('192.168.2.170')).toEqual({host: '192.168.2.170', port: null});
    expect(parseAddress('https://openmower/')).toEqual({host: 'openmower', port: null});
    expect(parseAddress('openmower:99999')).toEqual({host: 'openmower', port: null});
  });

  it('takes an IPv6 address in brackets', () => {
    expect(parseAddress('http://[FE80::1]:8090')).toEqual({host: '[fe80::1]', port: 8090});
    expect(parseAddress('[::1]')).toEqual({host: '[::1]', port: null});
  });

  it('turns down what is no address', () => {
    for (const typed of ['a b c', '300.1.2.3', '192.168.2', '[::1', '[mower]', 'mower..local', 'http://', 'mäher']) expect(parseAddress(typed)).toBeNull();
  });
});

describe('sameMowBite', () => {
  it('is the same host and port, another port on the same host is another MowBite', () => {
    expect(sameMowBite({host: 'Mower', appPort: 8082}, {host: 'mower'})).toBe(true);
    expect(sameMowBite({host: 'localhost', appPort: 28082}, {host: 'localhost', appPort: 38082})).toBe(false);
    expect(sameMowBite({host: 'a'}, {host: 'b'})).toBe(false);
  });
});

describe('mowerByAddress', () => {
  const home = {id: 'h', name: 'H', host: 'openmower'};
  const ip = {id: 'i', name: 'I', host: '192.168.2.170'};
  const sim = {id: 's1', name: 'S1', host: 'pc', appPort: 28082};
  const sim2 = {id: 's2', name: 'S2', host: 'pc', appPort: 38082};
  const list = [home, ip, sim, sim2];

  it('finds the same host and port, written any way', () => {
    expect(mowerByAddress('http://openmower:8082', list)).toBe(home);
    expect(mowerByAddress('http://OpenMower:8082/', list)).toBe(home);
    expect(mowerByAddress('http://pc:38082', list)).toBe(sim2);
  });

  it('takes the only one on that host when the port differs, never one of two', () => {
    expect(mowerByAddress('https://openmower', list)).toBe(home);
    expect(mowerByAddress('http://192.168.2.170:8090', list)).toBe(ip);
    expect(mowerByAddress('http://pc:48082', list)).toBeUndefined();
  });

  it('finds none for another host or no address', () => {
    expect(mowerByAddress('http://openmower.local:8082', list)).toBeUndefined();
    expect(mowerByAddress('', list)).toBeUndefined();
  });
});

describe("MowBite's port on a mower", () => {
  const C = {id: 'c', name: 'C', host: 'c', appPort: 8090};
  const list = [A, {...B, appPort: 8082}, C];

  it("is the container's on OpenMower and the OS's own once the mower said it runs MowBite OS", async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: list}));
    stored.set('mower', 'b');
    const m = await open();
    expect(m.apiBase()).toBe('http://b:8082');
    m.noteOs(true);
    expect(m.mowerList().map(m.mowerBase)).toEqual(['http://a:8082', 'http://b:80', 'http://c:8090']);
    expect(m.mowerByAddress('http://b', m.mowerList())?.id).toBe('b');
    // kept for the next page, until it runs OpenMower again
    const next = await open();
    expect(next.apiBase()).toBe('http://b:80');
    expect(next.keptOs()).toBe(true);
    next.noteOs(false);
    expect(next.apiBase()).toBe('http://b:8082');
    expect(next.keptOs()).toBe(false);
  });

  it('stays the one typed for it on MowBite OS too', async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: list}));
    stored.set('mower', 'c');
    const m = await open();
    m.noteOs(true);
    expect(m.apiBase()).toBe('http://c:8090');
  });

  it("keeps nothing for the mower the page comes from or the demo, and goes with a mower taken out", async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: list}));
    (await open()).noteOs(true);
    stored.set('mower', 'demo');
    (await open()).noteOs(true);
    expect([...stored.keys()].sort()).toEqual(['appSettings', 'mower']);
    stored.set('mower', 'b');
    const m = await open();
    m.noteOs(true);
    m.forgetMowerKeys('b');
    expect([...stored.keys()].sort()).toEqual(['appSettings', 'mower']);
  });
});

describe('whether MowBite OS serves the app at a host', () => {
  const says = async (answer: Response | Error) => {
    answers.set('http://tron:80/app.json', answer);
    const m = await open();
    return m.osServesApp('tron');
  };

  it("is told by its app.json naming the app, nothing else there counts", async () => {
    expect(await says(new Response(JSON.stringify({schema: 1, owner: 'mowbite-app', version: '1.5.0'})))).toBe(true);
    expect(await says(new Response(JSON.stringify({owner: 'someone'})))).toBe(false);
    expect(await says(new Response('null'))).toBe(false);
    expect(await says(new Response('<html></html>'))).toBe(false);
    expect(await says(new Response('', {status: 404}))).toBe(false);
    // out of reach, or an answer another origin may not read
    expect(await says(new TypeError('Failed to fetch'))).toBe(false);
    answers.clear();
  });
});

describe('mowerKey', () => {
  it('keys what is kept by the mower looked at, the one the page comes from by the key alone', async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [{id: 't', name: 'Tron', host: 't'}]}));
    expect((await open()).mowerKey('trackCleared')).toBe('trackCleared');
    stored.set('mower', 't');
    expect((await open()).mowerKey('trackCleared')).toBe('trackCleared t');
  });
});

describe('the mower a page looks at', () => {
  it('stays the one it was opened with while another tab picks another one or the demo', async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [A, B]}));
    stored.set('mower', 'b');
    const m = await open();
    expect(at(m)).toEqual(ON_B);
    stored.set('mower', 'a');
    expect(at(m)).toEqual(ON_B);
    stored.set('mower', 'demo');
    expect(at(m)).toEqual(ON_B);
    fetched.length = 0;
    await m.mowerFetch(m.apiBase() + '/cgi-bin/schedule');
    expect(fetched).toEqual(['http://b:8082/cgi-bin/schedule']);
  });

  it('in the demo stays the demo when another tab leaves it: nothing goes to a mower, nothing is kept', async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [A]}));
    stored.set('mower', 'demo');
    const m = await open();
    expect(at(m)).toEqual(DEMO);
    stored.delete('mower');
    expect(at(m)).toEqual(DEMO);
    fetched.length = 0;
    const res = await m.mowerFetch(m.apiBase() + '/cgi-bin/schedule', {method: 'POST', body: 'enabled 0\n'});
    expect(await res.text()).toBe('enabled 0\n');
    expect(fetched).toEqual([]);
    m.saveSettings({...m.settingsStore.snapshot(), grass: false});
    expect([...stored]).toEqual([['appSettings', JSON.stringify({mowers: [A]})]]);
  });

  it('switches by its own pick, into the demo and out of it, each time after the reload it makes', async () => {
    vi.useFakeTimers();
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [A, B]}));
    let m = await open();
    expect(at(m)).toEqual(HOME);
    for (const [pick, then] of [
      ['b', ON_B],
      ['demo', DEMO],
      ['', HOME],
    ] as const) {
      reloads = 0;
      const was = at(m);
      m.selectMower(pick);
      await vi.runAllTimersAsync();
      expect(reloads).toBe(1);
      // what still comes in until the reload is the one it had
      expect(at(m)).toEqual(was);
      m = await open();
      expect(at(m)).toEqual(then);
    }
    vi.useRealTimers();
  });

  it('leaving the demo goes back to the mower looked at before it, in the app and in a browser', async () => {
    vi.useFakeTimers();
    for (const app of [true, false]) {
      if (app) win.Capacitor = {isNativePlatform: () => true};
      stored.clear();
      stored.set(app ? 'appMowers' : 'appSettings', JSON.stringify(app ? [A, B] : {mowers: [A, B]}));
      stored.set('mower', 'b');
      let m = await open();
      m.selectMower('demo');
      await vi.runAllTimersAsync();
      m = await open();
      expect(at(m)).toEqual(DEMO);
      m.leaveDemo();
      await vi.runAllTimersAsync();
      m = await open();
      expect(at(m)).toEqual(ON_B);
      expect(stored.has('mowerBeforeDemo')).toBe(false);
      delete win.Capacitor;
    }
    vi.useRealTimers();
  });

  it('with something unsaved asks before the switch is written, a no keeps everything, a yes asked before is not asked again', async () => {
    vi.useFakeTimers();
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [A, B]}));
    stored.set('mower', 'a');
    const m = await open();
    const {guardLeaving, leaveFirst} = await import('./leaving');
    guardLeaving('map', {text: () => 'map'});
    reloads = 0;
    asked.times = 0;
    asked.answer = false;
    m.selectMower('b');
    await vi.runAllTimersAsync();
    expect([asked.times, reloads, stored.get('mower')]).toEqual([1, 0, 'a']);
    asked.answer = true;
    m.selectMower('b', leaveFirst());
    await vi.runAllTimersAsync();
    expect([asked.times, reloads, stored.get('mower')]).toEqual([2, 1, 'b']);
    guardLeaving('map', null);
    vi.useRealTimers();
  });

  it('taken out of the list here it stays the one it talks to until the reload, then the page is its own', async () => {
    vi.useFakeTimers();
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [A, B]}));
    stored.set('mower', 'b');
    let m = await open();
    expect(at(m)).toEqual(ON_B);
    m.saveSettings({...m.settingsStore.snapshot(), mowers: [A]});
    expect(at(m)).toEqual(ON_B);
    m.leaveRemoved();
    await vi.runAllTimersAsync();
    m = await open();
    expect(at(m)).toEqual(HOME);
    vi.useRealTimers();
  });

  it('in the app stays on its mower while the list changes, after the reload it is the first one left', async () => {
    win.Capacitor = {isNativePlatform: () => true};
    stored.clear();
    stored.set('appMowers', JSON.stringify([A, B]));
    let m = await open();
    // none picked: the first one
    expect(at(m)).toEqual(ON_A);
    stored.set('appMowers', JSON.stringify([{...A, host: 'a2'}, B]));
    expect(at(m)).toEqual(ON_A);
    m.saveAppMowers([B]);
    expect(at(m)).toEqual(ON_A);
    m = await open();
    expect(at(m)).toEqual(ON_B);
    delete win.Capacitor;
  });
});

describe('the colors set before anything is drawn', () => {
  // a color the inline script in <head> sets, before any of the app runs
  const boot = (m: Page, key = 'mower') => {
    const set = new Map<string, string>();
    const style = {setProperty: (k: string, v: string) => set.set(k, v)};
    new Function('document', 'window', 'localStorage', m.colorBootScript())({documentElement: {style}}, win, localStorage);
    return set.get(`--c-${key}`);
  };
  // everything it sets, and what the app sets once it runs
  const allSet = (m: Page) => {
    const [early, late] = [new Map<string, string>(), new Map<string, string>()];
    const on = (set: Map<string, string>) => ({documentElement: {style: {setProperty: (k: string, v: string) => void (v && set.set(k, v))}}});
    new Function('document', 'window', 'localStorage', m.colorBootScript())(on(early), win, localStorage);
    const page = document;
    vi.stubGlobal('document', on(late));
    m.applyLooks(m.settingsStore.snapshot());
    vi.stubGlobal('document', page);
    return [early, late].map((set) => Object.fromEntries([...set].sort()));
  };
  const colorOn = async (id: string | null, color?: string) => {
    if (id === null) stored.delete('mower');
    else stored.set('mower', id);
    const m = await open();
    if (color) m.saveSettings({...m.settingsStore.snapshot(), colors: {mower: color}});
    return m;
  };

  it("in the app are the ones of the mower looked at, not the last one's saved", async () => {
    win.Capacitor = {isNativePlatform: () => true};
    stored.clear();
    stored.set('appMowers', JSON.stringify([A, B]));
    await colorOn('b', '#0000ff');
    await colorOn('a', '#ff0000');
    let m = await colorOn('b');
    expect([boot(m), m.settingsStore.snapshot().colors?.mower]).toEqual(['#0000ff', '#0000ff']);
    // none picked: the first one
    m = await colorOn(null);
    expect([boot(m), m.settingsStore.snapshot().colors?.mower]).toEqual(['#ff0000', '#ff0000']);
    delete win.Capacitor;
  });

  it("in a browser are the app's, the same for every mower", async () => {
    stored.clear();
    stored.set('appSettings', JSON.stringify({mowers: [A, B]}));
    await colorOn('b', '#0000ff');
    const m = await colorOn('a');
    expect([boot(m), m.settingsStore.snapshot().colors?.mower]).toEqual(['#0000ff', '#0000ff']);
  });

  it("draw the strip the blade cut in the track's own color unless it has one itself, before and once the app runs", async () => {
    stored.clear();
    const strip = async (colors: Record<string, string>) => {
      stored.set('appSettings', JSON.stringify({colors}));
      const m = await open();
      const swath = THINGS.find((t) => t.key === 'swath')!;
      expect(m.colorOf(swath, m.settingsStore.snapshot().colors)).toBe(boot(m, 'swath'));
      return [boot(m, 'track'), boot(m, 'swath')];
    };
    const [track, swath] = await strip({});
    expect(await strip({mow: '#00ff00'})).toEqual([track, swath]);
    expect(await strip({track: '#ff0000'})).toEqual(['#ff0000', '#ff0000']);
    expect(await strip({track: '#ff0000', swath: '#0000ff'})).toEqual(['#ff0000', '#0000ff']);
    expect(await strip({swath: '#0000ff'})).toEqual([track, '#0000ff']);
  });

  it('are set with the lines, sizes and opacities picked, the same before and once the app runs', async () => {
    stored.clear();
    const own = async (kept: object) => {
      stored.set('appSettings', JSON.stringify(kept));
      const [early, late] = allSet(await open());
      expect(early).toEqual(late);
      return Object.fromEntries(Object.entries(late).filter(([k]) => !k.startsWith('--c-')));
    };
    expect(await own({})).toEqual({});
    expect(await own({colors: {mow: '#0000ff', stripes: '#ff0000'}})).toEqual({
      '--own-mow': '#0000ff',
      ...Object.fromEntries(['stripes', 'planTurns', 'planTransit', 'planMopUp'].map((k) => [`--own-${k}`, '#ff0000'])),
    });
    expect(
      await own({
        mapThings: {track: {dash: 'dotted', width: 'thick', opacity: 0.3}, order: {size: 'large'}, margins: {opacity: 0.1}, edge: {dash: 'solid'}, mow: {opacity: 7}},
      }),
    ).toEqual({
      '--w-track': '3px',
      '--d-track': '0 calc(3px + 1.6 * var(--w-track, 1.5px))',
      '--l-track': 'round',
      '--o-track': '0.3',
      '--s-order': 'scale(1.35)',
      '--o-margins': '0.5',
      '--d-edge': 'none',
      '--l-edge': 'butt',
      '--o-mow': '1',
    });
    // a world of colors goes under what's picked, for lines and warnings in the garden style too
    const safe = await own({palette: 'safe', colors: {nav: '#0000ff'}, mapThings: {mow: {opacity: 0.3}}});
    expect([safe['--own-obstacle'], safe['--o-obstacle'], safe['--own-nav'], safe['--o-mow'], safe['--own-margins'], safe['--o-margins']]).toEqual(['#ff8a1f', '0.9', '#0000ff', '0.3', '#ff9800', undefined]);
    expect(await own({palette: 'gone'})).toEqual({});
    // what takes over another one's color does so with the world's, in the plain style only
    const from = async (kept: object) => {
      stored.set('appSettings', JSON.stringify(kept));
      const set = allSet(await open()).map((s) => ['--c-order', '--c-keptOut', '--own-order'].map((k) => s[k]));
      expect(set[0]).toEqual(set[1]);
      return set[0];
    };
    expect(await from({palette: 'safe'})).toEqual(['#2f9c8c', '#ffe14d', undefined]);
    expect(await from({palette: 'safe', colors: {mow: '#0000ff', keptOut: '#ff0000'}})).toEqual(['#0000ff', '#ff0000', undefined]);
    // what doesn't fit is left out
    expect(await own({mapThings: {track: {dash: 'zigzag', width: 4, opacity: 'much'}, gone: {width: 'thick'}, grid: null}})).toEqual({});
  });

  it('are the defaults where what is kept here does not read', async () => {
    stored.clear();
    stored.set('appSettings', '{');
    const m = await open();
    expect(boot(m, 'mow')).toBe(m.defaultColor('mow'));
  });
});

describe('a mower taken out of the list', () => {
  it("takes what this device kept for it, not what it kept for one whose id starts the same nor the device's own", async () => {
    const AB = {id: 'ab', name: 'AB', host: 'ab'};
    stored.clear();
    const of = (id: string) => [`mowRate ${id}`, `trackCleared ${id}`, `appSettings:${id}`, `appSettingsBefore:${id}`, `mowbite.mqtt5.ws://${id}:9001|`];
    for (const k of [...of('a'), ...of('ab'), 'mowRate', 'appSettings', 'appSettings:', 'mower', 'mapGrid']) stored.set(k, '1');
    const m = await open();
    m.forgetMowerKeys('a');
    m.forgetOwnSettings('a');
    m.forgetMqtt5(A, [AB]);
    expect([...stored.keys()].sort()).toEqual([...of('ab'), 'mowRate', 'appSettings', 'appSettings:', 'mower', 'mapGrid'].sort());
  });

  it("keeps what's kept for its broker when another one left in the list talks to the same", async () => {
    stored.clear();
    stored.set('mowbite.mqtt5.ws://a:9001|', '1');
    const m = await open();
    m.forgetMqtt5(A, [{...A, id: 'a2', appPort: 8090}]);
    expect(stored.has('mowbite.mqtt5.ws://a:9001|')).toBe(true);
  });
});

describe('a port as typed', () => {
  it('is a whole number from 1 to 65535', () => {
    expect(portOf('8082')).toBe(8082);
    expect(portOf(' 65535 ')).toBe(65535);
    for (const t of ['0', '-1', '65536', '8082.5', 'abc', '', '1e3']) expect(portOf(t), t).toBeNull();
  });

  it('after an address is told apart from none', () => {
    expect(addressPortBad('openmower:99999')).toBe(true);
    expect(addressPortBad('openmower:123456')).toBe(true);
    expect(parseAddress('openmower:123456')).toEqual({host: 'openmower', port: null});
    expect(addressPortBad('openmower:8082')).toBe(false);
    expect(addressPortBad('openmower')).toBe(false);
    expect(addressPortBad('[::1]')).toBe(false);
  });
});
