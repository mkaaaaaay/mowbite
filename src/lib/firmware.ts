import {useSyncExternalStore} from 'react';
import {useHostOnline} from './hostOs';
import {tr} from './i18n';
import {topicStore} from './mqttClient';
import {RPC, TOPIC} from './openmower';
import {callCommand} from './rpc';

// The firmware of the boards of a Tron (mowbite/host/firmware, retained, api 140): what runs on each, what's offered, the
// one being written and tested, and whether the mower is held for it. Other mowers don't have the topic. The app only
// shows what the mower says, a lock always comes from it and there is no way around it here

export interface BoardFirmware {
  // chassis (drive), cutter (blade), rtk (GPS), or one a newer MowBite OS adds
  board: string;
  // null while it tells none
  running: string | null;
  offered: string | null;
  // a newer one is known, its file isn't on the mower
  missing: boolean;
}
export interface FirmwareJob {
  // null when only the test runs and nobody knows which board it is
  board: string | null;
  // null when nothing is written, only tested
  to: string | null;
  phase: string;
  percent: number | null;
  round: number | null;
  reason: string | null;
  // by the mower's clock, unix s
  ends_at: number | null;
}
export interface FirmwareLast {
  board: string | null;
  // refused: nothing was written, aborted: called off before that
  result: 'done' | 'refused' | 'aborted' | 'failed';
  reason: string | null;
  t: number;
}
export interface Firmware {
  boards: BoardFirmware[];
  job: FirmwareJob | null;
  // the mower stays where it is. board null: any of them may be the one
  locked: {board: string | null; reason: string | null} | null;
  last: FirmwareLast | null;
}

// the boards of a Tron in the order they're shown, with their names
export const BOARDS: Record<string, string> = {chassis: 'Drive board', cutter: 'Blade board', rtk: 'GPS board'};
export const boardName = (board: string | null) => (board === null ? tr('Firmware') : BOARDS[board] ? tr(BOARDS[board]) : board);
const ORDER = Object.keys(BOARDS);
// a Tron with all of them, what's said of the three holds there
export const hasAllBoards = (f: Firmware | null) => !!f && ORDER.every((id) => f.boards.some((b) => b.board === id));
const place = (board: string) => (ORDER.includes(board) ? ORDER.indexOf(board) : ORDER.length);
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// the mower calls one called off refused with ABORTED
function parseLast(last: FirmwareLast | null): FirmwareLast | null {
  if (!last || !['done', 'refused', 'failed'].includes(last.result) || number(last.t) === null) return null;
  const reason = text(last.reason);
  return {board: text(last.board), result: last.result === 'refused' && reason === 'ABORTED' ? 'aborted' : last.result, reason, t: last.t};
}

export function parseFirmware(payload: string): Firmware {
  const f = JSON.parse(payload);
  if (!Array.isArray(f?.boards)) throw new Error('no firmware');
  const {job, locked, last} = f;
  return {
    boards: f.boards
      .filter((b: BoardFirmware | null) => text(b?.board))
      .map((b: BoardFirmware) => ({board: b.board, running: text(b.running), offered: text(b.offered), missing: b.missing === true}))
      .sort((a: BoardFirmware, b: BoardFirmware) => place(a.board) - place(b.board)),
    job: text(job?.phase)
      ? {
          board: text(job.board),
          to: text(job.to),
          phase: job.phase,
          percent: number(job.percent),
          round: number(job.round),
          reason: text(job.reason),
          ends_at: number(job.ends_at),
        }
      : null,
    // (anything there holds the mower)
    locked: locked ? {board: text(locked.board), reason: text(locked.reason)} : null,
    last: parseLast(last),
  };
}

const store = topicStore<Firmware | null>(TOPIC.hostFirmware, null, (payload) => parseFirmware(payload.toString()));
export const useFirmware = () => useSyncExternalStore(store.subscribe, store.get, store.initial);
// held for its firmware, as the mower's host says it now
export function useFirmwareHeld(): boolean {
  const locked = !!useFirmware()?.locked;
  const online = useHostOnline() !== false;
  return locked && online;
}

// the boards with something to install. one held for its firmware isn't an update
export const offers = (f: Firmware | null) => (f && !f.locked ? f.boards.filter((b) => b.offered) : []);

const ANSWER_MS = 10000;
// confirm: its question was answered here, the mower refuses without
export const writeFirmware = (board: string) => callCommand(RPC.firmwareUpdate, {board, confirm: true}, ANSWER_MS);
export const testFirmware = () => callCommand(RPC.firmwareStopTest, {}, ANSWER_MS);

const STEPS = ['gate', 'write', 'restart', 'stop', 'positions', 'check'] as const;
export type FirmwareStep = (typeof STEPS)[number];
const STEP_OF: Record<string, FirmwareStep> = {gate: 'gate', start: 'restart', wait: 'restart', starting: 'restart', stop_test: 'stop'};

// the steps of the one going on and the one it's at. STOP is tested after the drive's and the blade's board, positions
// after the GPS board's, both where it isn't known which one it is
export function firmwareSteps(j: FirmwareJob): {steps: FirmwareStep[]; now: number} {
  const writes = j.to !== null;
  // (without a version MowBite OS is stopped too, but only to listen to the boards)
  const at = j.phase === 'check' ? (j.reason === 'NO_POSITION' ? 'positions' : 'check') : (STEP_OF[j.phase] ?? (writes ? 'write' : 'restart'));
  const part: Record<FirmwareStep, boolean> = {
    gate: writes,
    write: writes,
    restart: true,
    stop: j.board !== 'rtk',
    positions: j.board === 'rtk' || j.board === null,
    check: true,
  };
  const steps = STEPS.filter((s) => part[s] || s === at);
  return {steps, now: steps.indexOf(at)};
}

// how a mower held for its firmware gets going again. say: the reasons to give, pick: the board is chosen from all of
// them, test: the test once more, write: the board to write once more
export function lockWays({boards, locked}: Pick<Firmware, 'boards' | 'locked'>): {say: string[]; pick: boolean; test: boolean; write: BoardFirmware | null} {
  const {board = null, reason = null} = locked ?? {};
  // the firmware is fine there, only its test ran out of time
  if (reason === 'STOP_TEST' || reason === 'NO_POSITION') return {say: [reason], pick: false, test: true, write: null};
  const pick = board === null;
  const write = boards.find((b) => b.board === board && b.offered) ?? null;
  const file = pick ? boards.some((b) => b.offered) : !!write;
  return {
    say: [...(reason === null ? ['FIRMWARE_LOCKED'] : pick || !file ? [] : [reason]), ...(file ? [] : ['NO_FIRMWARE'])],
    pick,
    test: reason === null,
    write,
  };
}

// what the overview says of a mower held for it: locked without anything going on, what its test asks for, or only that
// it's on its way
export type HeldFor = 'locked' | 'stop' | 'reset' | 'outdoors' | 'busy';
export function heldFor({job, locked}: Firmware): HeldFor | null {
  if (!locked) return null;
  if (!job) return 'locked';
  if (job.phase === 'stop_test') return job.reason === 'EMERGENCY' ? 'reset' : 'stop';
  return job.phase === 'check' && job.reason === 'NO_POSITION' ? 'outdoors' : 'busy';
}
