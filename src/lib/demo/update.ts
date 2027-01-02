import {RPC, TOPIC, UPDATE_GATED} from '../openmower';
import type {Auto, Base, Chain, Component, Kernel, Last, Origin, OriginResult, SystemId, UpdateStatus, Version} from '../osUpdate';
import {demoCounted} from './crashes';
import {demoFirmware, type DemoOwner} from './firmware';
import {demoFlags, demoOn} from './flags';
import {MAKERS_OFF, REBOOT_TIMES, refuse} from './host';

// MowBite OS's updater for the click tests (update.*), like its host answers: MowBite OS with something new, the app and
// the host, one update at a time through its steps. The demo is an OpenMower and has none, a test switches it on before
// the page loads (window.mowbiteDemoUpdates), with window.mowbiteDemoOwnPlanner a host from before api 141, whose planner
// is a part of its own with a version to go back to. A test sets
// window.mowbiteDemoUpdateGate to a reason to have the gate wait with it (JOB_OPEN lets an update with reset_jobs
// through, SCHEDULED_START starts in 20 minutes), and window.mowbiteDemoUpdateFails to have the new version not come up,
// the mower then goes back. Its release index on the net answers each look with window.mowbiteDemoUpdateNet (a result
// word), ok without it, 'none': it has no index to look at. window.mowbiteDemoOwnSkipped: why the planner's own installation is left aside.
// window.mowbiteDemoUpdateLoads: MowBite OS's update is only found and downloaded by the next look, whose answer still has the
// state before. a number holds it at that percent (43), 'never': nothing comes after the answer.
// window.mowbiteDemoUpdateNews: what is new in the update is 'empty' or never comes ('silent'),
// 'newer' has the next look find another release, 'none' is a mower that can't tell (before api 120).
// With window.mowbiteDemoTrial 'failed' the install of MowBite OS failed last.
// window.mowbiteDemoKernel: a Tron that takes a kernel from the app too, 'fellback' with one that didn't stay before. Its
// gate waits with BATTERY_LOW or NOT_CHARGING as well, and it stays gone in its restart while window.mowbiteDemoKernelGone
// is set. 'new': the new one runs already. window.mowbiteDemoKernelFirst: the name of the one before it, the maker's without
// -mowbite at its end, window.mowbiteDemoKernelOff: {feature: reason} what the mower goes without there, null from an older
// host. window.mowbiteDemoKernelHold: held for a kernel that isn't confirmed, without an update or in its check, 'failed':
// after its update failed. window.mowbiteDemoBase, mowbiteDemoBaseGone and mowbiteDemoBaseHold: the same for its base system. update.start_all
// installs everything there is, window.mowbiteDemoUpdateRefused: {part: reason} what the mower doesn't take of it

