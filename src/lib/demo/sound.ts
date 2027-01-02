import {fromBase64} from '../base64';
import {RPC} from '../openmower';
import {demoFlags, demoOn} from './flags';
import {sha256Js} from '../sha256';
import {QUIET_HOURS} from '../quiet';
import type {BoardSounds, SirenTone, Situation, SoundFile, SoundQuiet, Speaker} from '../sound';
import {checkedHours, checkedPercent, quietState} from './quiet';
import {osApi} from './system';
import {MAX_SOUND_BYTES, PART_BYTES} from '../soundLimits';

// The sounds of a mower with MowBite OS and a speaker for the click tests (sound.*), like the Tron answers them. The
// demo is an OpenMower and has none, a test switches them on before the page loads (window.mowbiteDemoSounds). A test
// sets window.mowbiteDemoSoundRefuse to a reason to have the next upload turned down with it

const made = (source: 'vendor' | 'os', seconds: number): SoundFile => ({source, size: Math.round(seconds * 32000), sha256: '0'.repeat(64), seconds});
const vendor = (seconds: number) => made('vendor', seconds);
const SITUATIONS: Situation[] = [
  {name: 'MOWING_START', event: 'STATE MOWING, not after PAUSED', file: vendor(2.4)},
  {name: 'MOWING_COMPLETE', event: 'JOB_COMPLETE', file: vendor(3.1)},
  {name: 'DOCKING_START', event: 'STATE DOCKING', file: null},
  {name: 'EMERGENCY', event: 'EMERGENCY', file: vendor(1.8)},
  {name: 'BACKWARDS_START', event: 'BACKWARDS_START', file: made('os', 2)},
];

// a refusal as the mower sends it: -32600 with the event in its data
class Refused extends Error {
  code = -32600;
  data: Record<string, unknown>;
  constructor(reason: string, message: string, fields: Record<string, unknown> = {}) {
    super(message);
    this.data = {event: 'SOUND_REFUSED', reason, message, severity: reason === 'NO_SPACE' ? 'warning' : 'info', resume: 'user', ...fields};
  }
}


// the speaker question of a mower without one built in, as window.mowbiteDemoSpeaker says (unset, absent or present);
// without it the demo has a speaker built in and asks nothing
function flagSpeaker(): Speaker | null {
  const v = demoFlags().mowbiteDemoSpeaker;
  return v === 'unset' || v === 'absent' || v === 'present' ? v : null;
}
// the board's own sounds of api 92 as window.mowbiteDemoBoardSounds says (own, quiet, pending, none for null); without
// it the field is missing as from an older OS
function flagBoardSounds(): BoardSounds | null | undefined {
  const v = demoFlags().mowbiteDemoBoardSounds;
  if (v === 'none') return null;
  return v === 'own' || v === 'quiet' || v === 'pending' ? v : undefined;
}

// the mower's quiet time of the sounds before anyone sets one
const QUIET_DEFAULT: SoundQuiet = {...QUIET_HOURS, effect: 'quieter', volume: 30, warnings: 'keep'};

