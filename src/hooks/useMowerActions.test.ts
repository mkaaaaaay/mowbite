import {beforeEach, describe, expect, it, vi} from 'vitest';
import {RpcError} from '@/lib/rpc';

const mower = vi.hoisted(() => ({
  methods: undefined as Set<string> | null | undefined,
  actions: [] as string[],
  connected: true,
  stale: false,
  misfit: null as string | null,
  calls: [] as {method: string; params: object; late?: (a: unknown) => void}[],
  answer: (() => Promise.resolve({})) as () => Promise<unknown>,
  params: {} as Record<string, unknown>,
  set: (() => Promise.resolve({})) as () => Promise<unknown>,
  // the state as it comes, and whether it undocked or docked just before
  state: null as {current_state: string; is_charging: number} | null,
  way: null as string | null,
  hears: new Set<(s: object) => void>(),
}));
vi.mock('@/lib/rpc', async (orig) => ({
  ...(await orig<typeof import('@/lib/rpc')>()),
  knownMethods: () => mower.methods,
  callCommand: (method: string, params: object, _ms: number, late?: (a: unknown) => void) => {
    mower.calls.push({method, params, late});
    return method === 'params.set' ? mower.set() : mower.answer();
  },
}));
vi.mock('./useMowerParams', async (orig) => ({...(await orig<typeof import('./useMowerParams')>()), knownParams: () => mower.params}));
vi.mock('@/lib/mqttClient', () => ({
  getMqttClient: () => ({connected: mower.connected, publish: (_t: string, id: string) => mower.actions.push(id)}),
  withPrefix: (t: string) => t,
  topicStore: () => ({subscribe: () => () => {}, get: () => ({}), initial: () => ({})}),
}));

vi.mock('./useMowerState', () => ({
  liveNow: () => mower.connected && !mower.stale,
  stateNow: () => mower.state,
  onWayJustNow: () => mower.way,
  onState: (l: (s: object) => void) => {
    mower.hears.add(l);
    return () => mower.hears.delete(l);
  },
}));
// (asked: whether it's MowBite OS once it's asked, info undefined until then)
const os = vi.hoisted(() => ({
  info: undefined as {name: string; api?: number} | null | undefined,
  asked: (() => Promise.resolve(false)) as () => Promise<boolean>,
}));
vi.mock('@/lib/mowerOs', async (orig) => ({
  ...(await orig<typeof import('@/lib/mowerOs')>()),
  knownSystemInfo: () => os.info,
  askRunsMowbiteOs: () => (os.info === undefined ? os.asked() : Promise.resolve(os.info?.name === 'mowbite-os')),
}));
vi.mock('@/lib/osUpdate', () => ({runningMisfit: () => mower.misfit}));

