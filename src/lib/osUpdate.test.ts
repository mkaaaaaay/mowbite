import {describe, expect, it, vi} from 'vitest';
import {MAKERS_OFF} from './demo/host';
import {demoUpdates} from './demo/update';
import {reasonSentence} from './events';
import de from './i18n/de';
import {RPC, TOPIC} from './openmower';
import {
  apiMisfit,
  appTooOld,
  goingBack,
  INSTALLER,
  inWindow,
  loadNews,
  lostText,
  makersKernel,
  netLook,
  newsLines,
  nextByItself,
  ORIGIN_TEXT,
  partsOf,
  partVersion,
  runningMisfit,
  runSteps,
  runTarget,
  runsByItself,
  systemReturns,
  systemsOf,
  versionInText,
  versionLabel,
  versionName,
  wentBackByHand,
  type Base,
  type Component,
  type Kernel,
  type Origin,
  type UpdateStatus,
} from './osUpdate';

vi.mock('./updates', async (original) => ({...(await original<typeof import('./updates')>()), APP_VERSION: '1.5.0'}));
const running = vi.hoisted(() => ({info: null as object | null}));
vi.mock('./mowerOs', async (original) => ({...(await original<typeof import('./mowerOs')>()), knownSystemInfo: () => running.info}));

const mower = vi.hoisted(() => ({sent: [] as unknown[], methods: {} as Record<string, (p: unknown) => unknown>}));
vi.mock('./rpc', async (original) => ({
  ...(await original<typeof import('./rpc')>()),
  callRpc: async (method: string, params: unknown) => {
    mower.sent.push([method, params]);
    return mower.methods[method](params);
  },
}));

const v = (revision: string, version: string | null = null) => ({revision, version, date: 1794000000});
const part = (id: string, more: Partial<Component> = {}): Component => ({
  id,
  name: id,
  running: v(`${id}-now`),
  available: null,
  previous: null,
  installed_at: null,
  crashes_since_install: 0,
  auto: true,
  ...more,
});
const newer = (id: string, more: Partial<NonNullable<Component['available']>> = {}) => ({...v(`${id}-new`), min_app: null, blocked: null, ...more});
const status = (components: Component[], run: Partial<UpdateStatus> = {}): UpdateStatus => ({
  phase: 'idle',
  component: null,
  revision: null,
  reason: null,
  components,
  auto: {enabled: true, from: '02:00', to: '05:00'},
  last: null,
  ...run,
});

describe("the steps of MowBite OS's update going on", () => {
  it('has the gate for MowBite OS and its planner', () => {
    const s = status([part('os', {available: newer('os')})], {phase: 'waiting_gate', component: 'os', revision: 'os-new', reason: 'BUSY'});
    expect(runSteps(s)).toEqual({steps: ['verifying', 'unpacking', 'waiting_gate', 'switching', 'checking'], now: 2});
  });

  it('has none for the app and the host, passing it counts as about to switch', () => {
    const s = status([part('host', {available: newer('host')})], {phase: 'waiting_gate', component: 'host', revision: 'host-new'});
    expect(runSteps(s)).toEqual({steps: ['verifying', 'unpacking', 'switching', 'checking'], now: 2});
  });

  it('has nothing to check or unpack on the way back', () => {
    const s = status([part('planner', {previous: v('planner-old')})], {phase: 'switching', component: 'planner', revision: 'planner-old'});
    expect(goingBack(s)).toBe(true);
    expect(runSteps(s)).toEqual({steps: ['waiting_gate', 'switching', 'checking'], now: 1});
  });

  it('leads to the new version or the one before, by its revision', () => {
    const c = part('planner', {available: newer('planner'), previous: v('planner-old', '1.3.2')});
    expect(runTarget(status([c], {phase: 'verifying', component: 'planner', revision: 'planner-new'}))?.revision).toBe('planner-new');
    expect(runTarget(status([c], {phase: 'switching', component: 'planner', revision: 'planner-old'}))?.version).toBe('1.3.2');
    expect(runTarget(status([c]))).toBeUndefined();
  });

  it('goes back to the version MowBite OS brings along when it names none', () => {
    const planner = part('planner', {previous: v('planner-old', '1.3.2')});
    const s = status([planner], {phase: 'waiting_gate', component: 'planner', revision: null});
    expect(goingBack(s)).toBe(true);
    expect(runSteps(s)).toEqual({steps: ['waiting_gate', 'switching', 'checking'], now: 0});
    expect(goingBack(status([planner]))).toBe(false);
  });

  it('takes a part it does not know as gated once it waits with a reason', () => {
    const s = status([part('lidar', {available: newer('lidar')})], {phase: 'waiting_gate', component: 'lidar', revision: 'lidar-new', reason: 'NO_DOCK_CONTACT'});
    expect(runSteps(s).steps).toContain('waiting_gate');
  });
});

