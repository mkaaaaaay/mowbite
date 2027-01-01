import {RPC, TOPIC} from '../openmower';
import type {Pose} from '../poseEaser';

// MowBite OS's live channel for the click tests (live.subscribe). The demo has it with window.mowbiteDemoLive only

const EXPIRES_S = 10;
const HALF_TRACK = 0.2; // m
// how steeply the demo's garden goes up along x and y there, 7 degrees at most
const slopeAt = ({x, y}: Pose) => ({x: 0.1 * Math.sin(x / 4), y: 0.07 * Math.cos(y / 5)});
const degrees = (slope: number) => Number(((Math.atan(slope) * 180) / Math.PI).toFixed(2));

// moved by hand (°): the nose up, the left side up, turned to the left
export interface Hand {
  nose?: number;
  left?: number;
  turn?: number;
}

export function demoLive(deliver: (topic: string, text: string) => void) {
  let until = 0;
  let before: {pose: Pose; t: number} | null = null;
  return {
    methods: {
      [RPC.liveSubscribe]: () => {
        until = Date.now() + EXPIRES_S * 1000;
        return {topic: TOPIC.live, rate: 5, expires_s: EXPIRES_S};
      },
    },
    // where the mower is now, t: ms. hand: how it's held
    at(pose: Pose, t: number, hand?: Hand) {
      const from = before;
      before = {pose: {...pose}, t};
      if (Date.now() > until) return;
      const [c, s] = [Math.cos(pose.heading), Math.sin(pose.heading)];
      const slope = slopeAt(pose);
      const dt = from ? (t - from.t) / 1000 : 0;
      const going = from && dt > 0 && dt < 1 ? {ahead: ((pose.x - from.pose.x) * c + (pose.y - from.pose.y) * s) / dt, turn: Math.sin(pose.heading - from.pose.heading) / dt} : null;
      deliver(
        TOPIC.live,
        JSON.stringify({
          t: t / 1000,
          ...pose,
          nose_up_deg: hand?.nose ?? degrees(slope.x * c + slope.y * s),
          left_up_deg: hand?.left ?? degrees(slope.y * c - slope.x * s),
          accel: going?.ahead ? 1.06 : 1,
          ...(going && {speed: going.ahead, wheel_left: going.ahead - going.turn * HALF_TRACK, wheel_right: going.ahead + going.turn * HALF_TRACK}),
        }),
      );
    },
  };
}
