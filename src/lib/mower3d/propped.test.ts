import {beforeAll, describe, expect, it} from 'vitest';
import {placeBy, type Vec3} from './matrix';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {BLUE, GREEN, RED} from './play';
import {playBlade} from './playBlade';
import {playChain, type ChainName} from './playChain';
import {playStopMoving, playWheels} from './playWheels';
import type {Work} from './propped';
import type {Corner} from './shapes';
import {points} from './glow';
import type {Shot, StageMower, StagePlay} from './stage';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';

const work = (o: Partial<Work> = {}): Work => ({up: true, runs: true, part: null, asks: false, input: false, failed: false, done: 0, ...o});
const isRed = ({picture: {color}}: Shot) => color[0] > color[1] && color[0] > color[2];
const isBlue = ({picture: {color}}: Shot) => color[2] > color[1] && color[2] > color[0];
const seen = (shot: Shot, mesh: string) => shot.picture.things.filter((t) => t.mesh === mesh && (t.shown ?? 1) > 0.01 && (t.as !== 'light' || t.tint![3] > 0.01));
const on = async (key: MowerKey): Promise<StageMower> => ({mower: MOWERS[key], models: await loaded(key)});
let tron: StageMower;
beforeAll(async () => {
  tron = await on('tron');
});

const CHAINS: ChainName[] = ['no_command', 'silence', 'driver_end'];
const PLAYS: [string, (m: StageMower) => StagePlay<Work>][] = [
  ['wheels', playWheels],
  ['stop_moving', playStopMoving],
  ...CHAINS.map((name): [string, (m: StageMower) => StagePlay<Work>] => [name, (m) => playChain(m, name)]),
  ['blade', playBlade],
];

describe('a mower propped up', () => {
  it.each(['tron', 'nx', 'classic', 'sa650', 'tango', 'mowit'] as const)('has the %s on a stand at its rear only, its front wheels on the floor', async (key) => {
    const mower = await on(key);
    const play = playWheels(mower);
    const shot = played(play)(work({part: 'forward'}), 3);
    const {hold} = shot.picture.mower!;
    const lowest = (name: 'left' | 'frontLeft') => Math.min(...points(mower.models.parts[name]).map((p) => placeBy(hold, p)[2]));
    expect(lowest('left')).toBeGreaterThan(0.045);
    expect(Math.abs(lowest('frontLeft'))).toBeLessThan(0.006);
    expect(seen(shot, 'stand')).toHaveLength(1);
    // all of it under the rear, its feet on the floor and its beam at the body
    const at = (play.shapes.stand as Corner[]).map((c): Vec3 => c.at);
    expect(Math.max(...at.map(([x]) => x))).toBeLessThan(mower.models.parts.frontLeft.place[12] - 0.05);
    expect(Math.min(...at.map(([, , z]) => z))).toBeCloseTo(0);
  });

  it('is shown by a hologram before the wheels start, the mower itself on the floor', () => {
    const go = played(playWheels(tron));
    const before = go(work({up: false, runs: false}), 3);
    expect(before.picture.mower).toMatchObject({raised: 0, ghost: expect.anything()});
    expect(seen(before, 'stand').map((t) => t.as)).toEqual(['hologram']);
    const starts = go(work({part: 'forward'}), 2);
    expect(starts.picture.mower!.raised).toBeGreaterThan(0.7);
    expect(starts.picture.mower!.ghost).toBeUndefined();
    expect(seen(starts, 'stand').map((t) => t.as)).toEqual([undefined]);
  });

  it.each(PLAYS)('%s is blue while it runs, green with the step and never after it failed', (_name, play) => {
    const ran = played(play(tron));
    expect(isBlue(ran(work(), 2))).toBe(true);
    const passed = ran(work({runs: false}), 1, true);
    expect([isGreen(passed), passed.picture.mower!.raised > 0.7]).toEqual([true, true]);
    const fails = played(play(tron));
    fails(work(), 2);
    for (const s of [0.1, 0.3, 3]) expect(isBlue(fails(work({runs: false, failed: true, done: 2}), s))).toBe(true);
    // on a device with less motion with the one picture there is of it
    const calm = (after: Partial<Work>, saved = false) => {
      const go = played(play(tron), true);
      go(work(), 0.05);
      return go(work({runs: false, ...after}), 0.05, saved);
    };
    expect(isGreen(calm({}, true))).toBe(true);
    expect(isBlue(calm({failed: true}))).toBe(true);
  });
});