describe('the kernel of a Tron', () => {
  const kernel = (more: Partial<Kernel> = {}): Kernel => ({
    ...part('kernel', {running: v('6.12.69-12-mowbite'), auto: false}),
    slot: 'boot',
    vendor_exit: false,
    fallback: null,
    times: {expected_s: 60, guide_after_s: 180, battery_after_s: 1080, check_s: 600},
    restart: null,
    ...more,
  });
  const at = (k: Kernel, run: Partial<UpdateStatus> = {}) => status([part('os')], {kernel: k, component: 'kernel', ...run});

  it('is a part beside the others, waiting at the gate too', () => {
    const s = at(kernel({available: newer('kernel')}), {phase: 'verifying', revision: 'kernel-new'});
    expect(partsOf(s).map((c) => c.id)).toEqual(['os', 'kernel']);
    expect(partsOf(status([part('os')], {kernel: null})).map((c) => c.id)).toEqual(['os']);
    expect(runSteps(s)).toEqual({steps: ['verifying', 'unpacking', 'waiting_gate', 'switching', 'checking'], now: 0});
  });

  it('is called by its release, and held back when the mower left it by itself', () => {
    const fallback = {reason: 'UNHEALTHY', release: 'kernel-new', t: 7};
    const shown = (k: Kernel) => systemsOf(at(k))[0];
    const k = shown(kernel({available: newer('kernel'), fallback}));
    expect(k.running?.version).toBe('6.12.69-12-mowbite');
    expect(k.available).toMatchObject({version: 'kernel-new', blocked: {reason: 'KERNEL_FELL_BACK', result: 'rolled_back', t: 7}});
    // another one than the one it left, and one the mower holds back itself
    expect(shown(kernel({available: newer('kernel'), fallback: {...fallback, release: 'kernel-old'}})).available?.blocked).toBeNull();
    const byHand = {reason: 'ROLLED_BACK_BY_HAND', result: 'rolled_back' as const, t: 9};
    expect(shown(kernel({available: newer('kernel', {blocked: byHand}), fallback})).available?.blocked).toEqual(byHand);
  });

  it("is the maker's by its name, the base system never", () => {
    expect(['5.10.209', '6.12.69-12-mowbite', '5.10.209-mowbite-test'].map((name) => makersKernel('kernel', v(name)))).toEqual([true, false, true]);
    expect(makersKernel('base', v('installer'))).toBe(false);
  });

  it('tells what goes with the one before, nothing with a host that does not say', () => {
    const off = (more: Partial<Kernel>) => systemsOf(at(kernel(more)))[0].previousOff;
    expect(off({previous_features_off: {remote: 'KERNEL_VENDOR', new_one: 'KERNEL_VENDOR'}})).toEqual(['remote', 'new_one']);
    expect([off({previous_features_off: {}}), off({})]).toEqual([[], []]);
  });

  it('has a word for each of them, in one order, the modem last and with its VPN', () => {
    expect(lostText(Object.keys(MAKERS_OFF))).toBe('Remote access, Wi-Fi extender, Mobile data and SMS');
    expect(lostText(['cellular_vpn', 'repeater'])).toBe('Wi-Fi extender, VPN over mobile data');
    for (const k of Object.keys(MAKERS_OFF)) expect(lostText([k]) === '', k).toBe(k === 'watchdog_reboot');
    expect([lostText([]), lostText(['new_one'])]).toEqual(['', '']);
  });

  it('is never what the automatic update installs next', () => {
    expect(nextByItself(at(kernel({available: newer('kernel')})))).toBeUndefined();
  });

  it('held after its update failed: on the way back to the previous kernel (api 117)', () => {
    const last = {result: 'failed', reason: 'UNHEALTHY', message: '', revision: 'kernel-new', component: 'kernel', t: 7} as const;
    const held = (more: Partial<UpdateStatus> = {}) => at(kernel(), {component: null, kernel_trial_hold: true, last, ...more});
    expect(systemReturns(held())).toBe(true);
    for (const more of [{kernel_trial_hold: false}, {phase: 'checking'}, {last: null}, {last: {...last, component: 'os'}}, {last: {...last, result: 'rolled_back'}}] as Partial<UpdateStatus>[])
      expect(systemReturns(held(more)), JSON.stringify(more)).toBe(false);
  });

  it('says why its update is held up or failed in its own words, the other parts in theirs', () => {
    expect(reasonSentence('OS_TOO_OLD', 'UPDATE', {component: 'kernel'})).toBe('This kernel update needs a newer version of MowBite OS.');
    expect(reasonSentence('OS_TOO_OLD', 'UPDATE', {component: 'app'})).toBe('This version of the app needs a newer version of MowBite OS.');
    expect(reasonSentence('UNHEALTHY', 'UPDATE', {component: 'kernel'})).toBe("The mower doesn't run properly with the new kernel.");
    expect(reasonSentence('UNHEALTHY', 'UPDATE', {component: 'os'})).toBe("The mower didn't run properly after the update.");
  });

  it('goes on or back also once the kernel it leads to runs', () => {
    const on = kernel({running: v('new'), previous: v('fixed'), slot: 'recovery'});
    expect(goingBack(at(on, {phase: 'checking', revision: 'new'}))).toBe(false);
    expect(runTarget(at(on, {phase: 'checking', revision: 'new'}))?.revision).toBe('new');
    expect(goingBack(at(on, {phase: 'switching', revision: 'fixed'}))).toBe(true);
    // restarted: the fixed one has none before it
    expect(goingBack(at(kernel({running: v('fixed')}), {phase: 'checking', revision: 'fixed'}))).toBe(true);
    // fell back while it was checked: still the update to the new one
    expect(goingBack(at(kernel({running: v('fixed')}), {phase: 'checking', revision: 'new'}))).toBe(false);
  });

  it('went back by hand when the fixed one was installed last, also with nothing newer there', () => {
    const last = (revision: string) => ({result: 'installed' as const, reason: null, message: '', revision, component: 'kernel', t: 1});
    expect(wentBackByHand(at(kernel({running: v('fixed')}), {last: last('fixed')}))).toBe(true);
    expect(wentBackByHand(at(kernel({running: v('new'), slot: 'recovery'}), {last: last('new')}))).toBe(false);
  });
});

