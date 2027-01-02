import {beforeAll, describe, expect, it} from 'vitest';
import {MOWERS} from './mowers';
import {GREEN, RED} from './play';
import {playChain} from './playChain';
import {playLatch, playLink, playMeasured} from './playMeasure';
import type {Work} from './propped';
import type {StageMower} from './stage';
import type {Thing} from './stageRenderer';
import {loaded} from './testModels';
import {isGreen, played} from './testStage';
import {inputOf} from './stepKinds';

let mowers: StageMower[];
beforeAll(async () => {
  mowers = await Promise.all((['tron', 'nx'] as const).map(async (key) => ({mower: MOWERS[key], models: await loaded(key)})));
});
const work = (o: Partial<Work> = {}): Work => ({up: true, runs: true, part: null, asks: false, input: false, failed: false, done: 0, ...o});
const isRed = ({picture: {color}}: {picture: {color: readonly number[]}}) => color[0] > color[2] && color[0] > color[1];
// how much light is round the STOP button
const roundStop = ({picture}: {picture: {things: Thing[]}}) => picture.things.find((t) => t.mesh === 'spot')?.tint?.[3] ?? 0;

describe('the link', () => {
  it('looks into the mower while it is measured, green only once it passed', () => {
    for (const on of mowers) {
      const go = played(playLink(on));
      expect(go(work({up: false, runs: false}), 2).picture.mower!.glass).toBeUndefined();
      const runs = go(work(), 4);
      expect(runs.picture.mower!.glass).toBeDefined();
      expect([isGreen(runs), runs.inks.includes(GREEN)]).toEqual([false, false]);
      expect([roundStop(runs), runs.picture.mower!.stop![3] > 0.1]).toEqual([0, true]);
      const passed = go(work({runs: false}), 1, true);
      expect([isGreen(passed), roundStop(passed) > 0.3, passed.picture.mower!.stop![3]]).toEqual([true, true, 0]);
      expect(go(work({runs: false}), 4, true).picture.mower!.glass).toBeUndefined();
    }
  });
  it('closes again without green when it failed', () => {
    const go = played(playLink(mowers[0]));
    go(work(), 3);
    const failed = go(work({runs: false, failed: true}), 3);
    expect([isGreen(failed), failed.picture.mower!.glass]).toEqual([false, undefined]);
  });
});

describe('how the inputs are held', () => {
  it('knows the input of each part', () => {
    expect(['stop_short', 'stop_free', 'bumper_left', 'lift_hold', 'toString', null].map(inputOf)).toEqual(['stop', 'stop', 'bumper', 'lift', null, null]);
  });
  it('is red only while the mower says so, whatever is asked for', () => {
    for (const on of mowers) {
      const go = played(playLatch(on));
      for (const part of ['stop_short', 'stop_hold', 'stop_free', 'bumper_left', 'bumper_right', 'lift_hold', 'lift_free']) {
        const waits = go(work({part}), 3);
        expect([part, isRed(waits), waits.rings.includes(RED)]).toEqual([part, false, false]);
        expect([part, isRed(go(work({part, input: true}), 1))]).toEqual([part, true]);
      }
    }
  });
  it('has a ring round what the board holds, none round a bumper', () => {
    const go = played(playLatch(mowers[0]), true);
    expect(go(work({part: 'stop_hold', input: true}), 1).rings).toContain(RED);
    expect(go(work({part: 'bumper_left', input: true}), 1).rings).toEqual([]);
  });
  it('lifts the mower only once it says it is lifted, and puts it down to let go', () => {
    const go = played(playLatch(mowers[0]));
    const high = (o: Partial<Work>) => go(work(o), 2).picture.mower!.hold[2];
    const flat = high({part: 'lift_hold'});
    expect(high({part: 'lift_hold', input: true})).not.toBeCloseTo(flat, 2);
    expect(high({part: 'lift_free', input: true})).toBeCloseTo(flat, 2);
  });
  it('is green for a part that passed and then goes on', () => {
    const go = played(playLatch(mowers[0]));
    go(work({part: 'stop_short', input: true}), 2);
    expect(isGreen(go(work({part: 'stop_hold', done: 1}), 0.4))).toBe(true);
    expect(isGreen(go(work({part: 'stop_hold', done: 1}), 2))).toBe(false);
  });
});

describe('the last command', () => {
  it('keeps the wheels turning until its time is up', () => {
    const turned = (from: number, to: number) => {
      const go = played(playChain(mowers[0], 'setpoint'));
      const before = go(work(), from).picture.mower!.turned!.left;
      return go(work(), to - from).picture.mower!.turned!.left - before;
    };
    // (the loop begins after 0.7 s, its last command goes out 1.6 s later and lasts until 3.9 s)
    expect(turned(2.6, 3.6)).toBeGreaterThan(1);
    expect(turned(5.2, 5.8)).toBeCloseTo(0, 1);
  });
});

describe('the release', () => {
  it('lights up only what passed, and is green itself only once it is released', () => {
    for (const on of mowers) {
      const go = played(playMeasured(on));
      const some = go({passed: ['stop', 'wheels'], restarts: false}, 5);
      const {stop, stopStays, wheels, fronts, bumper} = some.picture.mower!;
      // (the button stays red, the green is round it)
      expect([!!stop, stopStays, roundStop(some) > 0.3, !!wheels, !!fronts, !!bumper, isGreen(some)]).toEqual([false, true, true, true, false, false, false]);
      expect(roundStop(played(playMeasured(on))({passed: ['wheels'], restarts: false}, 5))).toBe(0);
      expect(isGreen(go({passed: ['stop', 'wheels'], restarts: true}, 2))).toBe(false);
      expect(isGreen(go({passed: ['stop', 'wheels'], restarts: false}, 1, true))).toBe(true);
    }
  });
  it('stays shut while nothing passed', () => {
    expect(played(playMeasured(mowers[0]))({passed: [], restarts: false}, 3).picture.mower!.glass).toBeUndefined();
  });
});