describe('the wheels', () => {
  const speeds = (shot: Shot) => {
    const [, , ahead, round] = shot.picture.flow!;
    return [ahead - round, ahead + round].map((v) => Math.round(v));
  };
  it.each([
    ['forward', [1, 1]],
    ['backward', [-1, -1]],
    ['left', [-1, 1]],
    ['right', [1, -1]],
  ])('turn the way of the part %s', (part, way) => {
    const go = played(playWheels(tron));
    const was = go(work({part}), 1).picture.mower!.turned!;
    const shot = go(work({part}), 1);
    expect(speeds(shot)).toEqual(way);
    const {left, right} = shot.picture.mower!.turned!;
    expect([Math.sign(left - was.left), Math.sign(right - was.right)]).toEqual(way);
  });
  it('flashes green with a part that passed', () => {
    const go = played(playWheels(tron));
    go(work({part: 'forward'}), 2);
    expect(isGreen(go(work({part: 'backward', done: 1}), 0.3))).toBe(true);
    expect(isBlue(go(work({part: 'backward', done: 1}), 1))).toBe(true);
    // but not as they start over
    expect(isBlue(go(work({part: 'forward', done: 0}), 0.3))).toBe(true);
  });
  it('has both the same and still at the question which one turns', () => {
    const go = played(playWheels(tron));
    go(work({part: 'right', done: 3}), 1);
    go(work({part: 'one_wheel', done: 4, asks: true}), 1.5);
    const a = go(work({part: 'one_wheel', done: 4, asks: true}), 0.5);
    const b = go(work({part: 'one_wheel', done: 4, asks: true}), 1);
    expect(b.picture.mower!.turned).toEqual(a.picture.mower!.turned);
    expect(speeds(b)).toEqual([0, 0]);
    for (const shot of [a, b]) {
      expect(seen(shot, 'run')).toEqual([]);
      for (const mesh of ['halo', 'hoop']) {
        const [left, right] = [1, -1].map((side) => seen(shot, mesh).filter((t) => t.model[13] * side > 0));
        expect(left.length).toBeGreaterThan(0);
        expect(left.map((t) => t.tint)).toEqual(right.map((t) => t.tint));
      }
    }
    // from behind, its left on the left
    expect(Math.abs(b.view.yaw)).toBeCloseTo(Math.PI, 1);
  });
});

describe('a stop by hand', () => {
  const PARTS: [string, (m: StageMower) => StagePlay<Work>, string[]][] = [
    ['stop_moving', playStopMoving, ['stop', 'bumper_left', 'bumper_right']],
    ['blade', playBlade, ['stop', 'lift', 'bumper']],
  ];
  const turnsIn = (shot: Shot) => seen(shot, 'run').length + seen(shot, 'spin').length > 0;
  it.each(PARTS.flatMap(([name, play, parts]) => parts.map((part) => [`${name} ${part}`, play, part] as const)))('%s is red only while its input is on, and turns again once asked', (_name, play, part) => {
    const go = played(play(tron));
    const waits = go(work({part}), 2);
    expect([isBlue(waits), turnsIn(waits), waits.inks.includes(BLUE)]).toEqual([true, true, true]);
    const came = go(work({part, input: true}), 0.4);
    expect([isRed(came), turnsIn(came), came.rings.includes(RED), came.inks.length]).toEqual([true, false, true, 0]);
    // held on to for long it stays so
    expect(isRed(go(work({part, input: true}), 3))).toBe(true);
    const asks = go(work({part, asks: true}), 1);
    expect([isRed(asks), isGreen(asks), turnsIn(asks), asks.inks.length]).toEqual([false, false, false, 0]);
    expect(turnsIn(go(work({part}), 1))).toBe(true);
  });
  it('points to the side of the bumper that is asked for', () => {
    const sides = ['bumper_left', 'bumper_right'].map((part) => Math.sign(played(playStopMoving(tron))(work({part}), 2).view.yaw));
    expect(sides).toEqual([1, -1]);
  });
  it('has a light at the nose of a mower without a bumper of its own', async () => {
    const [nx, own] = [await on('nx'), tron].map((m) => played(playStopMoving(m))(work({part: 'bumper_left'}), 1));
    expect([seen(nx, 'spot').length, seen(own, 'spot').length]).toEqual([1, 0]);
  });
});