describe('the base system of a Tron', () => {
  const base = (more: Partial<Base> = {}): Base => ({
    ...part('base', {running: v(INSTALLER, '1'), auto: false}),
    fallback: null,
    times: {expected_s: 90, guide_after_s: 240, battery_after_s: 1500, check_s: 900},
    restart: null,
    ...more,
  });
  const at = (b: Base, run: Partial<UpdateStatus> = {}) => status([part('os')], {base: b, component: 'base', ...run});

  it('is a part beside the others, waiting at the gate, never what the automatic update installs next', () => {
    const s = at(base({available: newer('base')}), {phase: 'verifying', revision: 'base-new'});
    expect(partsOf(s).map((c) => c.id)).toEqual(['os', 'base']);
    expect(runSteps(s)).toEqual({steps: ['verifying', 'unpacking', 'waiting_gate', 'switching', 'checking'], now: 0});
    expect(nextByItself(at(base({available: newer('base')})))).toBeUndefined();
  });

  it('is not a part of a mower that takes none', () => {
    for (const none of [null, undefined]) expect(partsOf(status([part('os')], {base: none})).map((c) => c.id)).toEqual(['os']);
  });

  it('is held back when the mower left it by itself', () => {
    const fallback = {reason: 'UNHEALTHY', revision: 'base-new', t: 7};
    const shown = (b: Base) => systemsOf(at(b))[0].available;
    expect(shown(base({available: newer('base'), fallback}))?.blocked).toEqual({reason: 'BASE_FELL_BACK', result: 'rolled_back', t: 7});
    expect(shown(base({available: newer('base'), fallback: {...fallback, revision: 'base-old'}}))?.blocked).toBeNull();
  });

  it('goes on or back also once the one it leads to runs, the way back to an earlier package too', () => {
    const on = base({running: v('new'), previous: v('old')});
    expect(goingBack(at(on, {phase: 'checking', revision: 'new', base_trial_hold: true}))).toBe(false);
    expect(goingBack(at(on, {phase: 'waiting_gate', revision: 'old'}))).toBe(true);
    expect(goingBack(at(base({running: v('old'), previous: v(INSTALLER)}), {phase: 'checking', revision: 'old', base_trial_hold: false}))).toBe(true);
    expect(goingBack(at(base(), {phase: 'checking', revision: INSTALLER}))).toBe(true);
    // fell back while it was checked: still the update to the new one
    expect(goingBack(at(base(), {phase: 'checking', revision: 'new'}))).toBe(false);
  });

  it('went back by hand to the one of the installer or to an earlier package', () => {
    const last = (revision: string) => ({result: 'installed' as const, reason: null, message: '', revision, component: 'base', t: 1});
    const byHand = {reason: 'ROLLED_BACK_BY_HAND', result: 'rolled_back' as const, t: 9};
    expect(wentBackByHand(at(base(), {last: last(INSTALLER)}))).toBe(true);
    expect(wentBackByHand(at(base({running: v('old'), available: newer('base', {blocked: byHand})}), {last: last('old')}))).toBe(true);
    expect(wentBackByHand(at(base({running: v('new')}), {last: last('new')}))).toBe(false);
  });

  it('held after its update failed: on the way back to the one before', () => {
    const last = {result: 'failed', reason: 'UNHEALTHY', message: '', revision: 'base-new', component: 'base', t: 7} as const;
    expect(systemReturns(at(base(), {component: null, base_trial_hold: true, last}))).toBe(true);
    // the kernel's failed update says nothing about a base system on trial
    expect(systemReturns(at(base(), {component: null, base_trial_hold: true, last: {...last, component: 'kernel'}}))).toBe(false);
  });

  it('says why its update is held up in its own words', () => {
    expect(reasonSentence('OS_TOO_OLD', 'UPDATE', {component: 'base'})).toBe('This base system update needs a newer version of MowBite OS.');
  });
});

