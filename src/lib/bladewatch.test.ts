import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {TOPIC} from './openmower';

// docker/bladewatch.awk with the names from openmower.sh, as in the container, on a clock of the test's own
const AWK_SH = ['-c', '. ./docker/openmower.sh && exec awk -f docker/bladewatch.awk'];
const END = '0123456789abcdef';
const A = 'aaaaaaaa-0001';
const B = 'bbbbbbbb-0002';

let dir = '';
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'bladewatch-'))));
afterEach(() => rmSync(dir, {recursive: true, force: true}));
const armed = () => join(dir, 'armed');

// a message: when it came (s since the boot), its topic and payload, r: one the broker kept
type Msg = [t: number, topic: string, payload: string, r?: 1];
const keep = (t: number, id = A, r?: 1): Msg => [t, TOPIC.bladeKeep, id, r];
const entry = (on: boolean) => `{"action_id":"mower_logic:area_recording/stop_manual_mowing","action_name":"Stop Manual Mowing","enabled":${on ? 1 : 0}}`;
const list = (t: number, on: boolean | null, r?: 1): Msg => [
  t,
  TOPIC.actions,
  `[{"action_id":"mower_logic:area_recording/start_recording","action_name":"Start","enabled":1}${on === null ? '' : `,${entry(on)}`}]`,
  r,
];
const state = (t: number, mode = 'AREA_RECORDING', r?: 1): Msg => [t, TOPIC.robotState, `{"battery_percentage":0.8,"current_state":"${mode}","emergency":0}`, r];
const every = (from: number, to: number, make: (t: number) => Msg): Msg[] => Array.from({length: to - from + 1}, (_, i) => make(from + i));
// in the order they came (at the same time: as given)
const inOrder = (...m: (Msg | Msg[])[]): Msg[] => m.flatMap((x) => (typeof x[0] === 'number' ? [x as Msg] : (x as Msg[]))).sort((a, b) => a[0] - b[0]);

function run(msgs: Msg[], env: Record<string, string> = {}): string[] {
  writeFileSync(join(dir, 'uptime'), [msgs[0]?.[0] ?? 0, ...msgs.map((m) => m[0])].map((t) => `${t.toFixed(2)} 1.00\n`).join(''));
  const r = spawnSync('sh', AWK_SH, {
    input: msgs.map(([, topic, payload, kept]) => `${kept ?? 0} om/${topic} ${payload} ${END}\n`).join(''),
    env: {...process.env, LC_ALL: 'C', MOWER_MQTT_PREFIX: 'om/', END, BOOT: 'boot-1', UPTIME: join(dir, 'uptime'), ARMED: armed(), OS_FILES: `${dir}/os ${dir}/os.kept`, ...env},
    encoding: 'utf8',
  });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  return r.stdout.split('\n').filter(Boolean);
}
const offs = (out: string[]) => out.filter((l) => l === 'off').length;
// mowing by hand from 100 on, the app heard until `last`, the mower's state every second until `to`
const mowing = (last: number, to: number, id = A) =>
  inOrder(state(99), list(99, false), keep(100, id), list(100.2, true), every(101, last, (t) => keep(t, id)), every(101, to, (t) => state(t + 0.5)));