const {sendCall, sendCommand, commandNote, heldUntil, lockedAfter, setsOff} = await import('./useMowerActions');
const {MOWBITE_OS, omActionId, ownActionId} = await import('@/lib/openmower');
const {bladeKeep} = await import('@/lib/bladeKeep');
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('a command to the mower', () => {
  beforeEach(() => {
    mower.actions = [];
    mower.calls = [];
    mower.connected = true;
    mower.stale = false;
    mower.misfit = null;
    mower.answer = () => Promise.resolve({state: 'MOWING', sub_state: ''});
    os.info = undefined;
  });

  it("goes out by MowBite OS's own id from api 70 on, one without an own id as it is", () => {
    mower.methods = null;
    os.info = {name: MOWBITE_OS, api: 69};
    sendCommand('mower_logic:idle/start_mowing');
    os.info = {name: MOWBITE_OS, api: 70};
    sendCommand('mower_logic:idle/start_mowing');
    sendCommand('mower_logic/reset_emergency');
    sendCommand('mower_logic:area_recording/finish_navigation_area');
    sendCommand('mower_logic:area_recording/auto_point_collecting_disable');
    sendCommand('mower_logic:area_recording/start_manual_mowing');
    os.info = {name: 'OpenMower', api: 70};
    sendCommand('mower_logic:mowing/pause');
    expect(mower.actions).toEqual([
      'mower_logic:idle/start_mowing',
      'mowing.start',
      'emergency.reset',
      'recording.save:nav',
      'recording.auto_points:off',
      'mower_logic:area_recording/start_manual_mowing',
      'mower_logic:mowing/pause',
    ]);
  });

  it("ends this page's word for the blade with its off, also one that doesn't get out", () => {
    mower.methods = null;
    bladeKeep.start('aaaaaaaa-0001', Date.now());
    sendCommand('mower_logic:area_recording/start_manual_mowing');
    expect(bladeKeep.running).toBe(true);
    mower.connected = false;
    sendCommand('mower_logic:area_recording/stop_manual_mowing');
    expect(bladeKeep.running).toBe(false);
  });

  it('goes out as the action on OpenMower, before rpc.methods came, and for a call the mower does not name', () => {
    mower.methods = undefined;
    sendCommand('mower_logic:idle/start_mowing');
    mower.methods = null;
    sendCommand('mower_logic:mowing/pause');
    mower.methods = new Set(['mowing.plan', 'mowing.pause']);
    sendCommand('mower_logic:idle/start_mowing');
    // one without a call at all
    sendCommand('mower_logic:area_recording/start_manual_mowing');
    expect(mower.actions).toEqual([
      'mower_logic:idle/start_mowing',
      'mower_logic:mowing/pause',
      'mower_logic:idle/start_mowing',
      'mower_logic:area_recording/start_manual_mowing',
    ]);
    expect(mower.calls).toEqual([]);
  });

  it('goes out as its call where MowBite OS names it, with client app and what it needs', () => {
    mower.methods = new Set(['mowing.start', 'mowing.skip_area', 'mowing.skip_path', 'recording.save', 'recording.auto_points']);
    sendCommand('mower_logic:idle/start_mowing');
    sendCommand('mower_logic:mowing/skip_area', {area: 2, path: 5});
    sendCommand('mower_logic:mowing/skip_path', {area: 2, path: 5});
    sendCommand('mower_logic:area_recording/finish_navigation_area');
    sendCommand('mower_logic:area_recording/auto_point_collecting_disable');
    expect(mower.actions).toEqual([]);
    expect(mower.calls.map((c) => [c.method, c.params])).toEqual([
      ['mowing.start', {client: 'app'}],
      ['mowing.skip_area', {client: 'app', area: 2}],
      ['mowing.skip_path', {client: 'app', path: 5}],
      ['recording.save', {client: 'app', type: 'nav'}],
      ['recording.auto_points', {client: 'app', enabled: false}],
    ]);
  });

  it('says why it was turned down, with the event it also went out as', async () => {
    mower.methods = new Set(['mowing.start', 'mowing.pause', 'mowing.reset_job']);
    mower.answer = () =>
      Promise.reject(
        new RpcError('mowing.start', -32600, 'held', {event: 'MOWING_REFUSED', reason: 'HOLD', severity: 'info', resume: 'user', event_id: 'e7'}),
      );
    sendCommand('mower_logic:idle/start_mowing');
    await settle();
    expect(commandNote()).toMatchObject({text: 'Mowing not started: update running', warn: false, event: 'MOWING_REFUSED', eventId: 'e7'});
    // a continue turned down in the rain
    mower.methods.add('mowing.continue');
    mower.answer = () =>
      Promise.reject(new RpcError('mowing.continue', -32600, 'rain', {event: 'MOWING_REFUSED', reason: 'RAIN', severity: 'info', resume: 'user'}));
    sendCommand('mower_logic:mowing/continue');
    await settle();
    expect(commandNote()).toMatchObject({text: 'Not continued: rain', event: 'MOWING_REFUSED'});
    mower.answer = () =>
      Promise.reject(
        new RpcError('mowing.pause', -32600, 'wrong state', {event: 'COMMAND_REFUSED', reason: 'WRONG_STATE', severity: 'info', state: 'IDLE'}),
      );
    sendCommand('mower_logic:mowing/pause');
    await settle();
    expect(commandNote()).toMatchObject({text: "Not done: doesn't fit what the mower is doing now", eventId: undefined});
    mower.answer = () => Promise.reject(new RpcError('mowing.reset_job', 'timeout', 'mowing.reset_job timed out'));
    sendCommand('mower_logic:idle/reset_job');
    await settle();
    expect(commandNote()).toMatchObject({text: "The mower didn't answer (yet).", warn: true});
    // the answer a while after
    mower.calls[3].late?.({state: 'IDLE', sub_state: '', job_id: ''});
    expect(commandNote()?.text).toBe('The mower answered late, the command was carried out after all.');
    mower.calls[3].late?.(new RpcError('mowing.reset_job', -32600, 'no job', {event: 'COMMAND_REFUSED', reason: 'NO_JOB', severity: 'info'}));
    expect(commandNote()?.text).toBe('Not done: there is no interrupted mow');
    // a newer command sent meanwhile: the earlier one's late answer doesn't speak for it
    mower.answer = () => Promise.resolve({state: 'DOCKING', sub_state: ''});
    sendCommand('mower_logic:mowing/pause');
    await settle();
    mower.calls[3].late?.({state: 'IDLE', sub_state: '', job_id: ''});
    expect(commandNote()).toBeNull();
  });

  it('as the action takes the last answer away, and says when there is no connection', async () => {
    mower.methods = new Set(['mowing.pause']);
    mower.answer = () =>
      Promise.reject(new RpcError('mowing.pause', -32600, 'wrong state', {event: 'COMMAND_REFUSED', reason: 'WRONG_STATE', severity: 'info'}));
    sendCommand('mower_logic:mowing/pause');
    await settle();
    expect(commandNote()).not.toBeNull();
    sendCommand('mower_logic:area_recording/start_manual_mowing');
    expect(commandNote()).toBeNull();
    mower.connected = false;
    sendCommand('mower_logic:area_recording/start_manual_mowing');
    expect(commandNote()).toMatchObject({text: 'Not sent, no connection to the mower.', warn: true});
  });

  it('sends nothing that sets the mower or its blade off or lets go of the emergency stop without a current state', () => {
    const setOff = [
      'mower_logic:idle/start_mowing',
      'mower_logic:mowing/continue',
      'mower_logic:idle/start_area_recording',
      'mower_logic/reset_emergency',
      'mower_logic:area_recording/start_manual_mowing',
    ];
    const stops = ['mower_logic:mowing/pause', 'mower_logic:mowing/abort_mowing', 'mower_logic:area_recording/stop_manual_mowing'];
    mower.stale = true;
    for (const methods of [null, new Set(['mowing.start', 'mowing.continue', 'recording.start', 'emergency.reset', 'mowing.pause', 'mowing.abort'])]) {
      mower.methods = methods;
      mower.actions = [];
      mower.calls = [];
      for (const id of setOff) {
        sendCommand(id);
        expect(commandNote()).toMatchObject({text: "Not sent, the mower hasn't reported for a while.", warn: true});
      }
      sendCall('docking.test', {runs: 3});
      expect(mower.actions).toEqual([]);
      expect(mower.calls).toEqual([]);
      for (const id of stops) sendCommand(id);
      expect(mower.actions.length + mower.calls.length).toBe(stops.length);
    }
    mower.stale = false;
    sendCall('docking.test');
    expect(mower.calls.map((c) => c.method)).toContain('docking.test');
  });
  it('sends a mower idle off its station home only with a current state, and says why it stays', async () => {
    mower.methods = new Set(['docking.start', 'docking.abort']);
    mower.stale = true;
    sendCall('docking.start');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toMatchObject({text: "Not sent, the mower hasn't reported for a while.", warn: true});
    // stopping on the way goes all the same
    sendCommand('mower_logic:docking/abort_docking');
    expect(mower.calls.map((c) => c.method)).toEqual(['docking.abort']);
    mower.stale = false;
    mower.answer = () =>
      Promise.reject(new RpcError('docking.start', -32600, 'no dock', {event: 'DRIVE_REFUSED', reason: 'NO_DOCK', severity: 'warning', event_id: 'e9'}));
    sendCall('docking.start');
    await settle();
    expect(mower.calls[1]).toMatchObject({method: 'docking.start', params: {client: 'app'}});
    expect(commandNote()).toMatchObject({text: 'Not heading home: no dock on the map', warn: true, event: 'DRIVE_REFUSED', eventId: 'e9'});
  });
  it('sends nothing that sets the mower off to a MowBite OS whose interface this app does not speak, stopping still goes', () => {
    mower.methods = new Set(['mowing.start', 'mowing.pause', 'emergency.reset']);
    mower.misfit = 'APP_API_BREAK';
    sendCommand('mower_logic:idle/start_mowing');
    sendCommand('mower_logic/reset_emergency');
    expect(mower.calls).toEqual([]);
    expect(commandNote()?.text).toMatch(/^Not sent\. This version of the app was built for another major version of the interface/);
    sendCommand('mower_logic:mowing/pause');
    expect(mower.calls.map((c) => c.method)).toEqual(['mowing.pause']);
  });
});

