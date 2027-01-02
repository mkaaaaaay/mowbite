import {toBase64} from './base64';
import {RPC} from './openmower';
import {percent, type QuietStatus, type QuietTime} from './quiet';
import {callRpc, RpcError} from './rpc';
import {sha256Hex} from './sha256';
import {MAX_SOUND_BYTES, MAX_SOUND_SECONDS, MIN_SOUND_SECONDS, PART_BYTES} from './soundLimits';

// the sounds of a mower with MowBite OS and a speaker (sound.*): one file for each situation or none, one volume for
// all of them. the situations and their files come from the mower

// the situations as the app calls them (open_mower_ros #347)
export const SITUATION_NAMES: Record<string, string> = {
  MOWING_START: 'Mowing starts',
  MOWING_COMPLETE: 'Mowing done',
  MOWING_PAUSED: 'Paused',
  DOCKING_START: 'Heading home',
  DOCKING_FAILED: 'Docking failed',
  CHARGING_START: 'Charging starts',
  CHARGING_DONE: 'Fully charged',
  LOW_BATTERY: 'Battery low',
  RAIN_DETECTED: 'Rain',
  AREA_RECORDING_MODE: 'Recording mode',
  EMERGENCY: 'Emergency stop',
  LIFT_TRIGGERED: 'Lifted',
  SCHEDULE_START: 'Scheduled start',
  MANUAL_MOWING_START: 'Hand mowing',
  BACKWARDS_START: 'Driving backward',
  SIREN: 'Siren',
};

export interface SoundFile {
  source: 'vendor' | 'os' | 'upload'; // came with the mower, with MowBite OS, or the user's own
  size: number; // bytes
  sha256: string;
  seconds: number;
}
export interface Situation {
  name: string;
  // what plays it, in english from the mower, not shown
  event: string;
  file: SoundFile | null;
}
export const SIREN_TONES = ['siren', 'two_tone', 'beeps', 'horn'] as const;
export type SirenTone = (typeof SIREN_TONES)[number];
export interface Sounds extends QuietStatus<SoundQuiet> {
  situations: Situation[];
  volume: number; // 0..100, 0 is silent for everything
  // whether the owner fitted a speaker; null on a mower that has one built in (no question)
  speaker?: Speaker | null;
  // the tone of MowBite OS for SIREN, heard without an own file for it (api 156); null: only the board's own
  siren_tone?: SirenTone | null;
  // the board's own sounds (api 92): own, quiet while MowBite OS plays its sounds, pending until the board takes the
  // last answer; null where nothing is asked, undefined from an older OS
  board_sounds?: BoardSounds | null;
}
export type Speaker = 'unset' | 'present' | 'absent';
export type BoardSounds = 'own' | 'quiet' | 'pending';
// the owner said no speaker is fitted, or hasn't answered: MowBite OS plays nothing
export const noSpeaker = (s: Speaker | null | undefined) => s === 'unset' || s === 'absent';

// the sounds muted or quieter in the quiet time; the warnings (an emergency stop, a scheduled start) at full volume or
// like the rest
export interface SoundQuiet extends QuietTime {
  effect: 'mute' | 'quieter';
  volume: number; // 1..100 % of the volume
  warnings: 'keep' | 'quiet';
}
export const saveSoundQuiet = (q: SoundQuiet) => callRpc<{quiet: SoundQuiet}>(RPC.soundQuiet, {quiet: {...q, volume: percent(q.volume)}});

