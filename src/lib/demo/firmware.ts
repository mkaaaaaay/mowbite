import type {Firmware, FirmwareJob, FirmwareLast} from '../firmware';
import {POSITIONS_S, RPC, STOP_S, TOPIC} from '../openmower';
import {demoFlags} from './flags';
import {refuse} from './host';

// The firmware of a Tron's boards for the click tests (mowbite/host/firmware), one board at a time through its phases like
// MowBite OS's host does it. window.mowbiteDemoBoardFirmware: true (the blade's board has an update), 'gps' (the GPS one),
// 'none', 'missing' (the blade's board is silent, the file for the GPS one isn't there), one of LASTS, or held for it: one
// of LOCKS. The gate waits with window.mowbiteDemoUpdateGate, a phase stays while window.mowbiteDemoBoardFirmwareStay names
// it. STOP counts as the emergency of the demo mower with STOP in it, positions come once
// window.mowbiteDemoBoardFirmwareOutdoors is set. window.mowbiteDemoBoardFirmwareFails: the reason the write or its test
// ends with

const STEP_MS = 300;
const BEFORE: Record<string, string> = {chassis: '1.4.2', cutter: '2.0.7', rtk: '5.1.0'};
const NEWER: Record<string, string> = {...BEFORE, cutter: '2.1.0', rtk: '5.2.0'};
const WRITING = ['gate', 'stopping', 'connect', 'write', 'verify', 'start', 'wait', 'starting'];
const LISTENING = ['stopping', 'connect', 'starting'];
const TIMES: Record<string, number> = {STOP_TEST: STOP_S, NO_POSITION: POSITIONS_S, LINK: 180};
const LOCKS: Record<string, Firmware['locked']> = {
  STOP_TEST: {board: 'cutter', reason: 'STOP_TEST'},
  NO_POSITION: {board: 'rtk', reason: 'NO_POSITION'},
  WRITE_FAILED: {board: 'cutter', reason: 'WRITE_FAILED'},
  // nothing to write again
  nofile: {board: 'cutter', reason: 'WRITE_FAILED'},
  // any board may be the one, then nor why, then the board without a reason
  unclear: {board: null, reason: 'WRITE_FAILED'},
  unknown: {board: null, reason: null},
  lost: {board: 'cutter', reason: null},
};
// how the last one ended
const LASTS: Record<string, [FirmwareLast['result'], string]> = {
  aborted: ['refused', 'ABORTED'],
  refused: ['refused', 'NOT_CHARGING'],
  failed: ['failed', 'NO_FIRMWARE'],
};

export interface DemoOwner {
  // the mower's emergency stop is on
  emergency: () => boolean;
  // the lock came or went
  changed: () => void;
}

