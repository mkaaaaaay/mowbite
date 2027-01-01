import {beforeAll, describe, expect, it} from 'vitest';
import {placeBy} from './matrix';
import {MOWERS} from './mowers';
import {hopAt, liftedBy, liftOf, pressedAt, pressOf, type LiftName, type PressName} from './presses';
import {frameOf, type Frame} from './shows';
import {loaded} from './testModels';

const LIFTS: LiftName[] = ['lift_front', 'lift_left', 'lift_right', 'lift_short'];
const PRESSES: PressName[] = ['stop_top', 'bumper_left', 'bumper_right'];

describe.each(['tron', 'nx'] as const)('the safety inputs of the setup on the %s', (key) => {
  let frame: Frame;
  const mower = MOWERS[key];
  beforeAll(async () => {
    frame = frameOf(await loaded(key));
  });

  it('has the arrows end at what they are about', () => {
    for (const name of PRESSES) {
      const {from, to, at} = pressOf(frame, mower, name);
      const far = (p: readonly number[]) => Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]);
      expect(far(to)).toBeLessThan(0.06);
      expect(far(from)).toBeGreaterThan(0.15);
    }
  });
  it('presses the bumper at the side of its sensor, a hull without one from the middle', () => {
    const [left, right] = (['bumper_left', 'bumper_right'] as const).map((name) => pressOf(frame, mower, name));
    if (key === 'tron') {
      expect(left.at[1]).toBeGreaterThan(0.1);
      expect(right.at[1]).toBe(-left.at[1]);
      expect(right.look.yaw).toBe(-left.look.yaw);
    } else expect([left.at[1], right.at[1]]).toEqual([0, 0]);
  });
  it('looks at the STOP button from the end it is at', () => {
    expect(Math.cos(pressOf(frame, mower, 'stop_top').look.yaw) > 0).toBe(key === 'tron');
  });
  it('lifts the side asked for, the other one stays down', () => {
    for (const [name, s] of [['lift_left', 1], ['lift_right', -1]] as const) {
      const m = liftOf(frame, name, 9);
      expect(placeBy(m, [0, s * frame.side, 0])[2]).toBeGreaterThan(0.03);
      expect(placeBy(m, [0, -s * frame.wide, 0])[2]).toBeCloseTo(0, 4);
    }
    expect(placeBy(liftOf(frame, 'lift_short', 9), [frame.nose, 0, 0.1])[2]).toBeGreaterThan(0.15);
  });
});

describe('the safety inputs of the setup', () => {
  it('tells which way it is lifted from its tilt', () => {
    const up = {pitch: -Math.PI / 18, roll: Math.PI / 36};
    expect(LIFTS.map((name) => Math.round(liftedBy(name, up)))).toEqual([10, 5, 0, 10]);
  });
  it('presses after a moment and lets go again, a brief lift is down at once', () => {
    expect([0, 1.4, 2.2].map(pressedAt)).toEqual([0, 1, 0]);
    expect(pressedAt(1.4 + 1.55)).toBeCloseTo(1);
    expect([0, 1.02, 1.5].map((t) => Math.round(hopAt(t)))).toEqual([0, 1, 0]);
  });
});