export const testSound = () => callRpc<{seconds: number; volume: number}>(RPC.soundTest, {});
// the speaker answer and the siren's tone as last heard from the mower, for the hint of the group and the alarm
let heardSpeaker: Speaker | null | undefined;
let heardTone: SirenTone | null | undefined;
const speakerListeners = new Set<() => void>();
function hear<T extends {speaker?: Speaker | null; siren_tone?: SirenTone | null}>(r: T) {
  if ('speaker' in r) heardSpeaker = r.speaker;
  if ('siren_tone' in r) heardTone = r.siren_tone;
  speakerListeners.forEach((l) => l());
  return r;
}
export const listenSpeaker = (l: () => void) => {
  speakerListeners.add(l);
  return () => void speakerListeners.delete(l);
};
export const lastSpeaker = () => heardSpeaker;
export const lastSirenTone = () => heardTone;
export const saveSirenTone = (tone: SirenTone) => callRpc<{siren_tone: SirenTone; seconds: number}>(RPC.soundSirenTone, {tone}).then(hear);
export const saveSpeaker = (present: boolean) => callRpc<Pick<Sounds, 'speaker' | 'board_sounds'>>(RPC.soundSpeaker, {present}).then(hear);
export const loadSounds = () => callRpc<Sounds>(RPC.soundList).then(hear);
export const playSound = (situation: string) => callRpc<{situation: string; seconds: number}>(RPC.soundPlay, {situation});
export const stopSound = () => callRpc(RPC.soundStop);
// the volume of the sounds and, from api 108, that of talking through the mower: read without either, set with one or both
export const soundVolumes = (set: {volume?: number; talk?: number} = {}) => callRpc<{volume: number; talk?: number}>(RPC.soundVolume, set);
// the own sound deleted, the situation's sound after it: the vendor's, MowBite OS's or none
export const deleteSound = (situation: string) =>
  callRpc<{situation: string; source: 'vendor' | 'os' | null; file: SoundFile | null}>(RPC.soundDelete, {situation});

// the answer to a part; the last one is checked and converted first, up to about 30 s
const PART_MS = 30000;
const CHECK_MS = 60000;
// an upload that broke off stays on the mower up to a minute after its last part, another file is turned down meanwhile
// (BUSY), the same one for the same situation starts anew
export const HELD_MS = 60000;
// whether an error after parts went out leaves it there: no answer or no connection, the mower drops one it turned down
export const leftHeld = (e: unknown) => !(e instanceof RpcError) || e.code === 'timeout';

export const splitParts = (bytes: Uint8Array, size = PART_BYTES): Uint8Array[] =>
  Array.from({length: Math.ceil(bytes.length / size)}, (_, i) => bytes.subarray(i * size, (i + 1) * size));

// a file the phone turns down before sending, as MowBite OS's refusal would say it; seconds null: it doesn't decode,
// undefined: not known (yet)
export function soundRefusal(size: number, seconds?: number | null): {reason: string; limit?: number; seconds?: number} | null {
  if (size > MAX_SOUND_BYTES) return {reason: 'TOO_LARGE', limit: MAX_SOUND_BYTES};
  if (seconds === null || size === 0) return {reason: 'NOT_MP3'};
  if (seconds !== undefined && seconds > MAX_SOUND_SECONDS) return {reason: 'TOO_LONG', limit: MAX_SOUND_SECONDS, seconds};
  if (seconds !== undefined && seconds < MIN_SOUND_SECONDS) return {reason: 'TOO_SHORT', limit: MIN_SOUND_SECONDS, seconds};
  return null;
}

// how long the file plays, null if it isn't audio this phone can decode, undefined without web audio
async function soundSeconds(bytes: Uint8Array): Promise<number | null | undefined> {
  if (typeof OfflineAudioContext === 'undefined') return undefined;
  try {
    // (decoding takes the buffer away, a copy goes)
    return (await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice().buffer)).duration;
  } catch {
    return null;
  }
}

export interface Uploaded {
  situation: string;
  source: 'upload';
  duration_s: number;
  sha256: string;
}

// an own sound for a situation: checked here, then sent part by part. step tells which part goes out (from 0)
export async function uploadSound(situation: string, file: Blob, step: (part: number, parts: number) => void): Promise<Uploaded> {
  const refuse = (r: {reason: string}) => new RpcError(RPC.soundUpload, -32600, r.reason, {event: 'SOUND_REFUSED', ...r});
  const big = soundRefusal(file.size);
  if (big) throw refuse(big);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const wrong = soundRefusal(bytes.length, await soundSeconds(bytes));
  if (wrong) throw refuse(wrong);
  const sha256 = await sha256Hex(bytes);
  const parts = splitParts(bytes);
  let answer: unknown;
  for (let part = 0; part < parts.length; part++) {
    step(part, parts.length);
    const last = part === parts.length - 1;
    answer = await callRpc(RPC.soundUpload, {situation, part, parts: parts.length, data: toBase64(parts[part]), sha256}, last ? CHECK_MS : PART_MS);
  }
  return answer as Uploaded;
}