describe('the watch over the blade of mowing by hand', () => {
  it('leaves the blade alone as long as the app is heard', () => {
    expect(run(mowing(160, 160))).toEqual([]);
  });

  it('switches it off after 6 s without the app, not before, again every second', () => {
    expect(run(mowing(110, 115))).toEqual([]);
    expect(run(mowing(110, 116))).toEqual(['off']);
    expect(run(mowing(110, 120))).toEqual(['off', 'off', 'off', 'off', 'off']);
  });

  it('sends each of them though the states come a little early', () => {
    const early = inOrder(mowing(110, 116), Array.from({length: 5}, (_, i) => state(117.45 + i * 0.95)));
    expect(offs(run(early))).toBe(6);
  });

  it('never waits longer than 6 s, whatever is set', () => {
    for (const w of ['60', '0', '-1', 'x', '']) expect(run(mowing(110, 116), {BLADE_WAIT: w})).toEqual(['off']);
    expect(offs(run(mowing(110, 113), {BLADE_WAIT: '3'}))).toBe(1);
  });

  it("says when the mower's software connected, not for what the broker kept of it", () => {
    expect(run([[99, 'version/json', '{"version":"1.6.0"}', 1]])).toEqual([]);
    expect(run([[99, 'version/json', '{"version":"1.6.0"}']])).toEqual(['started']);
  });

  it('never without a word from the app, not for one the broker kept either', () => {
    expect(run(inOrder(state(99), list(100, true), every(101, 130, (t) => state(t))))).toEqual([]);
    expect(run(inOrder(keep(99, A, 1), state(99), list(100, true), every(101, 130, (t) => state(t))))).toEqual([]);
  });

  it('counts the word from just before the blade went on', () => {
    expect(offs(run(inOrder(state(99), list(99, false), keep(100), list(100.2, true), every(101, 107, (t) => state(t)))))).toBe(1);
  });

  it('says nothing after the blade was switched off as usual', () => {
    expect(run(inOrder(mowing(110, 130), list(110.6, false)))).toEqual([]);
  });

  it('ends with the off confirmed: a list after the first off, then a state', () => {
    const until = (t: number) => run(inOrder(mowing(110, 130), list(118.7, false)).filter((m) => m[0] <= t));
    expect(until(118.7)).toEqual(['off', 'off', 'off']);
    expect(until(119.5)).toEqual(['off', 'off', 'off', `told ${A}`]);
    expect(until(130)).toEqual(['off', 'off', 'off', `told ${A}`]);
  });

  it('is not confirmed by a list without the entry, an empty one or a state the broker kept', () => {
    expect(offs(run(inOrder(mowing(110, 125), list(117.6, null))))).toBe(10);
    expect(offs(run(inOrder(mowing(110, 125), [117.6, TOPIC.actions, '[]'])))).toBe(10);
    const out = run(inOrder(mowing(110, 117), list(117.6, false), state(117.7, 'AREA_RECORDING', 1), state(117.8, 'IDLE', 1), state(117.9, 'IDLE', 1), state(118, 'IDLE', 1)));
    expect(out).toEqual(['off', 'off']);
  });

  it('a list that says off, then one that says nothing, confirms nothing', () => {
    expect(run(inOrder(mowing(110, 118), list(117.6, false), list(117.7, null))).filter((l) => l !== 'off')).toEqual([]);
  });

  it('a list the broker kept counts only with a state after it', () => {
    expect(run(inOrder(mowing(110, 118), list(117.6, false, 1)))).toEqual(['off', 'off', `told ${A}`]);
    expect(run(inOrder(mowing(110, 117), list(117.6, false, 1)))).toEqual(['off', 'off']);
  });

  it('ends with three states of another mode in a row, a single one may be late', () => {
    const gone = [117.6, 117.7, 117.8].map((t) => state(t, 'IDLE'));
    expect(run(inOrder(mowing(110, 117), gone))).toEqual(['off', 'off', `told ${A}`]);
    expect(run(inOrder(mowing(110, 117), gone.slice(0, 2)))).toEqual(['off', 'off']);
    // (one in between neither ends the watch before the off)
    expect(offs(run(inOrder(mowing(110, 116), state(105.7, 'IDLE'))))).toBe(1);
  });

  it('a late word, or one of another app, does not end the offs', () => {
    expect(offs(run(inOrder(mowing(110, 125), every(118, 125, (t) => keep(t)))))).toBe(10);
    expect(offs(run(inOrder(mowing(110, 125), every(118, 125, (t) => keep(t, B)))))).toBe(10);
  });

  it('an app away for longer than 6 s never holds a blade again', () => {
    // off confirmed at 117.5, someone else without a word of its own from 120 on, the old page back
    const other = inOrder(mowing(110, 150), list(116.7, false), list(120, true), every(121, 150, (t) => keep(t)));
    expect(run(other)).toEqual(['off', `told ${A}`]);
    // next to another app that is heard all along: the one away counts no more
    const two = inOrder(mowing(105, 140), every(101, 120, (t) => keep(t, B)), every(115, 140, (t) => keep(t)));
    expect(run(two.filter((m) => m[0] < 126))).toEqual([]);
    expect(offs(run(two.filter((m) => m[0] < 127)))).toBe(1);
  });

  it('two apps: heard is heard', () => {
    expect(run(inOrder(mowing(105, 130), every(101, 130, (t) => keep(t, B))))).toEqual([]);
  });

  it('a start held up for longer than 6 s: off at once when it gets through', () => {
    // the word before the start got through, the start and the words after it 8 s later
    const late = inOrder(state(99), list(99, false), keep(100), every(101, 110, (t) => state(t)), keep(108.1), list(108.3, true));
    expect(run(late.filter((m) => m[0] <= 108.1))).toEqual([]);
    expect(run(late.filter((m) => m[0] <= 108.3))).toEqual(['off']);
    // the list before the word
    const turned = inOrder(state(99), list(99, false), keep(100), every(101, 110, (t) => state(t)), list(108.1, true), keep(108.3));
    expect(run(turned.filter((m) => m[0] <= 108.1))).toEqual([]);
    expect(run(turned.filter((m) => m[0] <= 108.3))).toEqual(['off']);
  });

  it('goes by what it was told last while the list says nothing', () => {
    expect(offs(run(inOrder(mowing(110, 116), list(105.1, null))))).toBe(1);
    // never told, started in the middle of it
    expect(offs(run(inOrder(list(99, null), state(99), every(100, 105, (t) => keep(t)), every(100, 111, (t) => state(t + 0.5)))))).toBe(1);
  });

  it('passes over what is no id, and nothing of it gets out', () => {
    for (const id of ['short', 'x'.repeat(37), 'aaaaaaaa"; reboot', "aaaaaaaa'$(id)", 'aaaaaaaa`id`', 'aaaaaaaa bbbb', `aaaaaaaa\n0 om/${TOPIC.robotState} x`, 'äöüäöüäöü', ''])
      expect(run(mowing(110, 130, id)), JSON.stringify(id)).toEqual([]);
  });

  it('a payload over several lines is one message, the state in it none', () => {
    const fake = `x\n0 om/${TOPIC.actions} [${entry(false)}]\n0 om/${TOPIC.robotState} {"current_state":"AREA_RECORDING"}`;
    expect(offs(run(inOrder(mowing(110, 118), [116.7, TOPIC.bladeKeep, fake])))).toBe(3);
  });

  it('remembers only the last ids', () => {
    const many = Array.from({length: 500}, (_, i) => keep(100 + i / 1000, `flood-${1000 + i}`));
    expect(run(inOrder(mowing(110, 116), many))).toEqual(['off']);
  });

  it('rests on MowBite OS', () => {
    writeFileSync(join(dir, 'os'), 'schedule\nparams\n');
    expect(run(mowing(110, 130))).toEqual([]);
    // known from before a restart, until it's asked again
    rmSync(join(dir, 'os'));
    writeFileSync(join(dir, 'os.kept'), 'params\n');
    expect(run(mowing(110, 130))).toEqual([]);
    writeFileSync(join(dir, 'os'), '');
    expect(offs(run(mowing(110, 116)))).toBe(1);
  });

  it('rests on MowBite OS known only once the blade was on', () => {
    // (the marker written then says so here)
    expect(run(mowing(110, 130), {BOOT: 'params\nboot-1', OS_FILES: armed()})).toEqual([]);
  });
});

