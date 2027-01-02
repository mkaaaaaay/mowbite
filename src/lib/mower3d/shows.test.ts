import {beforeAll, describe, expect, it} from 'vitest';
import {placeBy} from './matrix';
import {demoAt, follow, frameOf, holdOf, isMove, LOOP, MOVES, onArc, type Frame, type MoveName} from './shows';
import {loaded} from './testModels';

describe.each(['tron', 'nx'] as const)('the moves of the setup on the %s', (key) => {
  let frame: Frame;
  beforeAll(async () => {
    frame = frameOf(await loaded(key));
  });
  const nose = (move: MoveName, angle: number) => placeBy(holdOf(frame, move, angle), [frame.nose, 0, 0.1]);

  it('lifts the front round the rear axle', () => {
    for (const move of ['front_up', 'tilt_stop'] as const) {
      expect(nose(move, 15)[2]).toBeGreaterThan(0.1 + 0.1);
      const rear = placeBy(holdOf(frame, move, 15), frame.rear);
      frame.rear.forEach((v, i) => i !== 1 && expect(rear[i]).toBeCloseTo(v, 4));
    }
  });
  it('lifts the left side, the right wheel stays down', () => {
    const m = holdOf(frame, 'left_up', 15);
    expect(placeBy(m, [0, frame.side, 0])[2]).toBeGreaterThan(0.05);
    expect(placeBy(m, [0, -frame.wide, 0])[2]).toBeCloseTo(0, 4);
  });
  it('turns the nose to the left with the rear to the right and off the lawn', () => {
    expect(nose('turn_left', 33)[1]).toBeGreaterThan(0);
    const rear = placeBy(holdOf(frame, 'turn_left', 33), frame.rear);
    expect(rear[1] - frame.rear[1]).toBeLessThan(-0.1);
    expect(placeBy(holdOf(frame, 'turn_left', 33), [0, 0, 0])[2]).toBeGreaterThan(0.02);
    expect(placeBy(holdOf(frame, 'turn_left', 0, 0), [0.2, 0.1, 0.1])[2]).toBeCloseTo(0.1, 4);
  });
  it('has the arc beside the mower, higher up or further round with the angle', () => {
    for (const move of Object.keys(MOVES) as MoveName[]) {
      const [from, to] = [onArc(frame, move, 0), onArc(frame, move, MOVES[move].need)];
      if (move === 'turn_left') expect(to[1]).toBeLessThan(from[1]);
      else expect(to[2]).toBeGreaterThan(from[2]);
    }
    expect(onArc(frame, 'front_up', 0)[0]).toBeGreaterThan(frame.nose);
  });
});

describe('the hologram', () => {
  it('does the move and starts over', () => {
    expect(demoAt('front_up', 0)).toEqual({done: 0, shown: 1});
    expect(demoAt('front_up', 2).done).toBe(1);
    expect(demoAt('front_up', LOOP - 0.1).done).toBe(0);
    expect(demoAt('front_up', LOOP + 2)).toEqual(demoAt('front_up', 2));
  });
  it('fades a turn out, it is not swung back', () => {
    expect(demoAt('turn_left', 3.1)).toEqual({done: 1, shown: 0});
    expect(demoAt('turn_left', LOOP + 0.01).shown).toBeLessThan(0.1);
  });
  it('follows as far whatever the pictures a second', () => {
    let often = 0;
    for (let i = 0; i < 10; i++) often = follow(often, 10, 0.01);
    expect(often).toBeCloseTo(follow(0, 10, 0.1), 5);
  });
  it('knows the moves it has', () => {
    expect(['front_up', 'right_up', 'toString'].map(isMove)).toEqual([true, false, false]);
  });
});
