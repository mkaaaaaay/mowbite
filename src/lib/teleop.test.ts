import {describe, expect, it, vi} from 'vitest';

const sent = vi.hoisted(() => [] as Buffer[]);
vi.mock('./mqttClient', () => ({
  getMqttClient: () => ({publish: (_topic: string, b: Buffer) => sent.push(b)}),
  withPrefix: (t: string) => t,
}));
// the platform MowBite OS runs on, null on OpenMower
const platform = vi.hoisted(() => ({now: null as string | null}));
vi.mock('./mowerOs', () => ({knownOsPlatform: () => platform.now}));

import {driveLimits, sendDrive} from './teleop';

// vx and vz out of the bson document
const last = () => {
  const b = sent[sent.length - 1];
  return [b.readDoubleLE(8), b.readDoubleLE(20)];
};

describe('sendDrive', () => {
  it('sends what it gets within full stick at the top speed', () => {
    sendDrive(0.2, -0.6);
    expect(last()).toEqual([0.2, -0.6]);
    sendDrive(3, -9);
    expect(last()).toEqual([0.5, -1.5]);
  });

  it('keeps a Tron within what its driver takes, 0.55 m/s and 0.7 rad/s', () => {
    platform.now = 'airseekers_tron';
    try {
      sendDrive(3, -9);
      expect(last()).toEqual([0.55, -0.7]);
      sendDrive(-3, 9);
      expect(last()).toEqual([-0.55, 0.7]);
      sendDrive(0.4, 0.6);
      expect(last()).toEqual([0.4, 0.6]);
    } finally {
      platform.now = null;
    }
  });

  it("stops for a value that isn't a number", () => {
    for (const [vx, vz] of [
      [NaN, 0.3],
      [0.3, Infinity],
      [-Infinity, 0],
    ]) {
      sendDrive(vx, vz);
      expect(last()).toEqual([0, 0]);
    }
  });
});

describe('driveLimits', () => {
  it('has the steps and the top turn rate of the mower: a Tron 0.55 and 0.7, the others 0.5 and 1.5', () => {
    expect(driveLimits('airseekers_tron')).toEqual({speeds: [0.15, 0.25, 0.35, 0.55], turn: 0.7});
    for (const p of [null, 'demo']) expect(driveLimits(p)).toEqual({speeds: [0.15, 0.25, 0.35, 0.5], turn: 1.5});
  });
});