describe('what the automatic update installs next', () => {
  it('takes the host first, MowBite OS last', () => {
    const s = status([part('os', {available: newer('os')}), part('planner'), part('app', {available: newer('app')}), part('host')]);
    expect(nextByItself(s)?.id).toBe('app');
  });

  it('leaves out what is held back and what needs a newer app', () => {
    const held = newer('app', {blocked: {reason: 'UNHEALTHY', result: 'rolled_back', t: 1}});
    const s = status([part('os', {available: newer('os', {min_app: '1.6.0'})}), part('app', {available: held})]);
    expect(appTooOld(s.components[0].available)).toBe(true);
    expect(appTooOld(newer('os', {min_app: '1.5.0'}))).toBe(false);
    expect(nextByItself(s)).toBeUndefined();
  });

  it("speaks the api of an OS of the app's break from min on, one without a break up to max, one that doesn't say always", () => {
    const own = {min: 11, max: 33, break: 1};
    const os = (api: number | null, api_break?: number | null) => newer('os', {api, api_break});
    expect(apiMisfit(os(40, 1), own)).toBeNull();
    expect(apiMisfit(os(40, 2), own)).toBe('APP_API_BREAK');
    expect(apiMisfit(os(10, 1), own)).toBe('OS_TOO_OLD');
    expect(apiMisfit(os(33, null), own)).toBeNull();
    expect(apiMisfit(os(34), own)).toBe('APP_API_BREAK');
    expect(apiMisfit(os(null, null), own)).toBeNull();
    expect(apiMisfit(newer('planner'), own)).toBeNull();
    // the MowBite OS that runs, by the same rule; OpenMower and an OS not known yet never
    const runs = (info: object | null) => ((running.info = info), runningMisfit(own));
    expect(runs({name: 'mowbite-os', api: 52, api_break: 1})).toBeNull();
    expect(runs({name: 'mowbite-os', api: 52, api_break: 2})).toBe('APP_API_BREAK');
    expect(runs({name: 'mowbite-os', api: 10, api_break: 1})).toBe('OS_TOO_OLD');
    expect(runs({name: 'OpenMower'})).toBeNull();
    expect(runs(null)).toBeNull();
    // a note only, the automatic update still takes it
    const s = status([part('os', {available: os(40, 2)})]);
    expect(nextByItself(s)?.id).toBe('os');
  });
});

describe('how the last one ended', () => {
  const last = {result: 'installed' as const, reason: null, message: '', revision: 'planner-old', component: 'planner', t: 5};
  it('went back by hand when the version left is held back for that', () => {
    const left = newer('planner', {blocked: {reason: 'ROLLED_BACK_BY_HAND', result: 'rolled_back', t: 5}});
    expect(wentBackByHand(status([part('planner', {available: left})], {last}))).toBe(true);
    expect(wentBackByHand(status([part('planner')], {last}))).toBe(false);
  });
});

