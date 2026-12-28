import {afterAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {createWorld} from './demo/world';
import {RPC, TOPIC} from './openmower';

const mower = vi.hoisted(() => ({sent: [] as [string, Record<string, unknown>][], answer: (() => null) as (method: string, params: Record<string, unknown>) => unknown}));
vi.mock('./rpc', async (original) => ({
  ...(await original<typeof import('./rpc')>()),
  callRpc: async (method: string, params: Record<string, unknown>) => {
    mower.sent.push([method, params]);
    return mower.answer(method, params);
  },
}));
const {addFix, ago, compassOf, createTrail, expertTabs, filterLog, loadSensorDay, loadSensors, logNodes, logText, moreLog, TRAIL_BOX, trailView, valueText} = await import('./expert');

const line = (t: number, msg: string, level: 'WARN' | 'ERROR' | 'FATAL' = 'WARN', node = 'mowbite_ntrip') => ({t, level, node, msg});
beforeEach(() => void (mower.sent.length = 0));

describe('the parts of the page', () => {
  const all = new Set<string>([RPC.logs, RPC.sensorsList, RPC.sensorsHistory]);
  it('are those the mower has something for', () => {
    expect(expertTabs(true, all, {heading_valid: 0})).toEqual(['log', 'position', 'sensors']);
    expect(expertTabs(true, new Set([RPC.logs]), {heading: 1})).toEqual(['log']);
    expect(expertTabs(true, new Set([RPC.sensorsHistory]), undefined)).toEqual([]);
    expect(expertTabs(true, null, undefined)).toEqual([]);
  });
  it('are none on OpenMower, whatever it has', () => {
    expect(expertTabs(false, all, {heading_valid: 1})).toEqual([]);
  });
});

describe("the mower's log as it comes", () => {
  it('starts with all there is and goes on from a bit before the newest, each line once in the order of time', async () => {
    mower.answer = () => [line(100, 'a'), line(104, 'c')];
    const first = await moreLog([]);
    mower.answer = () => [line(103, 'b', 'ERROR', '/mowbite_logic'), line(104, 'c'), line(104, 'c', 'WARN', 'other'), line(108, 'd')];
    const next = await moreLog(first);
    expect(mower.sent).toEqual([
      [RPC.logs, {limit: 1000}],
      [RPC.logs, {limit: 1000, since: 102}],
    ]);
    expect(next.map((l) => `${l.node} ${l.msg}`)).toEqual(['mowbite_ntrip a', 'mowbite_logic b', 'mowbite_ntrip c', 'other c', 'mowbite_ntrip d']);
    expect([next[0], next[2]]).toEqual([first[0], first[1]]);
    expect(next[0]).toBe(first[0]);
  });
  it('stays the same while nothing new came, and keeps the newest thousand', async () => {
    const known = Array.from({length: 1000}, (_, i) => line(i, String(i)));
    mower.answer = () => [line(999, '999')];
    expect(await moreLog(known)).toBe(known);
    mower.answer = () => [line(1000, '1000')];
    const next = await moreLog(known);
    expect([next.length, next[0].msg, next[999].msg]).toEqual([1000, '1', '1000']);
  });

  const lines = [line(1, 'No corrections'), line(2, 'Path blocked', 'ERROR', 'mowbite_planner'), line(3, 'Out of memory', 'FATAL', ''), line(4, 'Slow', 'WARN', 'mowbite_planner')];
  const all = {level: 'all', node: null, text: ''} as const;
  it('is filtered by level, part and text, a fatal line counts as an error', () => {
    const msgs = (f: Parameters<typeof filterLog>[1]) => filterLog(lines, f).map((l) => l.msg);
    expect(msgs(all)).toHaveLength(4);
    expect(msgs({...all, level: 'warnings'})).toEqual(['No corrections', 'Slow']);
    expect(msgs({...all, level: 'errors'})).toEqual(['Path blocked', 'Out of memory']);
    expect(msgs({...all, node: 'mowbite_planner'})).toEqual(['Path blocked', 'Slow']);
    expect(msgs({...all, text: ' PLANNER '})).toEqual(['Path blocked', 'Slow']);
    expect(msgs({level: 'warnings', node: 'mowbite_planner', text: 'blocked'})).toEqual([]);
    expect(logNodes(lines)).toEqual(['mowbite_ntrip', 'mowbite_planner']);
    // the one picked stays though its lines are gone
    expect(logNodes([], 'mowbite_ntrip')).toEqual(['mowbite_ntrip']);
  });
  it('is copied with day and time, level and part', () => {
    const t = new Date(2026, 11, 24, 6, 4, 8).getTime() / 1000;
    expect(logText([line(t, 'No corrections'), line(t + 1, 'Out', 'FATAL', '')])).toBe('2026-12-24 06:04:08 WARN mowbite_ntrip: No corrections\n2026-12-24 06:04:09 FATAL Out');
  });
});

describe('the position', () => {
  it('has its heading as a compass does', () => {
    expect([0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, 1.5717].map(compassOf)).toEqual([90, 0, 270, 180, 45, 0]);
  });
  it('leaves the way of the last five minutes behind, the last point stays while it stands', () => {
    let trail: ReturnType<typeof addFix> = [];
    for (let t = 0; t <= 600; t += 60) trail = addFix(trail, {x: t, y: 0, t});
    expect(trail.map((f) => f.t)).toEqual([300, 360, 420, 480, 540, 600]);
    expect(addFix(trail, {x: 600.01, y: 0, t: 601})).toHaveLength(5);
    const still = addFix(trail, {x: 600, y: 0, t: 5000});
    expect(still.map((f) => f.t)).toEqual([600]);
    expect(addFix(still, {x: 600, y: 0, t: 5001})).toBe(still);
    expect(addFix(still, {x: 601, y: 0, t: 5002}).map((f) => f.t)).toEqual([600, 5002]);
  });
});

describe('the trail as it is drawn', () => {
  const way = (...all: [number, number, number][]) => all.map(([x, y, t]) => ({x, y, t}));
  const inside = ([x, y]: [number, number]) => x > 0 && x < TRAIL_BOX.width && y > 0 && y < TRAIL_BOX.height;
  it('is told on when it grows, and starts empty with each page', () => {
    const trail = createTrail();
    let told = 0;
    const stop = trail.subscribe(() => told++);
    trail.add({x: 0, y: 0, t: 1});
    trail.add({x: 0, y: 0, t: 2});
    expect([trail.get().length, told]).toEqual([1, 1]);
    stop();
    trail.add({x: 1, y: 0, t: 3});
    expect([trail.get().length, told]).toEqual([2, 1]);
    expect(createTrail().get()).toEqual([]);
  });
  it('fits the box with north up, one position alone too', () => {
    for (const trail of [way([12.4, 3.1, 0]), way([3, 3, 0]), way([0, 0, 0], [1, 0.5, 1], [2, 1, 2]), way([-80, 5, 0], [-79, 60, 1])]) {
      const {at} = trailView(trail);
      expect(trail.map((f) => inside(at(f)))).toEqual(trail.map(() => true));
    }
    const {at} = trailView(way([0, 0, 0], [1, 1, 1]));
    expect(at({x: 1, y: 1})[0]).toBeGreaterThan(at({x: 0, y: 0})[0]);
    expect(at({x: 1, y: 1})[1]).toBeLessThan(at({x: 0, y: 0})[1]);
  });
  it('has its last minute apart from before, joined, and no line where it was not seen', () => {
    const {lines} = trailView(way([0, 0, 0], [1, 0, 10], [2, 0, 80], [3, 0, 100], [9, 0, 120], [10, 0, 121]));
    expect(lines.map((l) => [l.recent, l.points.map((f) => f.x)])).toEqual([
      [false, [0, 1]],
      [true, [1, 2, 3]],
      [true, [9, 10]],
    ]);
  });
  it('has lines a metre apart, further apart for a long way', () => {
    const near = trailView(way([0, 0, 0], [3, 2, 1]));
    expect(near.step).toBe(1);
    expect(near.xs[1] - near.xs[0]).toBeCloseTo(near.at({x: 1, y: 0})[0] - near.at({x: 0, y: 0})[0]);
    // (beside the box as well, for a wide screen)
    expect([near.xs[0] < 0, near.xs[near.xs.length - 1] > TRAIL_BOX.width]).toEqual([true, true]);
    expect(trailView(way([0, 0, 0], [80, 60, 1])).step).toBeGreaterThan(1);
  });
});

describe('what is written of a value', () => {
  it('has the decimals its unit needs, a text stays as the mower has it', () => {
    expect([valueText(27.8712, 'V'), valueText(46.04, 'deg.C'), valueText(3035.4, 'rpm'), valueText(0.0204, 'm'), valueText(7, '')]).toEqual([
      '27.87\u00a0V',
      '46.0\u00a0°C',
      '3035\u00a0rpm',
      '0.020\u00a0m',
      '7.00',
    ]);
    expect(valueText('<b>streaming</b>', '')).toBe('<b>streaming</b>');
  });
  it('is that old in seconds, in minutes from two on', () => {
    expect([ago(0.34, 1), ago(12), ago(119), ago(125), ago(7300)]).toEqual(['0.3 s ago', '12 s ago', '119 s ago', '2 min ago', '2 h ago']);
  });
});

describe('the sensors', () => {
  const flags: Record<string, unknown> = {mowbiteDemoExpert: true, mowbiteDemoNtrip: true, mowbiteDemoSensors: {os_correction_age: null}};
  Object.assign(globalThis, {window: flags});
  const got: Record<string, string> = {};
  const now = Date.now();
  const w = createWorld((topic, text) => (got[topic] = text), {now, timer: false});
  afterAll(() => void delete (globalThis as {window?: unknown}).window);
  beforeEach(() => {
    mower.answer = async (method, params) => {
      w.published(TOPIC.rpcRequest, JSON.stringify({jsonrpc: '2.0', id: 'x', method, params}));
      await new Promise((r) => setTimeout(r, 60));
      return JSON.parse(got[TOPIC.rpcResponse]).result;
    };
  });

  it('come with their own id, the value as it is and when it came', async () => {
    const list = await loadSensors();
    const of = (id: string) => list.find((s) => s.id === id);
    expect(of('om_v_battery')).toMatchObject({unit: 'V', text: false, value: expect.any(Number), stamp: expect.any(Number)});
    expect(of('os_ntrip_state')).toMatchObject({text: true, value: 'connected'});
    expect(of('os_correction_age')).toMatchObject({value: null, stamp: null});
  });
  it('one has its last 48 h, asked for alone', async () => {
    const day = await loadSensorDay('om_v_battery');
    expect(mower.sent).toEqual([[RPC.sensorsHistory, {client: 'app', sensor_ids: ['om_v_battery']}]]);
    expect(day.length).toBeGreaterThan(570);
    expect(day[0].lo).toBeLessThan(day[0].v);
    expect(day[0].hi).toBeGreaterThan(day[0].v);
    expect(await loadSensorDay('nothing')).toEqual([]);
  });
});
