import {firmwareSteps, type FirmwareJob} from '@/lib/firmware';
import type {MowerKey} from '@/lib/mower3d/pick';
import type {Written} from '@/lib/mower3d/playFirmware';
import type {StageScene} from './mower3d/SetupStage';

// the board of the model by the mower's name for it
const ON_MODEL: Record<string, Written> = {chassis: 'drive', cutter: 'cutter', rtk: 'rtk'};

// what the stage shows of the firmware on its way: only what the mower says, green once the test passed
export function filmOf(job: FirmwareJob, passed: boolean, mower: MowerKey): StageScene {
  const {steps, now} = firmwareSteps(job);
  const step = passed ? 'check' : steps[now];
  if (step === 'positions') return {kind: 'fix', mower, shown: {runs: true, accuracy: null}, saved: false};
  const board = (job.board !== null && ON_MODEL[job.board]) || null;
  return {kind: 'firmware', mower, shown: {step, board, percent: job.percent, asks: step === 'stop' && job.reason !== 'EMERGENCY'}, saved: passed};
}