describe("the night's window", () => {
  const at = (h: number, m = 0) => new Date(2026, 10, 12, h, m);
  it('ends before its last minute', () => {
    const auto = {enabled: true, from: '02:00', to: '05:00'};
    expect([at(1, 59), at(2), at(4, 59), at(5)].map((t) => inWindow(auto, t))).toEqual([false, true, true, false]);
  });

  it('is the automatic update for one going on in it that was not started from here', () => {
    const s = status([part('os', {available: newer('os')})], {phase: 'waiting_gate', component: 'os', revision: 'os-new', reason: 'BUSY'});
    expect(runsByItself(s, at(3))).toBe(true);
    expect(runsByItself(s, at(12))).toBe(false);
    expect(runsByItself({...s, auto: {...s.auto, enabled: false}}, at(3))).toBe(false);
  });

  it('goes over midnight when it ends before it starts', () => {
    const auto = {enabled: true, from: '23:00', to: '01:00'};
    expect([at(22, 59), at(23), at(0, 30), at(1)].map((t) => inWindow(auto, t))).toEqual([false, true, true, false]);
  });
});

describe('a version in words', () => {
  it('has its number and day, MowBite OS only the day, one without either its revision', () => {
    expect(versionLabel(v('abc', '1.4.0'))).toMatch(/^1\.4\.0 of \d\d\/\d\d\/2026$/);
    expect(versionLabel(v('abc'))).toMatch(/^Version from \d\d\/\d\d\/2026$/);
    expect(versionLabel({revision: '0123456789abcdef', version: null, date: null})).toBe('0123456');
  });

  it('names one without a number by its day, short on a button and in full in a sentence', () => {
    expect(versionName(v('abc'))).toMatch(/^\d\d\/\d\d$/);
    expect(partVersion('MowBite OS', v('abc'))).toMatch(/^MowBite OS from \d\d\/\d\d\/2026$/);
    expect(versionInText(v('abc'))).toMatch(/^the version from \d\d\/\d\d\/2026$/);
    expect(partVersion('MowBite Planner', v('abc', '1.3.2'))).toBe('MowBite Planner 1.3.2');
    expect(versionInText(v('abc', '1.3.2'))).toBe('1.3.2');
  });
});

describe('the last look on the net', () => {
  const origin = (more: Partial<Origin> = {}): Origin => ({channel: 'stable', url: 'https://x.test/index.json', downloading: false, ...more});

  it('has words in english and german for every result', () => {
    expect(Object.entries(ORIGIN_TEXT).filter(([, en]) => !en || !de[en])).toEqual([]);
  });

  it('is not asked yet before the first, looking while it downloads', () => {
    expect(netLook(origin())).toEqual({text: 'Not checked online yet.', bad: false});
    expect(netLook(origin({downloading: true, result: 'ok', checked_at: 1794000000})).text).toBe('Checking online now…');
  });

  it('tells how it ended and when, all but ok as gone wrong', () => {
    expect(netLook(origin({result: 'ok', checked_at: 1794000000}))).toEqual({text: ORIGIN_TEXT.ok, at: 1794000000, bad: false});
    expect(netLook(origin({result: 'unreachable', message: 'timed out', checked_at: 1794000000}))).toEqual({text: ORIGIN_TEXT.unreachable, at: 1794000000, bad: true});
  });

  it("takes a result it doesn't know as failed", () => {
    expect(netLook(origin({result: 'newer' as Origin['result'], checked_at: 1794000000})).text).toBe(ORIGIN_TEXT.failed);
  });
});

describe('what is new in an update', () => {
  const demo = demoUpdates(() => {});
  const parts = (JSON.parse(demo.retained(TOPIC.updateStatus)![0][1]) as UpdateStatus).components;
  const os = parts.find((c) => c.id === 'os')!;
  mower.methods = demo.methods;

  it('is asked for by the part and with the version of the app, and comes for the update shown', async () => {
    expect(parts.filter((c) => c.available?.news).map((c) => c.id)).toEqual(['os']);
    const news = (await loadNews(os.id, os.available!.revision))!;
    expect(mower.sent).toEqual([[RPC.updateNews, {component: 'os', app_version: '1.5.0'}]]);
    expect(news.map((n) => n.revision)).toEqual([os.available!.revision, expect.any(String)]);
    expect(versionLabel(news[0])).toBe(versionLabel(os.available!));
  });
  it('is none for another update than the one shown, that one is on its way', async () => {
    expect(await loadNews(os.id, 'older')).toBeNull();
  });
  it('has one thing a line, in the language asked for', () => {
    const n = {...v('a'), notes: {de: ' Eins\n\nZwei ', en: 'One\r\nTwo\n'}};
    expect([newsLines(n, 'de'), newsLines(n, 'en')]).toEqual([
      ['Eins', 'Zwei'],
      ['One', 'Two'],
    ]);
  });
});