describe('a tap on a command button', () => {
  const start = 'mower_logic:idle/start_mowing';
  const pause = 'mower_logic:mowing/pause';
  const resume = 'mower_logic:mowing/continue';
  const home = 'mower_logic:mowing/abort_mowing';
  const abortUndocking = 'mower_logic:undocking/abort_undocking';
  const record = 'mower_logic:idle/start_area_recording';

  it('holds back the same button and what sets the mower off', () => {
    for (const tapped of [start, pause, resume, home, abortUndocking]) {
      expect(lockedAfter(tapped, tapped)).toBe(true);
      expect(lockedAfter(tapped, start)).toBe(true);
      expect(lockedAfter(tapped, resume)).toBe(true);
      expect(lockedAfter(tapped, record)).toBe(true);
      expect(lockedAfter(tapped, 'docking.start')).toBe(true);
    }
  });

  it('never holds back stopping, pausing or going home after a tap on another one', () => {
    for (const [tapped, id] of [
      [start, pause],
      [start, home],
      [start, abortUndocking],
      [home, abortUndocking],
      [abortUndocking, home],
      [pause, home],
      [resume, home],
    ])
      expect(lockedAfter(tapped, id)).toBe(false);
  });

  it('holds back pause and continue for each other, they swap under the finger', () => {
    expect(lockedAfter(pause, resume)).toBe(true);
    expect(lockedAfter(resume, pause)).toBe(true);
  });

  // (held back for a moment after an emergency reset too: they take the reset button's place)
  it('knows what sets the mower off: starting, continuing and recording mode, nothing that stops it', () => {
    for (const id of [start, resume, record, 'docking.start']) expect(setsOff(id)).toBe(true);
    for (const id of [pause, home, abortUndocking, 'mower_logic/reset_emergency', 'mower_logic:mowing/skip_area']) expect(setsOff(id)).toBe(false);
  });
});

