import type {StageScene} from '@/components/mower3d/SetupStage';
import type {BoardPart, BoardShown} from '@/lib/mower3d/playBoard';
import type {MowerKey} from '@/lib/mower3d/pick';
import type {SetupStep} from '@/lib/setup';

// What the stage shows of a step of the device or the position: only what the mower says, green once it says the step passed

// the values of the board's check by the part they're about
const VALUES: Record<BoardPart, readonly string[]> = {
  board: ['status_rate', 'firmware', 'link_errors', 'gravity'],
  battery: ['battery'],
  motors: ['motors'],
  inputs: ['inputs'],
};
// a part is right once each of its values is, one without any once the check passed
function goodOf({state, values}: SetupStep): BoardShown['good'] {
  const isGood = (part: BoardPart) => {
    const own = values.filter((v) => VALUES[part].includes(v.id));
    return own.length ? own.every((v) => v.ok === true) : state === 'ok';
  };
  return {board: isGood('board'), battery: isGood('battery'), motors: isGood('motors'), inputs: isGood('inputs')};
}

const CORRECTION = 'correction';

// null for a step that has none. restarts: MowBite OS starts again for the step. given: what's picked in it, not saved yet
export function sceneOf(step: SetupStep, mower: MowerKey | undefined, restarts: boolean, given: Record<string, unknown>): StageScene | null {
  const saved = step.state === 'ok';
  const failed = step.state === 'failed';
  const runs = step.state === 'running';
  if (step.check === 'hardware') return {kind: 'hardware', mower, shown: {runs: runs || restarts, on: saved && !restarts}, saved: saved && !restarts};
  if (step.check === 'board') return {kind: 'board', mower, shown: {runs, failed, good: goodOf(step)}, saved};
  if (step.check === 'position') {
    const value = step.values.find((v) => v.id === 'accuracy')?.value;
    return {kind: 'fix', mower, shown: {runs, accuracy: typeof value === 'number' ? value : null}, saved};
  }
  if (step.open === 'ntrip') return {kind: 'correction', mower, shown: {source: 'ntrip', flows: saved}, saved};
  const input = step.inputs.find((i) => i.name === CORRECTION);
  if (!input) return null;
  const picked = given[CORRECTION] ?? input.value;
  const source = picked === 'ntrip' || picked === 'radio' ? picked : null;
  return {kind: 'correction', mower, shown: {source, flows: !!source}, saved: saved && picked === input.value};
}