describe('the stops the mower does not say anything of', () => {
  it.each(CHAINS)('%s is a hologram that goes round and round until the step passed', (name) => {
    const go = played(playChain(tron, name));
    const [turns, stands] = [new Set<number>(), new Set<number>()];
    go(work(), 1);
    for (let i = 0; i < 80; i++) {
      const shot = go(work(), 0.1);
      expect(shot.picture.mower!.built!.to).toBeLessThan(0.1);
      expect([isBlue(shot), shot.inks.includes(RED), shot.inks.includes(GREEN)]).toEqual([true, false, false]);
      if (seen(shot, 'run').length) turns.add(i);
      if (seen(shot, 'hoop').length) stands.add(i);
    }
    expect([turns.size > 20, stands.size > 20]).toEqual([true, true]);
    const passed = go(work({runs: false}), 1.5, true);
    expect(passed.picture.mower!.built).toBeUndefined();
    expect([isGreen(passed), passed.inks]).toEqual([true, []]);
  });
  it("has the Tron's own boards for it, the others one and a computer that are only a picture", async () => {
    const meshes = (m: StageMower, play: (m: StageMower) => StagePlay<Work>, part: string | null = null) => {
      const shot = played(play(m))(work({part}), 2);
      return [...new Set(shot.picture.things.map((t) => t.mesh))].filter((mesh) => ['main', 'drive', 'cutter', 'board', 'computer'].includes(mesh));
    };
    const nx = await on('nx');
    for (const name of CHAINS) expect([meshes(tron, (m) => playChain(m, name)), meshes(nx, (m) => playChain(m, name))]).toEqual([['main', 'drive'], ['computer', 'board']]);
    expect([meshes(tron, playBlade, 'on_off'), meshes(nx, playBlade, 'on_off')]).toEqual([['main', 'cutter'], ['computer', 'board']]);
  });
  it.each(CHAINS)('%s has the wheels held on a device with less motion', (name) => {
    const shot = played(playChain(tron, name), true)(work(), 0.05);
    expect([seen(shot, 'run').length, seen(shot, 'hoop').length]).toEqual([0, 4]);
  });
});

describe('the blade', () => {
  it('has its disc come off before it starts, and no more after', () => {
    const go = played(playBlade(tron));
    expect(seen(go(work({up: false, runs: false}), 2), 'blade').map((t) => t.as)).toEqual(['hologram']);
    for (const part of ['on_off', 'lease', 'silent', 'stop', 'lift', 'bumper']) expect(seen(go(work({part}), 2), 'blade')).toEqual([]);
    expect(seen(go(work({runs: false}), 1, true), 'blade')).toEqual([]);
  });
  it('is a hologram for the stops by itself, glass below for those by hand', () => {
    const go = played(playBlade(tron));
    for (const part of ['on_off', 'lease', 'silent', 'stop', 'lift', 'bumper']) {
      const {built, glass} = go(work({part}), 2).picture.mower!;
      const byHand = ['stop', 'lift', 'bumper'].includes(part);
      expect([!!built, !!glass]).toEqual([!byHand, byHand]);
    }
    expect(go(work({runs: false}), 2, true).picture.mower!.glass).toBeUndefined();
  });
  it('has the front lifted by a hologram, by the mower itself once it says so', () => {
    const go = played(playBlade(tron));
    const waits = go(work({part: 'lift'}), 2);
    expect(waits.picture.mower!.ghost).toBeDefined();
    const nose = (shot: Shot) => placeBy(shot.picture.mower!.hold, [0.6, 0, 0.1])[2];
    const lifted = go(work({part: 'lift', input: true}), 1);
    expect(nose(lifted)).toBeGreaterThan(nose(waits) + 0.05);
    expect(lifted.picture.mower!.ghost).toBeUndefined();
  });
});
