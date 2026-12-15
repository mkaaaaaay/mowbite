import {Buffer} from 'buffer';
import {knownOsPlatform} from './mowerOs';
import {getMqttClient, withPrefix} from './mqttClient';
import {TOPIC, TRON_PLATFORM} from './openmower';

// OpenMower takes remote driving on "teleop" as bson {vx, vz} (m/s forward, rad/s counterclockwise).
// The xCore stops the wheels when nothing arrived for a second (diff_drive_service.cpp), so this has to be sent
// over and over.
function twist(vx: number, vz: number): Buffer {
  const buf = Buffer.alloc(29);
  let o = 0;
  buf.writeInt32LE(29, o);
  o += 4;
  for (const [key, v] of [
    ['vx', vx],
    ['vz', vz],
  ] as const) {
    buf.writeUInt8(0x01, o++); // double
    o += buf.write(key + '\0', o, 'latin1');
    buf.writeDoubleLE(v, o);
    o += 8;
  }
  buf.writeUInt8(0, o);
  return buf;
}

// m/s at full stick for each step, the turn rate follows along up to what the mower turns at most: a Tron's driver goes
// 0.55 m/s and 0.7 rad/s (MowBite OS cuts off what's over), OpenMower 0.5 m/s and 1.5 rad/s
export const TURN_PER_SPEED = 3;
export function driveLimits(platform: string | null): {speeds: number[]; turn: number} {
  const tron = platform === TRON_PLATFORM;
  const top = tron ? 0.55 : 0.5;
  return {speeds: [0.15, 0.25, 0.35, top], turn: tron ? 0.7 : top * TURN_PER_SPEED};
}

const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

// a value that isn't a number stops, the rest stays within full stick at the mower's top speed and turn rate
export function sendDrive(vx: number, vz: number) {
  const {speeds, turn} = driveLimits(knownOsPlatform());
  const [x, z] = Number.isFinite(vx) && Number.isFinite(vz) ? [clamp(vx, Math.max(...speeds)), clamp(vz, turn)] : [0, 0];
  getMqttClient().publish(withPrefix(TOPIC.teleop), twist(x, z), {qos: 0});
}