describe('over a restart of the container', () => {
  // (written by the watch itself while it's on)
  const kept = (up: number, boot = 'boot-1', id = A) => writeFileSync(armed(), `${boot} ${up} ${id}\n`);
  const back = (from: number, to: number) => inOrder(list(from, true, 1), every(from, to, (t) => state(t + 0.5)));

  it('keeps that it is on, every 30 s, and drops it with the off', () => {
    run(mowing(110, 110));
    expect(readFileSync(armed(), 'utf8')).toBe(`boot-1 100.20 ${A}\n`);
    run(mowing(150, 150));
    expect(Number(readFileSync(armed(), 'utf8').split(' ')[1])).toBeGreaterThanOrEqual(130);
    run(inOrder(mowing(110, 112), list(110.6, false)));
    expect(existsSync(armed())).toBe(false);
    run(inOrder(mowing(110, 130), list(118.7, false)));
    expect(existsSync(armed())).toBe(false);
  });

  it('watches without it too when it cannot be written', () => {
    for (const ARMED of [join(dir, 'missing', 'armed'), '/proc/armed']) expect(offs(run(mowing(110, 118), {ARMED})), ARMED).toBe(3);
  });

  it('switches the blade off when the app is not heard any more', () => {
    kept(180);
    expect(run(back(200, 207))).toEqual(['off']);
    kept(180);
    expect(run(back(200, 206))).toEqual([]);
  });

  it('goes on as before with the app still there', () => {
    kept(180);
    expect(run(inOrder(back(200, 230), every(201, 230, (t) => keep(t))))).toEqual([]);
  });

  it('not with one older than 2 min, of another start of the mower or unreadable', () => {
    kept(79);
    expect(run(back(200, 230))).toEqual([]);
    kept(180, 'boot-0');
    expect(run(back(200, 230))).toEqual([]);
    // (a clock behind it: another start too)
    kept(300);
    expect(run(back(200, 230))).toEqual([]);
    kept(180, 'boot-1', 'a"b`c$(d)');
    expect(run(back(200, 230))).toEqual([]);
    writeFileSync(armed(), '');
    expect(run(back(200, 230))).toEqual([]);
  });

  it("can hit someone else's blade once, not again after that", () => {
    kept(180);
    const other = inOrder(back(200, 240), list(207.7, false), list(210, true));
    expect(run(other)).toEqual(['off', `told ${A}`]);
    expect(existsSync(armed())).toBe(false);
  });

  it('is over with a blade that is off by now, or another mode', () => {
    kept(180);
    expect(run(inOrder(list(200, false, 1), every(200, 230, (t) => state(t + 0.5)), list(203, true)))).toEqual([]);
    expect(existsSync(armed())).toBe(false);
    kept(180);
    expect(run(inOrder(list(200, true, 1), every(200, 204, (t) => state(t + 0.5, 'IDLE')), every(205, 230, (t) => state(t + 0.5))))).toEqual([]);
  });
});
