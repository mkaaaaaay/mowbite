import {onTopic} from '../mqttClient';
import {RPC, TOPIC} from '../openmower';
import {callRpc} from '../rpc';
import {DEGREE} from './matrix';

// How the mower stands and moves many times a second, from the live channel of MowBite OS (live.subscribe): only to show,
// nothing goes by it. It sends for a while after it was asked and leaves out what it doesn't know

// the nose down and the left side up (rad)
export interface Tilt {
  pitch: number;
  roll: number;
}
export interface LiveSample {
  tilt: Tilt | null;
  // how fast each drive wheel turns (m/s), back is negative
  wheels: {left: number; right: number} | null;
  // the strongest jolt since the one before (g), 1 at rest
  accel: number | null;
}

// asked again this often, well before it ends (expires_s)
export const ASK_MS = 4000;
// a sample counts this long, 5 come a second or more
const FRESH_MS = 1000;
const TOPICS: string[] = [TOPIC.live, TOPIC.liveRemote];

export function readLive(text: string): LiveSample | null {
  let said: Record<string, unknown>;
  try {
    said = JSON.parse(text);
  } catch {
    return null;
  }
  const num = (key: string) => (typeof said?.[key] === 'number' ? (said[key] as number) : null);
  const [nose, side, left, right] = ['nose_up_deg', 'left_up_deg', 'wheel_left', 'wheel_right'].map(num);
  return {
    tilt: nose === null || side === null ? null : {pitch: -nose * DEGREE, roll: side * DEGREE},
    wheels: left === null || right === null ? null : {left, right},
    accel: num('accel'),
  };
}

let last: {at: number; sample: LiveSample} | null = null;
const heard = new Set<string>();
let asked = -Infinity;

// at: ms as performance.now(). null: nothing comes
export const lastLive = (at = performance.now()): LiveSample | null => (last && at - last.at < FRESH_MS ? last.sample : null);

// the small model and the 3D view over it ask as one
export async function askLive() {
  const now = performance.now();
  if (now - asked < ASK_MS * 0.7) return;
  asked = now;
  try {
    const {topic} = await callRpc<{topic: string}>(RPC.liveSubscribe, {});
    if (heard.has(topic) || !TOPICS.includes(topic)) return;
    heard.add(topic);
    onTopic(topic, (payload) => {
      const sample = readLive(payload.toString());
      if (sample) last = {at: performance.now(), sample};
    });
  } catch {
    // (asked again soon)
  }
}