const DAY = 86400;
const STEP_MS = 300;
const IDLE: Pick<UpdateStatus, 'phase' | 'component' | 'revision' | 'reason' | 'at' | 'percent' | 'bytes'> = {
  phase: 'idle',
  component: null,
  revision: null,
  reason: null,
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// what MowBite OS's two releases after the one that runs bring. at: days ago
const NEWS = [
  {
    revision: '8b1d44e09a6c2f31',
    version: null,
    at: 0,
    notes: {de: 'Der Mäher fährt ruhiger aus dem Dock.\nRegen wird schneller erkannt.', en: 'The mower leaves the dock more smoothly.\nRain is detected faster.'},
  },
  {revision: '64c0ab7719ee5d02', version: null, at: 1, notes: {de: 'Die Kamera fällt seltener aus.', en: 'The camera drops out less often.'}},
];
const NEWEST = {
  revision: 'd5270c3be81f9a46',
  version: null,
  at: 0,
  notes: {de: 'Der Mäher hält an schmalen Stellen seltener an.', en: 'The mower stops less often in narrow spots.'},
};

// owner: what the firmware of the boards needs of the mower (window.mowbiteDemoBoardFirmware, ./firmware)
export function demoUpdates(deliver: (topic: string, text: string) => void, owner?: DemoOwner) {
  const now = () => Math.floor(Date.now() / 1000);
  const start = now();
  const v = (revision: string, version: string | null, daysAgo: number): Version => ({revision, version, date: start - daysAgo * DAY});
  const part = (id: string, name: string, running: Version, more: Partial<Component> = {}): Component => ({
    id,
    name,
    running,
    available: null,
    previous: null,
    installed_at: running.date,
    crashes_since_install: demoCounted(id),
    auto: false,
    ...more,
  });
  const failed = demoFlags().mowbiteDemoTrial === 'failed';
  const tells = demoFlags().mowbiteDemoUpdateNews === 'none' ? {} : {news: true};
  const why = demoFlags().mowbiteDemoOwnSkipped as string | undefined;
  const skipped = why ? {revision: '5a2e8c11f4b07d96', reason: why} : null;
  const ownPlanner = demoOn('OwnPlanner');
  const components = [
    // a failed first install leaves nothing installed: no current revision, none to go back to
    part(
      'os',
      'MowBite OS',
      v('3f9c2a17d0e4b865', null, 3),
      failed
        ? {running: null, installed_at: null}
        : {available: {...v('8b1d44e09a6c2f31', null, 0), min_app: null, blocked: null, from: 'net', ...tells}, previous: v('c07a91b2e3f5d448', null, 9)},
    ),
    ...(ownPlanner
      ? [part('planner', 'MowBite Planner', v('e41b0d27a93c5f10', '1.4.0', 2), {previous: v('5a2e8c11f4b07d96', '1.3.2', 7), source: 'own', own_skipped: skipped})]
      : []),
    // (the page is the demo's app)
    part('app', 'MowBite App', v('7c1e9aa4d2b35e08', process.env.APP_VERSION ?? '0.0.0', 3), {source: 'bundled', own_skipped: null}),
    part('host', 'MowBite Host', v('2d6f0b93c8e1a457', '1.0.4', 6)),
  ];
  // the two systems under MowBite OS, each with the installer's, a new one, and its switch and words
  const SYSTEMS = {
    base: {
      name: 'MowBite Base',
      flag: 'mowbiteDemoBase',
      fellBack: 'BASE_FELL_BACK',
      confirm: 'BASE_CONFIRM_NEEDED',
      first: v('installer', '1', 40),
      newer: {...v('4be1a77c02d95f36', '2', 1), min_app: null, from: 'inbox' as const},
    },
    kernel: {
      name: 'MowBite Kernel',
      flag: 'mowbiteDemoKernel',
      fellBack: 'KERNEL_FELL_BACK',
      confirm: 'KERNEL_CONFIRM_NEEDED',
      first: v((demoFlags().mowbiteDemoKernelFirst as string | undefined) ?? '6.12.69-12-mowbite', null, 0),
      newer: {...v('6.12.71-14-mowbite', null, 1), min_app: null, from: 'net' as const},
    },
  };
  const systemId = (id: string | undefined): SystemId | null => (id === 'base' || id === 'kernel' ? id : null);
  const flag = (id: SystemId, more = '') => demoFlags()[SYSTEMS[id].flag + more];
  const systemPart = (id: SystemId) => {
    const {name, first, newer} = SYSTEMS[id];
    return part(id, name, first, {available: {...newer, blocked: null}, installed_at: null});
  };
  const fellBefore = {reason: 'UNHEALTHY', t: start - 7200};
  const systems: {base: Base | null; kernel: Kernel | null} = {
    base: flag('base')
      ? {
          ...systemPart('base'),
          fallback: flag('base') === 'fellback' ? {...fellBefore, revision: SYSTEMS.base.newer.revision} : null,
          times: {expected_s: 90, guide_after_s: 240, battery_after_s: 1500, check_s: 900},
          restart: null,
        }
      : null,
    kernel: flag('kernel')
      ? {
          ...systemPart('kernel'),
          slot: 'boot',
          vendor_exit: true,
          ...(flag('kernel') === 'new' && {
            running: SYSTEMS.kernel.newer,
            previous: SYSTEMS.kernel.first,
            available: null,
            installed_at: start - DAY,
            slot: 'recovery',
            vendor_exit: false,
          }),
          fallback: flag('kernel') === 'fellback' ? {...fellBefore, release: SYSTEMS.kernel.newer.revision} : null,
          times: {...REBOOT_TIMES, check_s: 600},
          restart: null,
        }
      : null,
  };
  const heldAfterFail = (['base', 'kernel'] as const).find((id) => flag(id, 'Hold') === 'failed');
  let run = IDLE;
  let auto: Auto = {enabled: false, from: '02:00', to: '05:00'};
  let last: Last | null = heldAfterFail
    ? {result: 'failed', reason: 'UNHEALTHY', message: 'failed', revision: SYSTEMS[heldAfterFail].newer.revision, component: heldAfterFail, name: SYSTEMS[heldAfterFail].name, t: start}
    : failed
    ? {result: 'failed', reason: 'UNHEALTHY', message: 'halted: DATA_ERROR', revision: null, component: 'os', t: Math.floor(Date.now() / 1000)}
    : null;
  // the update is only there once it's downloaded
  const later = demoFlags().mowbiteDemoUpdateLoads !== undefined ? components[0].available : null;
  if (later) components[0].available = null;
  let origin: Origin = {
    channel: 'stable',
    ...(demoFlags().mowbiteDemoUpdateNet === 'none'
      ? {url: null, downloading: false}
      : {url: 'https://releases.mowbite.test/index.json', downloading: false, result: 'ok', message: null, checked_at: start - 3600, index_serial: 12, index_date: start - DAY}),
  };
  // the update going on: the part, where it leads, and whether that's back
  let chain: Chain | null = null;
  let work: {c: Component; target: Version; back: boolean; resetJobs: boolean} | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const firmware = owner && demoOn('BoardFirmware') ? demoFirmware(deliver, owner, () => !!work) : null;

  // from the restart into a new one to its result
  const trialHold = (id: SystemId) => !!flag(id, 'Hold') || (work?.c.id === id && !work.back && (!!systems[id]?.restart || run.phase === 'checking'));
  // the kernel as the mower tells it: no day of one it has, and what it goes without under the one before
  const kernelRow = (k: Kernel): Kernel => {
    const ours = SYSTEMS.kernel.first.revision.endsWith('-mowbite');
    const {mowbiteDemoKernelOff: off = ours ? {} : MAKERS_OFF} = demoFlags() as {mowbiteDemoKernelOff?: Record<string, string> | null};
    const undated = (version: Version | null) => version && {...version, date: null};
    return {...k, running: undated(k.running), previous: undated(k.previous), ...(off && {previous_features_off: k.slot === 'boot' ? {} : off})};
  };
  const status = (): UpdateStatus => ({
    ...run,
    components: components.map((c) => ({...c, auto: auto.enabled})),
    base: systems.base && {...systems.base},
    base_trial_hold: trialHold('base'),
    kernel: systems.kernel && kernelRow(systems.kernel),
    kernel_trial_hold: trialHold('kernel'),
    chain,
    auto,
    last,
    origin,
  });
  const said = () => deliver(TOPIC.updateStatus, JSON.stringify(status()));
  const news = () => (components[0].available?.revision === NEWEST.revision ? [NEWEST, ...NEWS] : NEWS);
  const netResult = () => (demoFlags().mowbiteDemoUpdateNet as OriginResult | undefined) ?? 'ok';
  // the look that finds one: its answer still has the state before, then the index, the bundle and its end a moment later
  const load = () => {
    const [os, before] = [components[0], origin];
    const result = netResult();
    const steps = [
      () => (origin = {...before, downloading: true}),
      ...(result === 'ok' ? [0, 43, 100] : []).map((percent) => () => {
        const {revision, version} = later!;
        origin = {...before, downloading: true, download: {component: 'os', revision, version, percent, bytes: percent * 4.2e6, size: 420e6, resumed: false}};
      }),
      () => (origin = {...before, downloading: true, download: null}),
      () => (origin = before),
      () => {
        origin = {...before, result, message: result === 'ok' ? null : result, checked_at: now()};
        if (result === 'ok') os.available = later;
      },
    ];
    const next = () => {
      const held = demoFlags().mowbiteDemoUpdateLoads;
      if (held === 'never') return;
      if (typeof held !== 'number' || held !== origin.download?.percent) {
        steps.shift()?.();
        said();
      }
      if (steps.length) setTimeout(next, STEP_MS);
    };
    setTimeout(next, STEP_MS);
  };
  // a look at the release index, its answer a moment later
  const look = () => {
    if (!origin.url) return status();
    if (later && !components[0].available) {
      load();
      return status();
    }
    origin = {...origin, downloading: true};
    setTimeout(() => {
      const result = netResult();
      origin = {...origin, downloading: false, result, message: result === 'ok' ? null : result, checked_at: now()};
      const [os] = components;
      if (demoFlags().mowbiteDemoUpdateNews === 'newer' && os.available) os.available = {...os.available, revision: NEWEST.revision};
      said();
    }, STEP_MS);
    return status();
  };
  const end = (result: Last['result'], reason: string | null) => {
    last = {result, reason, message: result, revision: run.revision, component: work!.c.id, name: work!.c.name, t: now()};
    run = IDLE;
    work = null;
    const part = chain?.running && chain.parts.find((p) => p.state === 'running');
    if (part) {
      Object.assign(part, {state: result, reason});
      if (result === 'aborted') chain = {...chain!, running: false, reason: 'ABORTED', parts: chain!.parts.map((p) => (p.state === 'waiting' ? {...p, state: 'aborted', reason: 'ABORTED'} : p))};
      else timer = setTimeout(nextPart, STEP_MS);
    }
    said();
  };

  // how far the copy of the bundle or the unpacking is, else none
  const copying = (phase: UpdateStatus['phase']) =>
    phase === 'verifying' || phase === 'unpacking' ? {percent: 40, bytes: 180e6} : {percent: phase === 'checking' ? 40 : null, bytes: null};
  // going back has nothing to check or unpack
  const phases = (back: boolean): UpdateStatus['phase'][] => (back ? ['waiting_gate', 'switching', 'checking'] : ['verifying', 'unpacking', 'waiting_gate', 'switching', 'checking']);
  const advance = () => {
    if (!work) return;
    const {c, target, back, resetJobs} = work;
    const id = systemId(c.id);
    const system = id && systems[id];
    const gate = demoFlags().mowbiteDemoUpdateGate as string | undefined;
    if (run.phase === 'waiting_gate' && UPDATE_GATED.includes(c.id) && gate && !(gate === 'JOB_OPEN' && resetJobs)) {
      if (run.reason !== gate) {
        run = {...run, reason: gate, at: gate === 'SCHEDULED_START' ? now() + 1200 : null, ...(gate === 'BATTERY_LOW' && {battery_percentage: 34, limit: 50})};
        said();
      }
    } else if (id && system && run.phase === 'switching') {
      if (!system.restart) {
        Object.assign(system, {restart: {at: now() + 3, ...(id === 'base' ? {system: back ? 'before' : 'new'} : {slot: back ? 'boot' : 'recovery'})}});
        said();
      } else if (!flag(id, 'Gone')) {
        const {first} = SYSTEMS[id];
        const stays = !back && !demoFlags().mowbiteDemoUpdateFails;
        Object.assign(system, {restart: null, running: stays ? target : first, previous: stays ? first : null, ...(id === 'kernel' && {slot: stays ? 'recovery' : 'boot'})});
        run = {...run, phase: 'checking'};
        said();
      }
    } else if (id && system && run.phase === 'checking') {
      if (flag(id, 'Hold')) return void (timer = setTimeout(advance, STEP_MS));
      const {newer, fellBack} = SYSTEMS[id];
      const stays = system.running?.revision === newer.revision;
      const fell = !stays && !back;
      Object.assign(system, {
        available: stays ? null : {...newer, blocked: {reason: back ? 'ROLLED_BACK_BY_HAND' : fellBack, result: 'rolled_back', t: now()}},
        installed_at: stays ? now() : null,
        fallback: fell ? {reason: 'UNHEALTHY', [id === 'base' ? 'revision' : 'release']: target.revision, t: now()} : back ? system.fallback : null,
        ...(id === 'kernel' && {vendor_exit: false}),
      });
      return fell ? end('rolled_back', fellBack) : end('installed', null);
    } else if (run.phase === 'checking') {
      if (!back && demoFlags().mowbiteDemoUpdateFails) {
        c.available = {...c.available!, blocked: {reason: 'UNHEALTHY', result: 'rolled_back', t: now()}};
        return end('rolled_back', 'UNHEALTHY');
      }
      const left = c.running;
      c.running = target;
      c.previous = back ? null : left;
      // taken back by hand, the version left doesn't come back by itself
      c.available = back && left ? {...left, min_app: null, blocked: {reason: 'ROLLED_BACK_BY_HAND', result: 'rolled_back', t: now()}} : null;
      c.installed_at = now();
      return end('installed', null);
    } else {
      const order = phases(back);
      const phase = order[order.indexOf(run.phase) + 1];
      run = {...run, phase, reason: null, at: null, ...copying(phase)};
      said();
    }
    timer = setTimeout(advance, STEP_MS);
  };
  const rowOf = (id: string) => (systemId(id) ? (systems[id as SystemId] as Component | null) : components.find((c) => c.id === id));
  const go = (c: Component, target: Version, back: boolean, resetJobs: boolean) => {
    work = {c, target: {revision: target.revision, version: target.version, date: target.date}, back, resetJobs};
    run = {phase: phases(back)[0], component: c.id, revision: target.revision, reason: null, ...copying(phases(back)[0])};
    said();
    timer = setTimeout(advance, STEP_MS);
  };
  // the next one of all of them, those the mower doesn't take are left out
  const refused = (id: string) => (demoFlags().mowbiteDemoUpdateRefused as Record<string, string> | undefined)?.[id];
  function nextPart(): void {
    const part = chain!.parts.find((p) => p.state === 'waiting');
    const c = part && rowOf(part.id);
    if (!part || !c?.available) {
      chain = {...chain!, running: false};
      return said();
    }
    const reason = refused(part.id);
    if (reason) {
      Object.assign(part, {state: 'refused', reason});
      c.available = {...c.available, blocked: {reason, t: now()}};
      return nextPart();
    }
    part.state = 'running';
    go(c, c.available, false, false);
  }
  const installable = () => ['host', 'app', 'os', 'base', 'kernel'].map(rowOf).filter((c): c is Component => !!c?.available && !c.available.blocked);
  const beginAll = (params: unknown) => {
    if (work || chain?.running || firmware?.busy()) throw refuse('BUSY', 'an update runs');
    if (systems.kernel && (params as {confirm?: boolean} | undefined)?.confirm !== true) throw refuse('KERNEL_CONFIRM_NEEDED', 'only with confirm');
    const all = installable();
    if (!all.length) throw refuse('NO_NEWER', 'no newer revision found');
    chain = {running: true, t: now(), reason: null, parts: all.map((c) => ({id: c.id, revision: c.available!.revision, state: 'waiting', reason: null}))};
    nextPart();
    return status();
  };
  const begin = (params: unknown, back: boolean) => {
    const {component, revision, reset_jobs, confirm} = (params ?? {}) as {component?: string; revision?: string; reset_jobs?: boolean; confirm?: boolean};
    if (work || chain?.running || firmware?.busy()) throw refuse('BUSY', 'an update runs');
    if (reset_jobs && !ownPlanner) throw refuse('INVALID', 'reset_jobs is for a planner of its own, and the planner comes with MowBite OS');
    const id = systemId(component);
    const c = component ? rowOf(component) : null;
    if (!c) throw refuse('INVALID', `no component ${component}`);
    const target = back ? c.previous : c.available;
    if (id && confirm !== true) throw refuse(SYSTEMS[id].confirm, 'only with confirm');
    if (!target) throw back ? refuse('NO_PREVIOUS', 'no earlier installation') : refuse('NO_NEWER', 'no newer revision found');
    if (!back && revision && revision !== target.revision) throw refuse('UNKNOWN_REVISION', `revision ${revision} of ${component} was not found`);
    go(c, target, back, reset_jobs === true);
    return status();
  };

  const methods: Record<string, (params: unknown) => unknown> = {
    [RPC.updateStatus]: status,
    [RPC.updateCheck]: look,
    [RPC.updateStart]: (params) => begin(params, false),
    [RPC.updateStartAll]: beginAll,
    [RPC.updateRollback]: (params) => begin(params, true),
    // accepted before the switch, the update ends a moment after the answer
    [RPC.updateAbort]: () => {
      if (firmware?.busy()) {
        firmware.abort();
        return status();
      }
      if (!work) throw refuse('NOT_UPDATING', 'no update runs');
      if (run.phase === 'switching' || run.phase === 'checking') throw refuse('BUSY', 'the switch has begun');
      clearTimeout(timer);
      timer = setTimeout(() => end('aborted', null), 50);
      return status();
    },
    [RPC.updateSetAuto]: (params) => {
      const next = {...auto, ...(params as Partial<Auto>)};
      if (typeof next.enabled !== 'boolean' || !HHMM.test(next.from) || !HHMM.test(next.to)) throw refuse('INVALID', 'set_auto needs enabled and from, to as HH:MM');
      auto = {enabled: next.enabled, from: next.from, to: next.to};
      said();
      return status();
    },
    [RPC.updateSetChannel]: (params) => {
      const {channel} = (params ?? {}) as {channel?: string};
      if (channel !== 'stable' && channel !== 'preview') throw refuse('INVALID', 'channel is stable or preview');
      origin = {...origin, channel};
      return look();
    },
    [RPC.updateNews]: (params) => {
      const {component} = (params ?? {}) as {component?: string};
      const part = components.find((c) => c.id === component);
      if (!part) throw refuse('INVALID', 'component is os, app or host');
      const wanted = demoFlags().mowbiteDemoUpdateNews;
      if (wanted === 'silent') return new Promise(() => {});
      const told = part.available?.news && wanted !== 'empty' ? news() : [];
      return {component, revision: part.available?.revision ?? null, news: told.map(({at, ...n}) => ({...n, date: start - at * DAY}))};
    },
  };

  Object.assign(methods, firmware?.methods);

  return {
    methods,
    firmware,
    // something is left to install (mowbite/host/status updates_open)
    open: () => !!chain?.running || installable().length > 0,
    // what it keeps on its topics, null for another one
    retained(topic: string): [string, string][] | null {
      if (topic === TOPIC.updateStatus) return [[topic, JSON.stringify(status())]];
      if (topic === TOPIC.hostFirmware) return firmware?.retained() ?? null;
      if (topic === TOPIC.hostStatus) return [[topic, JSON.stringify({schema: 1, online: true, t: now(), methods: Object.keys(methods)})]];
      return null;
    },
  };
}