describe('the lock after a tap', () => {
  it('holds a moment after the tap, and again once the buttons change shortly after it', () => {
    expect(heldUntil(1000, 0)).toBe(2000);
    // pause tapped, continue shows up under the finger 1.2 s later: held another second from then
    expect(heldUntil(1000, 2200)).toBe(3200);
    // a change long after the tap didn't come of it
    expect(heldUntil(1000, 20000)).toBe(2000);
  });
});

describe("MowBite OS's own ids of the actions", () => {
  it('are read back as OpenMower\'s, whichever the bridge speaks', () => {
    for (const id of ['mower_logic:idle/start_mowing', 'mower_logic/reset_emergency', 'mower_logic:area_recording/finish_mowing_area'])
      expect(omActionId(ownActionId(id))).toBe(id);
    expect(ownActionId('mower_logic:area_recording/finish_mowing_area')).toBe('recording.save:mow');
    expect(omActionId('recording.auto_points:on')).toBe('mower_logic:area_recording/auto_point_collecting_enable');
    expect(omActionId('mower_logic:mowing/pause')).toBe('mower_logic:mowing/pause');
    expect(omActionId('something.new')).toBe('something.new');
  });
});

describe('OpenMower stopped on its way out of or into the dock', () => {
  const MODE = '/mower_logic/automatic_mode';
  const PAUSE = {method: 'params.set', params: {params: {'/mower_logic/manual_pause_mowing': true}}};
  const UNDOCK = 'mower_logic:undocking/abort_undocking';
  const DOCK = 'mower_logic:docking/abort_docking';
  const HOLD = 'mower_logic:mowing/pause';
  const WAYS = [
    [UNDOCK, 'UNDOCKING'],
    [DOCK, 'DOCKING'],
  ];
  const STAYS = {text: 'Stopped. The mower stays where it is until started again.', warn: false};
  const MAY_GO = {text: 'Stopped, but the mower may start again on its own. Press STOP on the mower if you want it to stay stopped.', warn: true};
  const TOO_LATE = {text: 'Too late to stop it. That had no effect.', warn: true};
  const NO_ANSWER = {text: "The mower didn't answer (yet).", warn: true};
  const GOES_HOME = {text: 'Too late to stop it. The mower is heading home now and will stay there until started again.', warn: true};
  const at = (current_state: string, is_charging = 0) => (mower.state = {current_state, is_charging});
  // its state as it comes, once a second
  const says = (current_state: string, is_charging = 0) => {
    const s = at(current_state, is_charging);
    [...mower.hears].forEach((l) => l(s));
  };
  // a stop sent in that state, until the pause is answered
  const stop = async (id: string, state: string, is_charging = 0) => {
    mower.actions = [];
    mower.calls = [];
    at(state, is_charging);
    sendCommand(id);
    expect(mower.actions).toEqual([id]);
    await settle();
  };
  beforeEach(() => {
    sendCommand('mower_logic:mowing/pause');
    mower.hears.clear();
    mower.actions = [];
    mower.calls = [];
    mower.connected = true;
    mower.stale = false;
    mower.misfit = null;
    mower.methods = new Set(['params.set']);
    mower.params = {[MODE]: 2};
    mower.set = () => Promise.resolve({'/mower_logic/manual_pause_mowing': true});
    mower.way = null;
    os.info = null;
  });

  it('gets its own pause after the stop, it would set off again by itself otherwise, and stays is only said once it is idle', async () => {
    // (a list that hasn't come: set as well)
    for (const params of [{[MODE]: 1}, {[MODE]: 2}, {}])
      for (const [id, way] of WAYS) {
        mower.params = params;
        await stop(id, way);
        expect(mower.calls).toEqual([PAUSE]);
        expect(commandNote()).toBeNull();
        says(way);
        expect(commandNote()).toBeNull();
        says('IDLE');
        expect(commandNote()).toMatchObject(STAYS);
        expect(mower.hears.size).toBe(0);
      }
  });

  it('is left alone where it only starts by hand, and with every other command', async () => {
    mower.params = {[MODE]: 0};
    for (const [id, way] of WAYS) {
      await stop(id, way);
      says('IDLE');
      expect(mower.calls).toEqual([]);
    }
    mower.params = {[MODE]: 2};
    for (const id of ['mower_logic:mowing/pause', 'mower_logic:mowing/abort_mowing', 'mower_logic:idle/start_mowing']) await stop(id, 'UNDOCKING');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toBeNull();
  });

  it('gets no pause once it does something else, it would drive home for it: said that the stop did nothing', async () => {
    for (const mode of [0, 2])
      for (const state of ['MOWING', 'PAUSED', 'AREA_RECORDING']) {
        mower.params = {[MODE]: mode};
        mower.way = 'UNDOCKING';
        await stop(UNDOCK, state);
        expect(mower.calls).toEqual([]);
        expect(commandNote()).toMatchObject(TOO_LATE);
        expect(mower.hears.size).toBe(0);
      }
  });

  it('waits for a current state before it gets the pause, by an old one it could be mowing', async () => {
    const back = async (state: string, is_charging = 0) => {
      mower.stale = true;
      await stop(UNDOCK, 'UNDOCKING');
      expect(mower.calls).toEqual([]);
      expect(commandNote()).toBeNull();
      mower.stale = false;
      says(state, is_charging);
      await settle();
    };
    await back('UNDOCKING');
    expect(mower.calls).toEqual([PAUSE]);
    says('IDLE');
    expect(commandNote()).toMatchObject(STAYS);
    await back('MOWING');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toMatchObject(TOO_LATE);
    // (in the dock, nobody saw it undock)
    await back('IDLE', 1);
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toBeNull();
  });

  it('says that no answer came when no state comes any more', async () => {
    vi.useFakeTimers();
    try {
      mower.stale = true;
      for (const mode of [0, 2]) {
        mower.params = {[MODE]: mode};
        mower.actions = [];
        at('UNDOCKING');
        sendCommand(UNDOCK);
        expect(mower.actions).toEqual([UNDOCK]);
        await vi.advanceTimersByTimeAsync(9900);
        expect(commandNote()).toBeNull();
        await vi.advanceTimersByTimeAsync(200);
        expect(commandNote()).toMatchObject(NO_ANSWER);
        expect(mower.calls).toEqual([]);
        expect(mower.hears.size).toBe(0);
      }
    } finally {
      vi.useRealTimers();
    }
    // gone right after the stop went out: the pause isn't answered either
    mower.stale = false;
    mower.set = () => {
      mower.stale = true;
      return Promise.reject(new RpcError('params.set', 'timeout', 'offline'));
    };
    await stop(UNDOCK, 'UNDOCKING');
    expect(commandNote()).toMatchObject(NO_ANSWER);
    mower.stale = false;
    says('MOWING');
    expect(mower.actions).toEqual([UNDOCK, HOLD]);
    says('PAUSED');
    expect(commandNote()).toMatchObject(STAYS);
  });

  it('gets no pause in the dock when it was there before the stop, it would never go out again by itself unnoticed', async () => {
    for (const way of [null, 'DOCKING']) {
      mower.way = way;
      await stop(DOCK, 'IDLE', 1);
      says('IDLE', 1);
      expect(mower.calls).toEqual([]);
      expect(commandNote()).toBeNull();
    }
    // idle there just after undocking, or idle on the lawn
    for (const [way, charging] of [['UNDOCKING', 1], ['DOCKING', 0], [null, 0]] as const) {
      mower.way = way;
      await stop(UNDOCK, 'IDLE', charging);
      expect(mower.calls).toEqual([PAUSE]);
      says('IDLE', charging);
      expect(commandNote()).toMatchObject(STAYS);
    }
  });

  it('that did not take the stop goes home for the pause: said as that, not that it stays', async () => {
    const drives: [string, string[]][] = [
      // (its wait for the position after undocking doesn't look for a stop)
      [UNDOCK, ['UNDOCKING', 'UNDOCKING', 'MOWING']],
      [UNDOCK, ['UNDOCKING', 'DOCKING']],
      // (backing out for another try at docking)
      [DOCK, ['DOCKING', 'UNDOCKING', 'DOCKING']],
    ];
    for (const [id, states] of drives) {
      await stop(id, states[0]);
      states.slice(1).forEach((s) => says(s));
      expect(commandNote()).toMatchObject(GOES_HOME);
      says('IDLE', 1);
      expect(commandNote()).toMatchObject(GOES_HOME);
    }
    // set off again before the pause was there, which stops it
    await stop(DOCK, 'DOCKING');
    says('UNDOCKING');
    says('IDLE');
    expect(commandNote()).toMatchObject(STAYS);
  });

  it('that mows after a stop it missed is paused once: only started by hand, or its own pause not set', async () => {
    const cant = () => Promise.reject(new RpcError('params.set', -32602, 'no server'));
    for (const [mode, set] of [[0, mower.set], [2, cant]] as const) {
      mower.params = {[MODE]: mode};
      mower.set = set;
      await stop(UNDOCK, 'UNDOCKING');
      says('UNDOCKING');
      expect(mower.actions).toEqual([UNDOCK]);
      says('MOWING');
      expect(mower.actions).toEqual([UNDOCK, HOLD]);
      expect(commandNote()).toBeNull();
      says('MOWING');
      expect(commandNote()).toBeNull();
      says('PAUSED');
      expect(commandNote()).toMatchObject(STAYS);
      // gone on by somebody: not paused again
      says('MOWING');
      expect(mower.actions).toEqual([UNDOCK, HOLD]);
      expect(mower.hears.size).toBe(0);
    }
    // not for a stop on its way home, nor for something else it does by then, nor after a newer command
    mower.params = {[MODE]: 0};
    await stop(DOCK, 'DOCKING');
    says('MOWING');
    expect(mower.actions).toEqual([DOCK]);
    await stop(UNDOCK, 'UNDOCKING');
    says('AREA_RECORDING');
    expect(mower.actions).toEqual([UNDOCK]);
    expect(commandNote()).toMatchObject(TOO_LATE);
    await stop(UNDOCK, 'UNDOCKING');
    sendCommand('mower_logic:idle/start_mowing');
    says('MOWING');
    expect(mower.actions).toEqual([UNDOCK, 'mower_logic:idle/start_mowing']);
  });

  it('that does not take that pause either: said that the stop did nothing', async () => {
    vi.useFakeTimers();
    try {
      mower.params = {[MODE]: 0};
      mower.actions = [];
      at('UNDOCKING');
      sendCommand(UNDOCK);
      await vi.advanceTimersByTimeAsync(0);
      says('MOWING');
      await vi.advanceTimersByTimeAsync(9900);
      says('MOWING');
      expect(commandNote()).toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(commandNote()).toMatchObject(TOO_LATE);
      expect(mower.actions).toEqual([UNDOCK, HOLD]);
      expect(mower.hears.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('that missed the stop before the pause was answered is said as going home too', async () => {
    let done: (took: unknown) => void = () => {};
    mower.set = () => new Promise((r) => (done = r));
    await stop(UNDOCK, 'UNDOCKING');
    says('DOCKING');
    expect(commandNote()).toBeNull();
    done({'/mower_logic/manual_pause_mowing': true});
    await settle();
    says('DOCKING');
    expect(commandNote()).toMatchObject(GOES_HOME);
  });

  it('may go on where the pause cannot be set, said by its state too: stopped only once it is', async () => {
    const without = [
      () => (mower.methods = new Set()),
      () => (mower.set = () => Promise.reject(new RpcError('params.set', -32602, 'no server'))),
      () => (mower.set = () => Promise.resolve({})),
      () => (mower.set = () => Promise.resolve(null)),
    ];
    for (const can of without) {
      mower.methods = new Set(['params.set']);
      can();
      for (const [id, way] of WAYS) {
        await stop(id, way);
        says(way);
        expect(commandNote()).toBeNull();
        says('IDLE');
        expect(commandNote()).toMatchObject(MAY_GO);
        expect(mower.hears.size).toBe(0);
      }
      // stopped on its way home and off again before a state said so
      await stop(DOCK, 'DOCKING');
      says('MOWING');
      expect(commandNote()).toMatchObject(MAY_GO);
      // idle on the lawn already
      await stop(UNDOCK, 'IDLE');
      expect(commandNote()).toMatchObject(MAY_GO);
    }
  });

  it('that mows by the time its own pause fails is paused', async () => {
    let fail: (e: unknown) => void = () => {};
    mower.set = () => new Promise((_ok, no) => (fail = no));
    await stop(UNDOCK, 'UNDOCKING');
    says('MOWING');
    expect(commandNote()).toBeNull();
    fail(new RpcError('params.set', 'timeout', 'timed out'));
    await settle();
    expect(mower.actions).toEqual([UNDOCK, HOLD]);
    says('PAUSED');
    expect(commandNote()).toMatchObject(STAYS);
    expect(mower.hears.size).toBe(0);
  });

  it('says that it was not sent without a connection, and nothing about an older stop after a newer command', async () => {
    mower.connected = false;
    await stop(UNDOCK, 'UNDOCKING');
    expect(commandNote()).toMatchObject({text: 'Not sent, no connection to the mower.', warn: true});
    expect(mower.calls).toEqual([]);
    mower.connected = true;
    for (const took of [null, {'/mower_logic/manual_pause_mowing': true}]) {
      let done: (took: unknown) => void = () => {};
      mower.set = () => new Promise((r) => (done = r));
      await stop(UNDOCK, 'UNDOCKING');
      sendCommand('mower_logic:idle/start_mowing');
      done(took);
      await settle();
      says('MOWING');
      expect(commandNote()).toBeNull();
      expect(mower.hears.size).toBe(0);
    }
  });

  it('is not followed for good', async () => {
    vi.useFakeTimers();
    try {
      mower.actions = [];
      at('UNDOCKING');
      sendCommand(UNDOCK);
      await vi.advanceTimersByTimeAsync(89000);
      expect(mower.hears.size).toBe(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(mower.hears.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is asked what it is first while that is not known, nothing is set or said before', async () => {
    os.info = undefined;
    let answer: (is: boolean) => void = () => {};
    os.asked = () => new Promise((r) => (answer = r));
    await stop(UNDOCK, 'UNDOCKING');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toBeNull();
    answer(true);
    await settle();
    says('IDLE');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toBeNull();
    // OpenMower. idle in the dock by then: it undocked as it was stopped
    mower.way = 'UNDOCKING';
    await stop(UNDOCK, 'UNDOCKING');
    at('IDLE', 1);
    mower.way = null;
    answer(false);
    await settle();
    expect(mower.calls).toEqual([PAUSE]);
  });

  it('that set off again before it was known what it is still gets the pause: it goes home instead of mowing on', async () => {
    os.info = undefined;
    let answer: (is: boolean) => void = () => {};
    os.asked = () => new Promise((r) => (answer = r));
    const by = async (id: string, way: string, then: string) => {
      await stop(id, way);
      says(then);
      answer(false);
      await settle();
    };
    for (const [id, way] of WAYS) {
      await by(id, way, 'MOWING');
      expect(mower.calls).toEqual([PAUSE]);
      says('DOCKING');
      expect(commandNote()).toMatchObject(GOES_HOME);
      expect(mower.hears.size).toBe(0);
    }
    // not one that was mowing already, nor one started by hand or doing something else by then
    await by(UNDOCK, 'MOWING', 'MOWING');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toMatchObject(TOO_LATE);
    await by(UNDOCK, 'UNDOCKING', 'AREA_RECORDING');
    expect(mower.calls).toEqual([]);
    expect(commandNote()).toMatchObject(TOO_LATE);
    mower.params = {[MODE]: 0};
    await by(UNDOCK, 'UNDOCKING', 'MOWING');
    expect(mower.calls).toEqual([]);
    expect(mower.actions).toEqual([UNDOCK, HOLD]);
    says('PAUSED');
    expect(commandNote()).toMatchObject(STAYS);
  });

  it('is never set on MowBite OS, which stays itself', async () => {
    os.info = {name: MOWBITE_OS, api: 69};
    for (const [id, way] of WAYS) await stop(id, way);
    expect(mower.calls).toEqual([]);
    mower.methods = new Set(['params.set', 'undocking.abort', 'docking.abort']);
    os.info = {name: MOWBITE_OS, api: 117};
    at('UNDOCKING');
    for (const [id] of WAYS) sendCommand(id);
    await settle();
    expect(mower.calls.map((c) => c.method)).toEqual(['undocking.abort', 'docking.abort']);
    expect(mower.hears.size).toBe(0);
  });
});