export function demoFirmware(deliver: (topic: string, text: string) => void, owner: DemoOwner, updating: () => boolean) {
  const flag = demoFlags().mowbiteDemoBoardFirmware;
  const now = () => Math.floor(Date.now() / 1000);
  const running: Record<string, string | null> = {...BEFORE};
  const ended = (result: FirmwareLast['result'], reason: string | null, board: string | null = 'cutter'): FirmwareLast => ({board, result, reason, t: now()});
  const was = LASTS[String(flag)];
  let locked: Firmware['locked'] = LOCKS[String(flag)] ?? null;
  let last: FirmwareLast | null = was ? ended(...was) : null;
  let job: FirmwareJob | null = null;
  let phases: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  // STOP was pressed and released since the test began
  let pressed = false;

  if (flag === 'missing' || locked?.reason === 'WRITE_FAILED') running.cutter = null;
  if (locked?.reason === 'STOP_TEST' || locked?.reason === 'NO_POSITION') running[locked.board!] = NEWER[locked.board!];

  // (still offered after one that wasn't installed)
  const newer = flag === 'gps' ? 'rtk' : flag === true || was ? 'cutter' : null;
  const offered = (board: string) => {
    if (locked) return flag === 'nofile' || (locked.board && locked.board !== board) ? null : NEWER[board];
    return running[board] === BEFORE[board] && board === newer ? NEWER[board] : null;
  };
  // (rtk first, as the host lists them)
  const state = () => ({
    boards: ['rtk', 'chassis', 'cutter'].map((board) => ({
      board,
      running: running[board],
      offered: offered(board),
      missing: flag === 'missing' && board === 'rtk',
    })),
    job,
    locked,
    last,
  });
  const said = () => deliver(TOPIC.hostFirmware, JSON.stringify(state()));
  const tell = (phase: string, more: Partial<FirmwareJob> = {}) => {
    job = {...job!, phase, percent: null, round: null, reason: null, ends_at: null, ...more};
    said();
  };
  const end = (result: FirmwareLast['result'], reason: string | null) => {
    if (result !== 'refused') locked = result === 'done' ? null : {board: job!.board, reason};
    last = ended(result, reason, job!.board);
    job = null;
    said();
    owner.changed();
  };

  // what the test still waits for, null once it's through
  const missing = (): 'STOP_TEST' | 'NO_POSITION' | null => {
    if (job!.board !== 'rtk' && !pressed) return 'STOP_TEST';
    return job!.board !== 'cutter' && job!.board !== 'chassis' && !demoFlags().mowbiteDemoBoardFirmwareOutdoors ? 'NO_POSITION' : null;
  };
  const stays = (phase: string) => demoFlags().mowbiteDemoBoardFirmwareStay === phase;
  const fails = demoFlags().mowbiteDemoBoardFirmwareFails as string | undefined;
  const advance = () => {
    timer = setTimeout(advance, STEP_MS);
    if (!job) return clearTimeout(timer);
    const gate = demoFlags().mowbiteDemoUpdateGate as string | undefined;
    if (job.phase === 'gate' && gate) {
      if (job.reason !== gate) tell('gate', {reason: gate});
      return;
    }
    if (stays(job.phase)) return;
    const next = phases.includes(job.phase) && phases[phases.indexOf(job.phase) + 1];
    if (next) {
      if (!locked || locked.reason !== null) {
        locked = {board: job.board, reason: null};
        owner.changed();
      }
      if (job.phase === 'verify') running[job.board!] = fails === 'WRITE_FAILED' ? null : job.to;
      if (job.phase === 'verify' && fails === 'WRITE_FAILED') return end('failed', fails);
      return tell(next, next === 'write' ? {percent: 45, round: 2} : {});
    }
    const open = missing();
    if (open && open === fails) return end('failed', open);
    const phase = open === 'STOP_TEST' ? 'stop_test' : 'check';
    const reason = open === 'NO_POSITION' ? open : open && owner.emergency() ? 'EMERGENCY' : null;
    if (job.phase !== phase || job.reason !== reason) return tell(phase, {reason, ends_at: now() + TIMES[open ?? 'LINK']});
    if (!open) end('done', null);
  };
  const begin = (board: string | null, to: string | null, order: string[]) => {
    pressed = false;
    phases = order;
    job = {board, to, phase: order[0], percent: null, round: null, reason: null, ends_at: null};
    said();
    timer = setTimeout(advance, STEP_MS);
    return state();
  };

  return {
    methods: {
      [RPC.firmwareUpdate]: (params: unknown) => {
        const {board, confirm} = (params ?? {}) as {board?: string; confirm?: boolean};
        if (confirm !== true) throw refuse('FIRMWARE_CONFIRM_NEEDED', 'only with confirm');
        if (job || updating()) throw refuse('BUSY', 'an update runs');
        if (locked?.board && locked.board !== board) throw refuse('FIRMWARE_LOCKED', 'the firmware of another board is not finished');
        const to = board ? offered(board) : null;
        if (!board || !to) throw refuse('FIRMWARE_NEWEST', `${board} runs the newest firmware`);
        return begin(board, to, WRITING);
      },
      [RPC.firmwareStopTest]: () => {
        if (!locked) throw refuse('FIRMWARE_NOT_LOCKED', 'no firmware waits for its test');
        if (job || updating()) throw refuse('BUSY', 'an update runs');
        if (locked.reason === 'WRITE_FAILED') throw refuse('FIRMWARE_LOCKED', 'a board is not whole');
        // (a job it still knows keeps its version)
        const {board, reason} = locked;
        return begin(board, board && reason ? running[board] : null, board ? ['starting'] : LISTENING);
      },
    } as Record<string, (params: unknown) => unknown>,
    busy: () => !!job,
    held: () => !!locked,
    // only before anything is written
    abort() {
      if (job?.phase !== 'gate') throw refuse('BUSY', 'the firmware is being written');
      clearTimeout(timer);
      timer = setTimeout(() => end('refused', 'ABORTED'), 50);
    },
    // the button on the mower, let go again
    stopPressed() {
      if (job?.phase === 'stop_test' && job.reason === null) pressed = true;
    },
    retained: (): [string, string][] => [[TOPIC.hostFirmware, JSON.stringify(state())]],
  };
}