export function demoSounds(): Record<string, (params: unknown) => unknown> {
  let volume = 60;
  let tone: SirenTone = 'siren';
  let talk = 80;
  let quiet: SoundQuiet = {...QUIET_DEFAULT};
  // an OS from before the quiet time (window.mowbiteDemoNoQuiet)
  const old = demoOn('NoQuiet');
  const situations = SITUATIONS.map((s) => ({...s}));
  let speaker = flagSpeaker();
  let board = flagBoardSounds();
  const find = (name?: string) => {
    const s = situations.find((x) => x.name === name);
    if (!s) throw new Error(`no situation ${name}`);
    return s;
  };
  // the upload under way: its situation, checksum, parts and the bytes so far
  let upload: {situation: string; sha256: string; parts: number; next: number; bytes: Uint8Array[]} | null = null;
  const rpcs: Record<string, (params: unknown) => unknown> = {
    [RPC.soundList]: () => ({situations, volume, speaker, ...(osApi() >= 156 && {siren_tone: tone}), ...(board !== undefined && {board_sounds: board}), ...(old ? {} : quietState(quiet))}),
    ...(osApi() >= 156 && {
      [RPC.soundSirenTone]: (params: unknown) => {
        const next = (params as {tone?: SirenTone})?.tone;
        if (!next || !['siren', 'two_tone', 'beeps', 'horn'].includes(next)) throw new Error('no such tone');
        tone = next;
        return {siren_tone: tone, seconds: 2};
      },
    }),
    [RPC.soundTest]: () => ({seconds: 0.6, volume: volume || 60}),
    [RPC.soundSpeaker]: (params) => {
      const present = (params as {present?: boolean})?.present;
      if (typeof present !== 'boolean') throw new Error('present is true or false');
      speaker = present ? 'present' : 'absent';
      // after a no the board's sounds are pending, as on a mower that wasn't at rest yet
      if (board) board = present ? 'quiet' : 'pending';
      return {speaker, ...(board !== undefined && {board_sounds: board})};
    },
    [RPC.soundQuiet]: (params) => {
      const q = (params as {quiet: SoundQuiet})?.quiet;
      const hours = checkedHours(q);
      if (!['mute', 'quieter'].includes(q.effect)) throw new Error('effect is mute or quieter');
      if (!['keep', 'quiet'].includes(q.warnings)) throw new Error('warnings is keep or quiet');
      quiet = {...hours, effect: q.effect, volume: checkedPercent(q.volume, 'volume'), warnings: q.warnings};
      return {quiet};
    },
    [RPC.soundPlay]: (params) => {
      const s = find((params as {situation?: string})?.situation);
      if (speaker && speaker !== 'present') throw new Refused('NO_SPEAKER', 'No speaker confirmed for this mower');
      if (!s.file) throw new Refused('NO_FILE', 'No sound file for this situation');
      return {situation: s.name, seconds: s.file.seconds};
    },
    [RPC.soundStop]: () => ({}),
    [RPC.soundVolume]: (params) => {
      const p = (params ?? {}) as {volume?: number; talk?: number};
      for (const [name, v] of Object.entries(p)) if (!Number.isInteger(v) || v < 0 || v > 100) throw new Error(`${name} is 0 to 100`);
      volume = p.volume ?? volume;
      talk = p.talk ?? talk;
      return {volume, talk};
    },
    [RPC.soundUpload]: (params) => {
      const {situation, part, parts, data, sha256} = (params ?? {}) as {situation?: string; part?: number; parts?: number; data?: string; sha256?: string};
      const s = find(situation);
      if (!Number.isInteger(part) || !Number.isInteger(parts) || typeof data !== 'string' || typeof sha256 !== 'string') throw new Error('invalid params');
      if (part === 0) upload = {situation: s.name, sha256, parts: parts!, next: 0, bytes: []};
      if (!upload || upload.situation !== s.name || upload.sha256 !== sha256) throw new Refused('BUSY', 'Another upload is not finished');
      if (part !== upload.next || parts !== upload.parts) throw new Refused('PART_ORDER', 'A part out of order', {expected: upload.next});
      const bytes = fromBase64(data);
      if (bytes.length > PART_BYTES || parts! * PART_BYTES > MAX_SOUND_BYTES) {
        upload = null;
        throw new Refused('TOO_LARGE', 'Too large', {limit: MAX_SOUND_BYTES});
      }
      upload.bytes.push(bytes);
      upload.next++;
      if (upload.next < upload.parts) return {received: part};
      const file = new Uint8Array(upload.bytes.reduce((n, b) => n + b.length, 0));
      let at = 0;
      for (const b of upload.bytes) {
        file.set(b, at);
        at += b.length;
      }
      upload = null;
      const refuse = demoFlags().mowbiteDemoSoundRefuse as string | undefined;
      if (refuse) throw new Refused(refuse, `Refused: ${refuse}`);
      if (sha256Js(file) !== sha256) throw new Refused('CHECKSUM', 'The file that came has another sha256 than the one given');
      // as long as at 128 kbit/s, the demo doesn't decode it
      const seconds = Math.max(0.2, Math.round(file.length / 1600) / 10);
      s.file = {source: 'upload', size: file.length, sha256, seconds};
      return {situation: s.name, source: 'upload', duration_s: seconds, sha256};
    },
    [RPC.soundDelete]: (params) => {
      const s = find((params as {situation?: string})?.situation);
      s.file = SITUATIONS.find((x) => x.name === s.name)!.file;
      return {situation: s.name, source: s.file?.source ?? null, file: s.file};
    },
  };
  if (old) delete rpcs[RPC.soundQuiet];
  if (!speaker) {
    delete rpcs[RPC.soundTest];
    delete rpcs[RPC.soundSpeaker];
  }
  return rpcs;
}
